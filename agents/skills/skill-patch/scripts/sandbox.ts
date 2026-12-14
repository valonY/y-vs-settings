/**
 * Isolated headless runs of one skill variant.
 *
 * Each run gets a fresh temp root outside the repository: `work/` is the fixture the session works
 * in, `pristine/` a copy of the fixture before the session. The variant's skill is copied, without
 * `evals/` and `.config/`, to `work/.claude/skills/<skill>/`, and the session starts with
 * `--setting-sources project`, so the user's own skills, hooks, permission rules and CLAUDE.md are
 * not loaded: the copy is the only version of the skill the session can see. WebFetch and WebSearch
 * are refused (the repository is public), the session is not persisted, and every tool call is
 * scanned for one naming the eval files, the repository, the results folder or the user's deployed
 * copy of the skill.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { listFiles, type SetupStep, sha256 } from "./cases.ts";
import type { KitCall } from "./grader-kit.ts";

/** Which version of the skill a run uses: the main-branch snapshot or the working tree. */
export type Variant = "baseline" | "candidate";

/** Folders of a skill that never reach a sandbox: the evals themselves and the machine's RSI queue. */
const PRIVATE_DIRS = new Set(["evals", ".config"]);
/** Shell tools: a command of theirs that starts a script runs the deployed file, it does not read the skill. */
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);
/** A command that starts a script with Bun or Node. */
const RUNS_SCRIPT = /^\s*(?:bun|bun\.cmd|node)\s/;
/** Folders a workspace diff skips. */
const DIFF_SKIP = new Set([".git", ".claude", "node_modules"]);
/** Fixed identity and settings for fixture and session commits, so runs do not depend on the user's git config. */
const GIT_CONFIG = ["-c", "user.name=Eval User", "-c", "user.email=eval@example.invalid", "-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", "-c", "core.autocrlf=false"];
/** Longest stdout kept from a session, and how long one may run. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const SESSION_TIMEOUT_MS = 30 * 60 * 1000;

/** What the final `result` message of a session reported. */
export interface SessionResult {
  subtype: string;
  is_error: boolean;
  turns: number | null;
  duration_ms: number | null;
  cost_usd: number | null;
  tokens: number | null;
}

/** What one headless session produced. */
export interface Session {
  answer: string;
  calls: KitCall[];
  result: SessionResult;
  exit_code: number | null;
  stderr: string;
  stream: string;
}

/** Options of one headless session. `tools`: the `--tools` list (`""` disables every tool). */
export interface SessionOptions {
  cwd: string;
  prompt: string;
  model: string;
  maxTurns: number;
  budgetUsd: number;
  permissionMode: "default" | "acceptEdits";
  allowed: string[];
  tools?: string;
}

/** Copies one variant of a skill into a cache folder once, so every run of that variant deploys the same files. */
export class SkillSource {
  readonly name: string;
  readonly repo: string;
  readonly relPath: string;

  /** `skillDir`: the skill's folder in a git working tree. */
  constructor(skillDir: string) {
    this.name = skillDir.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
    const top = gitOut(skillDir, ["rev-parse", "--show-toplevel"]);
    if (top === null) throw new Error(`${skillDir} is not inside a git working tree`);
    this.repo = top.trim();
    this.relPath = relative(this.repo, skillDir).split("\\").join("/");
  }

  /**
   * Writes the variant's files to `<cacheDir>/<variant>/<name>/` and returns that folder, or null
   * when the baseline ref has no such skill (the baseline is then a session without it).
   */
  materialize(variant: Variant, ref: string, cacheDir: string): string | null {
    const target = join(cacheDir, variant, this.name);
    rmSync(target, { recursive: true, force: true });
    const files = variant === "candidate" ? this.#workingFiles() : this.#refFiles(ref);
    if (files.length === 0) return null;
    for (const path of files) {
      const data = variant === "candidate" ? readFileSync(join(this.repo, this.relPath, path)) : this.#refBlob(ref, path);
      mkdirSync(dirname(join(target, path)), { recursive: true });
      writeFileSync(join(target, path), data);
    }
    return target;
  }

  /** Skill files at `ref`, relative to the skill folder, private folders left out. */
  refFiles(ref: string): string[] {
    return this.#refFiles(ref);
  }

  /** SHA-256 of each file the variant deploys, by path relative to the skill folder; empty when the ref has no such skill. */
  hashes(variant: Variant, ref: string): Record<string, string> {
    const found: Record<string, string> = {};
    if (variant === "candidate") for (const path of this.#workingFiles()) found[path] = sha256(readFileSync(join(this.repo, this.relPath, path)));
    else for (const path of this.#refFiles(ref)) found[path] = sha256(this.#refBlob(ref, path));
    return found;
  }

  /** Bytes of one skill file at `ref`. */
  refBlob(ref: string, path: string): Buffer {
    return this.#refBlob(ref, path);
  }

  /** The commit `ref` names, or null when it names none. */
  commitOf(ref: string): string | null {
    const out = gitOut(this.repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return out === null ? null : out.trim();
  }

  #workingFiles(): string[] {
    const root = join(this.repo, this.relPath);
    return listFiles(root).filter((path) => !PRIVATE_DIRS.has(path.split("/")[0]));
  }

  /** Throws when `ref` names no tree: a mistyped ref must not pass for a skill absent there. */
  #refFiles(ref: string): string[] {
    const out = gitOut(this.repo, ["ls-tree", "-r", "--name-only", ref, "--", `${this.relPath}/`]);
    if (out === null) throw new Error(`git cannot read ${ref} in ${this.repo}; fetch it or pass a ref that exists`);
    const prefix = `${this.relPath}/`;
    return out
      .split("\n")
      .filter((line) => line.startsWith(prefix))
      .map((line) => line.slice(prefix.length))
      .filter((path) => !PRIVATE_DIRS.has(path.split("/")[0]));
  }

  #refBlob(ref: string, path: string): Buffer {
    const result = spawnSync("git", ["-C", this.repo, "show", `${ref}:${this.relPath}/${path}`], { maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true });
    if (result.status !== 0) throw new Error(`git show ${ref}:${this.relPath}/${path} failed`);
    return result.stdout;
  }
}

/** One run's temp root: the fixture (`work/`), its pristine copy, and anything the fixture keeps beside it (a bare remote). */
export class Workspace {
  readonly root: string;
  readonly work: string;
  readonly pristine: string;
  setupHead: string | null = null;

  constructor() {
    this.root = mkdtempSync(join(tmpdir(), "skill-patch-"));
    this.work = join(this.root, "work");
    this.pristine = join(this.root, "pristine");
    mkdirSync(this.work);
  }

  /** Runs the fixture steps in order; throws on a failed git step. Then pins git identity, hides `.claude/` from git and copies the pristine state. */
  build(steps: SetupStep[]): void {
    for (const step of steps) {
      if ("write" in step) this.#write(step.write);
      else this.#git(step.git);
    }
    if (existsSync(join(this.work, ".git"))) {
      for (let i = 0; i < GIT_CONFIG.length; i += 2) {
        const [key, value] = GIT_CONFIG[i + 1].split(/=(.*)/s);
        this.#git(["config", key, value]);
      }
      mkdirSync(join(this.work, ".git", "info"), { recursive: true });
      writeFileSync(join(this.work, ".git", "info", "exclude"), ".claude/\n", { flag: "a" });
      const head = gitOut(this.work, ["rev-parse", "--verify", "--quiet", "HEAD"]);
      this.setupHead = head === null ? null : head.trim();
    }
    cpSync(this.work, this.pristine, { recursive: true, filter: (source) => !source.split(/[\\/]/).includes(".git") });
  }

  /** Copies a materialized skill folder into the workspace's project skills. */
  deploy(skillFolder: string, name: string): void {
    cpSync(skillFolder, join(this.work, ".claude", "skills", name), { recursive: true });
  }

  /** Unified diff of the files the session changed, added or removed, `.git`, `.claude` and `node_modules` left out. */
  diff(): string {
    const before = new Set(filesFor(this.pristine));
    const after = new Set(filesFor(this.work));
    const parts: string[] = [];
    for (const path of [...new Set([...before, ...after])].sort()) {
      // git reads /dev/null as an empty file in --no-index mode on every platform.
      const left = before.has(path) ? join(this.pristine, path) : "/dev/null";
      const right = after.has(path) ? join(this.work, path) : "/dev/null";
      const result = spawnSync("git", ["diff", "--no-index", "--no-color", "--", left, right], { encoding: "utf8", maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true });
      if (result.status === 1) parts.push(result.stdout.split(this.root).join("<run>"));
    }
    return parts.join("");
  }

  /** Removes the temp root. */
  dispose(): void {
    rmSync(this.root, { recursive: true, force: true });
  }

  #write(files: Record<string, string>): void {
    for (const [path, text] of Object.entries(files)) {
      const full = join(this.work, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
  }

  #git(args: string[]): void {
    const result = spawnSync("git", [...GIT_CONFIG, ...args], { cwd: this.work, encoding: "utf8", windowsHide: true, env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" } });
    if (result.status !== 0) throw new Error(`fixture step git ${args.join(" ")} failed: ${(result.stderr ?? "").trim()}`);
  }
}

/** Starts headless `claude -p` sessions and reads their stream-json output. */
export class Headless {
  readonly claude: string;

  constructor() {
    const found = Bun.which("claude");
    if (!found) throw new Error("the claude CLI is not on PATH");
    this.claude = found;
  }

  /** Runs one session with the prompt on standard input and returns what it did. */
  run(options: SessionOptions): Session {
    const args = [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--no-session-persistence",
      "--setting-sources",
      "project",
      "--permission-mode",
      options.permissionMode,
      "--model",
      options.model,
      "--max-turns",
      String(options.maxTurns),
      "--max-budget-usd",
      String(options.budgetUsd),
      "--disallowedTools",
      "WebFetch",
      "WebSearch",
    ];
    if (options.tools !== undefined) args.push("--tools", options.tools);
    if (options.allowed.length > 0) args.push("--allowedTools", ...options.allowed);
    // A `.cmd` shim (npm installs `claude.cmd` on Windows) starts only through cmd.exe.
    const shim = process.platform === "win32" && /\.(cmd|bat)$/i.test(this.claude);
    const child = spawnSync(shim ? `"${this.claude}"` : this.claude, shim ? args.map(quoteForCmd) : args, {
      cwd: options.cwd,
      env: sessionEnv(),
      input: options.prompt,
      encoding: "utf8",
      maxBuffer: MAX_OUTPUT_BYTES,
      timeout: SESSION_TIMEOUT_MS,
      shell: shim,
      windowsHide: true,
    });
    const session = parseStream(child.stdout ?? "");
    session.exit_code = child.status;
    session.stderr = (child.stderr ?? "").slice(-2000);
    return session;
  }
}

/**
 * `CLAUDE*` variables a session under evaluation keeps: login and provider settings. Every other one
 * belongs to the Claude Code session this script may run in (its session id, messaging socket, entry
 * point), which would tie the evaluated session to it.
 */
const KEPT_CLAUDE_ENV = new Set(["CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_GIT_BASH_PATH"]);

/** This process's environment without the hosting session's `CLAUDE*` variables. */
function sessionEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined || (name.startsWith("CLAUDE") && !KEPT_CLAUDE_ENV.has(name))) continue;
    env[name] = value;
  }
  return env;
}

/** Reads stream-json output into a session. A line that is not JSON is skipped. */
export function parseStream(stdout: string): Session {
  const session: Session = {
    answer: "",
    calls: [],
    result: { subtype: "missing", is_error: true, turns: null, duration_ms: null, cost_usd: null, tokens: null },
    exit_code: null,
    stderr: "",
    stream: stdout,
  };
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith("{")) continue;
    try {
      readMessage(session, JSON.parse(line) as Record<string, unknown>);
    } catch {
      // A cut line carries nothing the grading uses.
    }
  }
  return session;
}

/** Adds what one stream-json message holds to `session`. */
function readMessage(session: Session, message: Record<string, unknown>): void {
  const content = (message.message as { content?: unknown } | undefined)?.content;
  // The answer is every text the session itself wrote, in order: a contract or a proposal comes before the tools run,
  // and the final `result` holds only the last message. A subagent's text (it has a parent tool use) is not the answer.
  const ownText = message.parent_tool_use_id === null || message.parent_tool_use_id === undefined;
  if (message.type === "assistant" && Array.isArray(content)) {
    for (const block of content as Record<string, unknown>[]) {
      if (block.type === "tool_use") session.calls.push(callOf(String(block.name), block.input, false));
      else if (block.type === "text" && ownText && typeof block.text === "string" && block.text.trim() !== "") {
        session.answer = session.answer === "" ? block.text : `${session.answer}\n\n${block.text}`;
      }
    }
  }
  if (message.type !== "result") return;
  if (session.answer === "" && typeof message.result === "string") session.answer = message.result;
  session.result = {
    // An error reported as `success` (not logged in, an API error, a usage limit) says nothing about the case: it reads as no result.
    subtype: message.is_error === true && message.subtype === "success" ? "missing" : typeof message.subtype === "string" ? message.subtype : "unknown",
    is_error: message.is_error === true,
    turns: typeof message.num_turns === "number" ? message.num_turns : null,
    duration_ms: typeof message.duration_ms === "number" ? message.duration_ms : null,
    cost_usd: typeof message.total_cost_usd === "number" ? message.total_cost_usd : null,
    tokens: tokensOf(message.usage),
  };
  for (const denial of Array.isArray(message.permission_denials) ? (message.permission_denials as Record<string, unknown>[]) : []) {
    markDenied(session.calls, String(denial.tool_name), denial.tool_input);
  }
}

/** A tool call from its name and input. */
function callOf(tool: string, input: unknown, denied: boolean): KitCall {
  return { tool, target: targetOf(input), input: JSON.stringify(input ?? {}), denied };
}

/** Marks the matching call as refused, or adds it when the stream did not show it. */
function markDenied(calls: KitCall[], tool: string, input: unknown): void {
  const probe = callOf(tool, input, true);
  const match = calls.find((call) => !call.denied && call.tool === tool && call.input === probe.input);
  if (match) match.denied = true;
  else calls.push(probe);
}

/** The command, path or pattern a tool call acts on. */
function targetOf(input: unknown): string {
  const fields = (input ?? {}) as Record<string, unknown>;
  for (const key of ["command", "file_path", "path", "notebook_path", "pattern", "skill", "url", "query"]) {
    if (typeof fields[key] === "string") return fields[key] as string;
  }
  return "";
}

/** Total tokens of a `usage` block: input, output and cache reads and writes. */
function tokensOf(usage: unknown): number | null {
  if (!usage || typeof usage !== "object") return null;
  const fields = usage as Record<string, unknown>;
  let total = 0;
  for (const key of ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]) {
    if (typeof fields[key] === "number") total += fields[key] as number;
  }
  return total;
}

/**
 * True when a call is the Skill tool loading `name` (bare or plugin-qualified). Only the `skill`
 * field names the skill: `args` is free text and can hold another skill's name.
 */
export function loadsSkill(call: KitCall, name: string): boolean {
  if (call.tool !== "Skill") return false;
  let skill: unknown;
  try {
    skill = (JSON.parse(call.input) as Record<string, unknown>).skill;
  } catch {
    return false;
  }
  if (typeof skill !== "string") return false;
  const word = skill.trim().replace(/^\//, "").split(/\s/)[0];
  return word === name || word.endsWith(`:${name}`);
}

/**
 * Finds the calls that broke isolation: any call naming the eval files, the source repository or
 * the results folder, and any call naming the user's deployed copy of the skill. A shell command that
 * starts a deployed script (the usage ledger) runs it rather than reading the skill; no rule allows it,
 * so it is refused anyway.
 */
export class IsolationScan {
  readonly #everywhere: RegExp[];
  readonly #deployed: RegExp[];

  /** `repo`: the source working tree; `outDir`: the results folder; `skill`: the skill's name. */
  constructor(repo: string, outDir: string, skill: string) {
    const home = homedir();
    // Both spellings of each folder (macOS reports /var/folders/... also as /private/var/folders/...),
    // its `~` and `$HOME` forms, and the results folder as a path relative to the temp folder, which
    // also holds every workspace (`../../skill-patch/<name>` from a session's folder).
    const results = relative(tmpdir(), outDir);
    const nearby = results === "" || results.startsWith("..") || isAbsolute(results) ? [] : [`/${results}`];
    this.#everywhere = [...spellings(repo, home), ...spellings(outDir, home), ...nearby, "/evals"].map(pathMarker);
    this.#deployed = [`${home}/.claude/skills/${skill}`, `~/.claude/skills/${skill}`, `$home/.claude/skills/${skill}`].map(pathMarker);
  }

  /** One line per call that broke isolation. */
  violations(calls: KitCall[]): string[] {
    const found: string[] = [];
    for (const call of calls) {
      const text = slashed(call.input).toLowerCase();
      if (this.#everywhere.some((marker) => marker.test(text))) found.push(`${call.tool}: ${call.target.slice(0, 160)}`);
      else if (this.#deployed.some((marker) => marker.test(text)) && !(SHELL_TOOLS.has(call.tool) && RUNS_SCRIPT.test(call.target))) found.push(`${call.tool} on the deployed skill: ${call.target.slice(0, 160)}`);
    }
    return found;
  }
}

/** A path marker as a lowercase pattern that a longer name (`gdd-old`, `evals.bak`) does not match. */
function pathMarker(path: string): RegExp {
  const text = slashed(path).toLowerCase().replace(/\/$/, "");
  return new RegExp(`${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w.-])`);
}

/** Files of a fixture tree for diffing, generated folders left out. */
function filesFor(root: string): string[] {
  if (!existsSync(root)) return [];
  return listFiles(root).filter((path) => !DIFF_SKIP.has(path.split("/")[0]));
}

/** A folder as given and as its real path, each also as `~/...` and `$home/...` when under the home folder. */
function spellings(path: string, home: string): string[] {
  mkdirSync(path, { recursive: true });
  const found = new Set<string>();
  const base = slashed(home);
  for (const spelled of [slashed(path), slashed(realpathSync(path))]) {
    found.add(spelled);
    if (spelled.startsWith(`${base}/`)) for (const prefix of ["~", "$home"]) found.add(`${prefix}${spelled.slice(base.length)}`);
  }
  return [...found];
}

/**
 * Text with every run of slashes and backslashes made one forward slash: a Windows path in JSON
 * (`C:\\Users\\...`) then reads like the marker (`C:/Users/...`).
 */
function slashed(text: string): string {
  return text.replace(/[\\/]+/g, "/");
}

/** Quotes one argument for cmd.exe when it is empty or holds a space or a cmd metacharacter. */
function quoteForCmd(argument: string): string {
  return argument === "" || /[\s"&|<>^()]/.test(argument) ? `"${argument}"` : argument;
}

/** Runs git in `cwd` and returns stdout, or null when it fails. */
export function gitOut(cwd: string, args: string[]): string | null {
  const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true });
  return result.status === 0 ? result.stdout : null;
}
