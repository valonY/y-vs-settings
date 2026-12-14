#!/usr/bin/env bun
/**
 * Deployment check for the `agents/` configuration.
 *
 * Run it on the target machine after copying the files to `~/.claude`:
 *
 *   bun agents/check-deployment.ts [--no-claude] [--review-full] [--settings <file>] [--keep] [--debug]
 *
 * It compares the deployed files with this repository, reads the permission rules in
 * `settings.json`, runs the usage-ledger script, and runs the shell recipes of
 * `conventional-commits` and `swarm` in every shell the machine has (bash or Git Bash,
 * Windows PowerShell 5.1, PowerShell 7). When the `claude` CLI is on PATH it also starts short
 * headless sessions to see whether the ledger command runs without a permission prompt.
 *
 * It writes inside a new directory under the system temp directory, and removes that directory at
 * the end unless `--keep` is given; its log stays beside that directory, and the `/review-full` run,
 * like any review, appends its line to the usage ledger. The headless sessions use the account's quota;
 * `--no-claude` skips them. `--review-full` adds one headless `/review-full medium` run, which
 * takes minutes and starts subagents. The full log is saved beside the sandbox; its path is the
 * last line of the output.
 */
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, release, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { styleText } from "node:util";

declare const Bun: {
  which(command: string): string | null;
  version: string;
  color(input: string, format: "ansi" | "ansi-16" | "ansi-256" | "ansi-16m"): string | null;
};

/** Log severity used to color terminal output: info (blue), warn (yellow), error (red), debug (green). */
type LogLevel = "info" | "warn" | "error" | "debug";

/** Foreground hex color for each log level, resolved through `Bun.color` when the terminal supports color. */
const LEVEL_COLOR: Record<LogLevel, string> = {
  info: "#3b82f6",
  warn: "#e6d200",
  error: "#ef4444",
  debug: "#22c55e",
};

/** Fallback `node:util` `styleText` color names when `Bun.color` returns empty. */
const FALLBACK_COLOR: Record<LogLevel, "blue" | "yellow" | "red" | "green"> = {
  info: "blue",
  warn: "yellow",
  error: "red",
  debug: "green",
};

/** ANSI foreground reset so `Bun.color` composes cleanly with `styleText` modifiers. */
const RESET_FG = "\x1b[39m";

/**
 * Outcome of one check.
 * PASS: behaves as the skill text expects. FAIL: does not; bring that block of the log back.
 * WARN: works, or could not be decided, and needs a look. SKIP: does not apply on this machine.
 * INFO: a recorded fact, no judgement.
 */
type Verdict = "PASS" | "FAIL" | "WARN" | "SKIP" | "INFO";

/** Every verdict, in the order the summary prints them. */
const VERDICTS: Verdict[] = ["PASS", "FAIL", "WARN", "SKIP", "INFO"];

/** Skills this repository deploys to `<config>/skills/`. */
const SKILLS = ["code-change", "handoff", "conventional-commits", "review-full", "swarm", "grilling", "kpi", "gdd", "skill-patch", "ux-craft"];

/** Deployed path of the usage-ledger script, relative to the config directory. */
const LEDGER_SCRIPT = "skills/review-full/scripts/usage-ledger.ts";

/**
 * Ledger script path as the skills and allow rules write it for the Bash tool: `~` and no `$`, since
 * Claude Code replaces `$HOME` with the home path before it matches an allow rule.
 */
const LEDGER_TARGET = "~/.claude/skills/review-full/scripts/usage-ledger.ts";

/** The same path for PowerShell, which passes `~` to a program unexpanded: `$HOME` stays literal and PowerShell expands it. */
const LEDGER_TARGET_PS = '"$HOME/.claude/skills/review-full/scripts/usage-ledger.ts"';

/** Commit message with non-ASCII text: an encoding fault in a recipe (BOM, code page) changes it. */
const UTF8_MESSAGE = "fix(parser): 修复未闭合字符串导致的死循环\n\n- 词法分析器在文件末尾遇到未闭合的引号时不会停止\n- naïve café";

/** Message for the older of the two commits that the Repair recipe rewords. */
const REWORD_FIRST = "fix(lexer): stop at an unterminated string";

/** Names left out when comparing directories. */
const CLUTTER = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);

/** Directory inside a deployed skill for this machine's own data (its RSI queue); the repository has no copy of it. */
const LOCAL_DATA_DIR = ".config/";

/** File name of a session transcript: `<uuid>.jsonl`. */
const TRANSCRIPT_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/;

/** Git options of the canonical diff (conventional-commits `references/staging-and-os.md` Section 2). */
const DIFF = "--no-pager -c core.quotepath=false -c diff.noprefix=false -c diff.mnemonicPrefix=false -c diff.relative=false diff --no-ext-diff --no-textconv --no-color";

/** Default time limit of one command, in milliseconds. A slow PowerShell start on a managed PC fits in it. */
const COMMAND_TIMEOUT_MS = 180_000;

/** Time limit of the cheap headless probe, and of the `/review-full medium` run, in milliseconds. */
const PROBE_TIMEOUT_MS = 600_000;
const REVIEW_TIMEOUT_MS = 2_400_000;

/** Spending caps passed to `claude --max-budget-usd` for the probe and for the review run. */
const PROBE_BUDGET_USD = "3";
const REVIEW_BUDGET_USD = "10";

/** Largest output kept from one command, in bytes. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** Lines printed from one output block, and from one script (log file and `--debug`). */
const BLOCK_LINES = 40;
const SCRIPT_LINES = 80;

/** Environment for git in the scratch repositories: never wait for a credential prompt. */
const GIT_ENV = { GIT_TERMINAL_PROMPT: "0" };

/** Lists of the `permissions` object that `settings.permissions.json` fills. */
const PERMISSION_LISTS = ["allow", "deny", "ask"] as const;
type PermissionList = (typeof PERMISSION_LISTS)[number];
type Permissions = Record<PermissionList, string[]>;

/**
 * `edit.sh` of the Repair recipe (conventional-commits `references/repair.md`): at each editor stop
 * it gives git the next prepared message.
 */
const EDIT_SH = [
  "#!/bin/sh",
  "set -eu",
  'dir="$(dirname "$0")"',
  'i="$(cat "$dir/idx")"',
  '[ -f "$dir/msg-$i" ] || { echo "missing msg-$i" >&2; exit 1; }',
  'cp "$dir/msg-$i" "$1"',
  "printf '%s\\n' \"$((i + 1))\" > \"$dir/idx\"",
].join("\n");

/** Core block of the teardown pre-scan (swarm `references/worktree-runbook.md` Section 2), input `$w`. */
const SCAN_CORE = [
  "$ErrorActionPreference = 'Stop'",
  "if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'CLM' }",
  "$wtN = [IO.Path]::GetFullPath($w)",
  "if ($wtN.Length -gt 3) { $wtN = $wtN.TrimEnd('\\') }",
  'if (-not [IO.Directory]::Exists($wtN)) { throw "Missing: $wtN" }',
  "$dirReparse = [IO.FileAttributes]::Directory -bor [IO.FileAttributes]::ReparsePoint",
  "$q = New-Object Collections.Generic.Queue[string]; $q.Enqueue($wtN); $n = 0",
  "while ($q.Count -gt 0) {",
  "  $p = $q.Dequeue(); $a = [IO.File]::GetAttributes($p)",
  '  if (($a -band $dirReparse) -eq $dirReparse) { throw "DirReparsePoint: $p" }',
  "  $n++",
  "  if (($a -band [IO.FileAttributes]::Directory) -ne 0) {",
  "    foreach ($e in [IO.Directory]::EnumerateFileSystemEntries($p)) { $q.Enqueue($e) }",
  "  }",
  "}",
  "if ($n -lt 1) { throw 'Empty' }",
  'Write-Output "OK ($n)"',
].join("\n");

/** Command-line options. */
interface Options {
  /** Run the headless `claude -p` probes. */
  claude: boolean;
  /** Also run `/review-full medium` headless. */
  reviewFull: boolean;
  /** Extra settings file for the probes (`claude --settings`), to try the rules before merging them. */
  settings: string | null;
  /** Keep the sandbox directory. */
  keep: boolean;
  /** Also print debug logs (environment facts, scripts, command output) to the terminal. */
  debug: boolean;
}

/** One recorded verdict. */
interface CheckResult {
  id: string;
  verdict: Verdict;
  title: string;
  detail: string;
}

/** How a command is run and logged. */
interface RunOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Text sent to the command's standard input. */
  input?: string;
  timeoutMs?: number;
  /** Do not log the command or its output. */
  quiet?: boolean;
  /** Text shown in the log in place of the full command line. */
  label?: string;
}

/** What a command returned. `code` is null when it did not start or was killed. */
interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  error: string | null;
}

/** A shell that recipes run in. */
interface Shell {
  /** `posix`: bash on macOS and Linux, Git Bash on Windows. `powershell`: Windows PowerShell 5.1 or PowerShell 7. */
  family: "posix" | "powershell";
  /** Short name used in check ids: `bash`, `gitbash`, `ps5` or `ps7`. */
  id: string;
  exe: string;
  /** PowerShell language mode (`FullLanguage`, `ConstrainedLanguage`, ...); empty for a posix shell. */
  languageMode: string;
}

/** Everything a check needs. */
interface Context {
  options: Options;
  report: Report;
  tools: Tools;
  /** Directory that holds everything this run writes. */
  sandbox: string;
  /** The `agents/` directory this script sits in. */
  repoAgents: string;
  /** Claude Code's configuration directory, `~/.claude`. */
  configDir: string;
}

/** One group of checks. `covers` names the skill text it stands for. */
interface Check {
  id: string;
  title: string;
  covers: string;
  run: (context: Context) => void;
}

/** One tool call of a headless session. `target` is the command or the path the call acts on. */
interface ToolCall {
  tool: string;
  target: string;
}

/** What one headless `claude -p` run produced, read from its stream-json output. */
interface HeadlessRun {
  /** The `init` message: model, permission mode, tools, skills. */
  init: Record<string, unknown>;
  calls: ToolCall[];
  /** Calls the session refused because no rule allowed them and nobody could be asked. */
  denials: ToolCall[];
  /** Tool results flagged as errors, shortened. */
  toolErrors: string[];
  answer: string;
  failed: boolean;
  costUsd: number | null;
}

/** How one deployed file compares with its source. `eol`: same text, different line endings. */
type FileState = "same" | "eol" | "different" | "missing";

/** True when stdout accepts ANSI color sequences, following `node:util`'s TTY / `NO_COLOR` / `FORCE_COLOR` rules. */
function colorEnabled(): boolean {
  return styleText("blue", "x") !== "x";
}

/** Colors `text` for the terminal using `Bun.color` and `styleText`. */
function paintText(level: LogLevel, text: string, style?: "bold" | "dim"): string {
  const fg = Bun.color(LEVEL_COLOR[level], "ansi");
  if (!fg) return styleText(style ? [style, FALLBACK_COLOR[level]] : FALLBACK_COLOR[level], text);
  const colored = `${fg}${text}${RESET_FG}`;
  return style ? styleText(style, colored) : colored;
}

/** Maps a check verdict to its terminal color level. */
function verdictLevel(verdict: Verdict): LogLevel {
  if (verdict === "FAIL") return "error";
  if (verdict === "WARN") return "warn";
  if (verdict === "PASS") return "debug";
  return "info";
}

/** Plain text form of one verdict line. */
function formatResult(id: string, verdict: Verdict, title: string, detail: string): string {
  return `  [${verdict}] ${id} · ${title}${detail ? ` -- ${detail}` : ""}`;
}

/** Collects the log: writes the full plain log to disk, prints concise colored output to the terminal, and keeps verdicts. */
class Report {
  private readonly results: CheckResult[] = [];
  private readonly useColor = colorEnabled();

  constructor(
    readonly logPath: string,
    private readonly debugMode = false,
  ) {
    writeFileSync(logPath, "");
  }

  /** Appends one plain line to the log file and prints it to the terminal with `level` color. */
  line(text = "", level: LogLevel = "info", style?: "bold" | "dim"): void {
    appendFileSync(this.logPath, `${text}\n`);
    console.log(text === "" ? "" : this.paint(level, text, style));
  }

  /** Appends one verbose line to the log file; prints it in green only when `--debug` is set. */
  debug(text: string): void {
    appendFileSync(this.logPath, `${text}\n`);
    if (this.debugMode) console.log(this.paint("debug", text, "dim"));
  }

  /**
   * Appends a labelled, indented block to the log file (up to `limit` lines); prints it to the
   * terminal only when `--debug` is set, colored by `level`. Prints nothing for empty text.
   */
  block(label: string, text: string, limit = BLOCK_LINES, level: LogLevel = "debug"): void {
    const lines = text.replace(/\r/g, "").split("\n");
    while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    if (lines.length === 0) return;
    this.appendBlock(label, lines, limit);
    if (!this.debugMode) return;
    const style = level === "debug" ? "dim" : undefined;
    console.log(this.paint(level, `    ${label}:`, style));
    for (const line of lines.slice(0, limit)) console.log(this.paint(level, `      | ${line}`, style));
    if (lines.length > limit) console.log(this.paint(level, `      | ... ${lines.length - limit} more lines`, "dim"));
  }

  /** Prints the heading of a check group. `covers` goes to the log file and appears on the terminal with `--debug`. */
  section(check: Check): void {
    this.line();
    this.line(`== ${check.id} · ${check.title} ==`, "info", "bold");
    this.debug(`   covers: ${check.covers}`);
  }

  /** Records a verdict and prints it. */
  result(id: string, verdict: Verdict, title: string, detail = ""): void {
    this.results.push({ id, verdict, title, detail });
    this.emitResult(id, verdict, title, detail);
  }

  /** Prints the totals and every FAIL and WARN again. Returns the process exit code: 1 when a check failed. */
  summary(): number {
    this.line();
    this.line("== Summary ==", "info", "bold");
    this.emitTotals();
    for (const result of this.results) {
      if (result.verdict !== "FAIL" && result.verdict !== "WARN") continue;
      this.emitResult(result.id, result.verdict, result.title, result.detail);
    }
    this.line();
    if (this.count("FAIL") > 0 || this.count("WARN") > 0) {
      this.line("Bring back this log file. The block of a FAIL or WARN check holds the script, its output and the expectation.", "info");
    }
    this.line(`Log file: ${this.logPath}`, "info");
    return this.count("FAIL") > 0 ? 1 : 0;
  }

  /** Writes a plain block to the log file, cut to `limit` lines. */
  private appendBlock(label: string, lines: string[], limit: number): void {
    const out = [`    ${label}:`];
    for (const line of lines.slice(0, limit)) out.push(`      | ${line}`);
    if (lines.length > limit) out.push(`      | ... ${lines.length - limit} more lines`);
    appendFileSync(this.logPath, `${out.join("\n")}\n`);
  }

  /** Appends one verdict line plain to the log file and prints it colored to the terminal. */
  private emitResult(id: string, verdict: Verdict, title: string, detail: string): void {
    appendFileSync(this.logPath, `${formatResult(id, verdict, title, detail)}\n`);
    if (!this.useColor) {
      console.log(formatResult(id, verdict, title, detail));
      return;
    }
    const level = verdictLevel(verdict);
    if (verdict === "SKIP") {
      console.log(this.paint("info", formatResult(id, verdict, title, detail), "dim"));
      return;
    }
    const badge = this.paint(level, `[${verdict}]`, "bold");
    const body = this.paint(level, ` ${id} · ${title}`);
    const suffix = detail ? this.paint(level, ` -- ${detail}`, verdict === "PASS" ? "dim" : undefined) : "";
    console.log(`  ${badge}${body}${suffix}`);
  }

  /** Appends the plain totals line to the log file and prints it color-coded per verdict. */
  private emitTotals(): void {
    const plain: string[] = [];
    const colored: string[] = [];
    for (const verdict of VERDICTS) {
      const total = this.count(verdict);
      const token = `${verdict} ${total}`;
      plain.push(token);
      const style = total === 0 || verdict === "SKIP" ? "dim" : "bold";
      colored.push(this.paint(verdictLevel(verdict), token, style));
    }
    appendFileSync(this.logPath, `  ${plain.join(" · ")}\n`);
    console.log(`  ${colored.join(this.paint("info", " · ", "dim"))}`);
  }

  /** Applies terminal color when enabled; returns plain text otherwise. */
  private paint(level: LogLevel, text: string, style?: "bold" | "dim"): string {
    return this.useColor ? paintText(level, text, style) : text;
  }

  /** Number of results with `verdict`. */
  private count(verdict: Verdict): number {
    let total = 0;
    for (const result of this.results) if (result.verdict === verdict) total += 1;
    return total;
  }
}

/** Finds the programs and shells on this machine and runs commands in them. */
class Tools {
  readonly windows = process.platform === "win32";
  readonly bun: string | null;
  readonly git: string | null;
  readonly node: string | null;
  readonly claude: string | null;
  readonly rtk: string | null;
  readonly shells: Shell[] = [];
  private scriptCount = 0;

  constructor(
    private readonly report: Report,
    private readonly scriptDir: string,
  ) {
    mkdirSync(scriptDir, { recursive: true });
    this.bun = Bun.which("bun");
    this.git = Bun.which("git");
    this.node = Bun.which("node");
    this.claude = Bun.which("claude");
    this.rtk = Bun.which("rtk");
    const bash = this.windows ? this.gitBash() : Bun.which("bash");
    if (bash) this.shells.push({ family: "posix", id: this.windows ? "gitbash" : "bash", exe: bash, languageMode: "" });
    this.addPowerShell("ps5", this.windows ? Bun.which("powershell") : null);
    this.addPowerShell("ps7", Bun.which("pwsh"));
  }

  /** Runs a program and returns its output as UTF-8 text. Logs the command and its outcome unless `quiet`. */
  run(file: string, args: string[], options: RunOptions = {}): RunResult {
    // A `.cmd` or `.bat` shim (npm installs `claude.cmd`) starts only through cmd.exe.
    const shim = this.windows && /\.(cmd|bat)$/i.test(file);
    const started = Date.now();
    const child = spawnSync(shim ? `"${file}"` : file, shim ? args.map(quoteForCmd) : args, {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
      input: options.input,
      encoding: "utf8",
      timeout: options.timeoutMs ?? COMMAND_TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
      shell: shim,
      windowsHide: true,
    });
    const result: RunResult = {
      code: child.status,
      stdout: child.stdout ?? "",
      stderr: child.stderr ?? "",
      error: child.error ? child.error.message : null,
    };
    if (!options.quiet) this.logRun(options.label ?? [basename(file), ...args].join(" "), options.cwd, result, Date.now() - started);
    return result;
  }

  /**
   * Runs `script` in `shell` as one fresh process, which is how each Claude Code shell tool call runs.
   * A posix script goes through a file, so that no Windows argument quoting touches it.
   */
  shell(shell: Shell, script: string, options: RunOptions = {}): RunResult {
    this.report.block(`script (${shell.id})`, script, SCRIPT_LINES);
    if (shell.family === "powershell") {
      const label = `${basename(shell.exe)} -NoProfile -NonInteractive -Command <script>`;
      return this.run(shell.exe, ["-NoProfile", "-NonInteractive", "-Command", script], { ...options, label });
    }
    this.scriptCount += 1;
    const path = join(this.scriptDir, `step-${this.scriptCount}.sh`);
    writeFileSync(path, `${script}\n`);
    return this.run(shell.exe, [slashed(path)], { ...options, label: `${basename(shell.exe)} <script>` });
  }

  /** First line of what `file` prints for `args`, or a note when it does not run. */
  firstLine(file: string, args: string[]): string {
    const result = this.run(file, args, { quiet: true, timeoutMs: 60_000 });
    const line = `${result.stdout}\n${result.stderr}`.trim().split(/\r?\n/)[0] ?? "";
    return result.code === 0 ? line : `(exit ${result.code ?? "none"}${result.error ? `, ${result.error}` : ""}) ${line}`;
  }

  /** Git Bash on Windows. `bash` on PATH can be the WSL launcher, so the path comes from Git's own install. */
  private gitBash(): string | null {
    const configured = process.env.CLAUDE_CODE_GIT_BASH_PATH;
    if (configured && existsSync(configured)) return configured;
    if (!this.git) return null;
    const execPath = spawnSync(this.git, ["--exec-path"], { encoding: "utf8" }).stdout ?? "";
    // `git --exec-path` is `<root>/mingw64/libexec/git-core`.
    const candidate = join(resolve(execPath.trim(), "..", "..", ".."), "bin", "bash.exe");
    return existsSync(candidate) ? candidate : null;
  }

  /** Adds a PowerShell executable to the shells, with its language mode. */
  private addPowerShell(id: string, exe: string | null): void {
    if (!exe) return;
    const mode = this.run(exe, ["-NoProfile", "-NonInteractive", "-Command", "$ExecutionContext.SessionState.LanguageMode"], { quiet: true });
    this.shells.push({ family: "powershell", id, exe, languageMode: mode.stdout.trim() || "unknown" });
  }

  /** Logs one command and its outcome. */
  private logRun(label: string, cwd: string | undefined, result: RunResult, ms: number): void {
    this.report.debug(`    $ ${label}${cwd ? `   (cwd ${cwd})` : ""}`);
    this.report.debug(`    exit ${result.code ?? "none"} in ${ms} ms${result.error ? ` · spawn error: ${result.error}` : ""}`);
    this.report.block("stdout", result.stdout);
    this.report.block("stderr", result.stderr);
  }
}

/** Quotes one argument for a cmd.exe command line when it holds a space or a cmd metacharacter. */
function quoteForCmd(argument: string): string {
  return /[\s"&|<>^]/.test(argument) ? `"${argument}"` : argument;
}

/** A path with forward slashes: the form `cygpath -m` gives, which git, Git Bash and Win32 tools all accept. */
function slashed(path: string): string {
  return path.replace(/\\/g, "/");
}

/** Single-quotes text for a POSIX shell. */
function sh(text: string): string {
  return `'${text.replace(/'/g, "'\\''")}'`;
}

/** Single-quotes text for PowerShell. */
function ps(text: string): string {
  return `'${text.replace(/'/g, "''")}'`;
}

/** Text of an error or of any thrown value. */
function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `value` as an object, or an empty object when it is not one. */
function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** `value` as an array, or an empty array when it is not one. */
function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** The strings in `value`, when it is an array. */
function asStrings(value: unknown): string[] {
  const strings: string[] = [];
  for (const item of asArray(value)) if (typeof item === "string") strings.push(item);
  return strings;
}

/** Parses JSON text that may start with a byte-order mark. */
function parseJson(text: string): unknown {
  return JSON.parse(text.replace(/^﻿/, ""));
}

/** The first code points of `text`, to show a BOM or a wrong decoding. */
function codePoints(text: string): string {
  const points: string[] = [];
  for (const character of [...text].slice(0, 6)) points.push(`U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`);
  return points.join(" ");
}

/** Path of git, or a throw when the machine has none. */
function requireGit(context: Context): string {
  if (!context.tools.git) throw new Error("git is not on PATH");
  return context.tools.git;
}

/** Runs git in a scratch repository without logging. Throws with git's stderr when it fails. */
function gitOk(context: Context, repo: string, args: string[]): string {
  const result = context.tools.run(requireGit(context), ["-C", repo, ...args], { quiet: true, env: GIT_ENV });
  if (result.code !== 0) throw new Error(`setup: git ${args.join(" ")} failed (exit ${result.code}): ${result.stderr.trim() || result.error}`);
  return result.stdout;
}

/** The 30-line fixture file; the lines numbered in `changed` differ from the committed text. */
function lexerText(changed: number[]): string {
  const lines: string[] = [];
  for (let number = 1; number <= 30; number += 1) {
    const text = `line ${String(number).padStart(2, "0")}`;
    lines.push(changed.includes(number) ? `${text} changed` : text);
  }
  return `${lines.join("\n")}\n`;
}

/** Stages everything in a scratch repository and commits it. */
function commitAll(context: Context, repo: string, subject: string): void {
  gitOk(context, repo, ["add", "-A"]);
  gitOk(context, repo, ["commit", "-q", "-m", subject]);
}

/**
 * Creates a scratch repository under the sandbox with one commit, and returns its path.
 * Signing is off in it: the checks are about recipes, not about the machine's signing setup.
 */
function createRepo(context: Context, name: string): string {
  const repo = join(context.sandbox, name);
  mkdirSync(repo, { recursive: true });
  gitOk(context, repo, ["init", "-q"]);
  gitOk(context, repo, ["config", "user.name", "Deployment Check"]);
  gitOk(context, repo, ["config", "user.email", "deployment-check@example.invalid"]);
  gitOk(context, repo, ["config", "commit.gpgsign", "false"]);
  writeFileSync(join(repo, "lexer.txt"), lexerText([]));
  commitAll(context, repo, "chore: add the lexer fixture");
  return repo;
}

/** Creates an empty directory under the sandbox to serve as a recipe's `<tmpbase>`. */
function makeTmpbase(context: Context, name: string): string {
  const path = join(context.sandbox, name);
  mkdirSync(path, { recursive: true });
  return path;
}

/** Message of the newest commit, trailing whitespace removed. */
function headMessage(context: Context, repo: string): string {
  return gitOk(context, repo, ["--no-pager", "log", "-1", "--format=%B"]).replace(/\r/g, "").trimEnd();
}

/** Number of hunks in the staged (`cached`) or unstaged diff of the fixture file. */
function hunkCount(context: Context, repo: string, cached: boolean): number {
  const args = ["--no-pager", "diff", "--no-color", ...(cached ? ["--cached"] : []), "--", "lexer.txt"];
  let hunks = 0;
  for (const line of gitOk(context, repo, args).split("\n")) if (line.startsWith("@@ ")) hunks += 1;
  return hunks;
}

/** Runs `recipe` once per shell on this machine. A throw in one shell is recorded and the next shell still runs. */
function forEachShell(context: Context, id: string, recipe: (context: Context, shell: Shell, id: string) => void): void {
  for (const shell of context.tools.shells) {
    const shellId = `${id}.${shell.id}`;
    try {
      recipe(context, shell, shellId);
    } catch (error) {
      context.report.result(shellId, "FAIL", "the check itself threw", describe(error));
    }
  }
}

/**
 * The PowerShell wrapper of `references/staging-and-os.md` Sections 1 and 4: harmless stderr from a
 * native command does not throw, the exit code is kept, and `cleanup` always runs.
 */
function psGuarded(native: string, cleanup: string): string {
  return [
    "$global:LASTEXITCODE = $null",
    "$rc = 1",
    "try {",
    `  & { $ErrorActionPreference = 'Continue'; ${native} }`,
    "  $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }",
    "} finally {",
    `  ${cleanup}`,
    "}",
    "if ($rc -ne 0) { exit $rc }",
  ].join("\n");
}

/** The pre-allocation recipe for a posix shell (`references/staging-and-os.md` Section 1; `repair.md` for a directory). */
function posixAllocation(context: Context, tmpbase: string, kind: "file" | "dir"): string {
  // On Git Bash the recipe takes the base through `cygpath -m`, so that a Win32 file tool can open the result.
  const base = context.tools.windows ? `base="$(cygpath -m ${sh(tmpbase)})"` : `base=${sh(tmpbase)}`;
  const flag = kind === "dir" ? "-d " : "";
  return `${base}; tmp="$(mktemp ${flag}"\${base%/}/cc.XXXXXX")"; printf '%s\\n' "$tmp"`;
}

/** The pre-allocation recipe for PowerShell (`references/staging-and-os.md` Section 1; `repair.md` for a directory). */
function psAllocation(tmpbase: string, kind: "file" | "dir"): string {
  if (kind === "dir") {
    return `$D = Join-Path ${ps(tmpbase)} ("cc-$PID-" + (Get-Random)); New-Item -ItemType Directory -Path $D -ErrorAction Stop | Out-Null; $D`;
  }
  return `$tmp = Join-Path ${ps(tmpbase)} ("cc-$PID-" + (Get-Random) + ".tmp"); New-Item -ItemType File -Path $tmp -ErrorAction Stop | Out-Null; $tmp`;
}

/**
 * Runs the pre-allocation recipe and returns the new path, found by listing `tmpbase` (the printed path can be
 * garbled by a code page). Records a FAIL and returns null when the recipe did not create exactly one entry.
 */
function allocate(context: Context, shell: Shell, id: string, tmpbase: string, kind: "file" | "dir"): string | null {
  const before = new Set(readdirSync(tmpbase));
  const script = shell.family === "posix" ? posixAllocation(context, tmpbase, kind) : psAllocation(tmpbase, kind);
  const run = context.tools.shell(shell, script);
  const created: string[] = [];
  for (const name of readdirSync(tmpbase)) if (!before.has(name)) created.push(name);
  if (run.code !== 0 || created.length !== 1) {
    context.report.result(`${id}.alloc`, "FAIL", "temp pre-allocation", `exit ${run.code}, ${created.length} new entries in ${tmpbase}`);
    return null;
  }
  const printed = run.stdout.trim().split(/\r?\n/).pop() ?? "";
  if (!existsSync(printed)) {
    context.report.result(`${id}.alloc`, "WARN", "the printed temp path does not open", `printed ${JSON.stringify(printed)}, real ${join(tmpbase, created[0])}`);
  }
  return join(tmpbase, created[0]);
}

/** Records a WARN when a recipe left its temp file or directory behind. */
function judgeRemoved(context: Context, id: string, path: string): void {
  if (existsSync(path)) context.report.result(`${id}.cleanup`, "WARN", "the recipe left its temp path behind", path);
}

/** Records whether the commit a recipe made carries `expected` as its message. */
function judgeCommit(context: Context, id: string, title: string, repo: string, run: RunResult, expected: string): void {
  if (run.code !== 0) {
    context.report.result(id, "FAIL", title, `the recipe exited ${run.code ?? "without a code"}`);
    return;
  }
  const actual = headMessage(context, repo);
  if (actual === expected) {
    context.report.result(id, "PASS", title, "message stored as UTF-8 without a BOM");
    return;
  }
  context.report.block("expected message", expected, BLOCK_LINES, "error");
  context.report.block("actual message", actual, BLOCK_LINES, "error");
  context.report.result(id, "FAIL", title, `the stored message differs; it starts with ${codePoints(actual)}`);
}

/** Records whether hunks 1 and 3 of the fixture are staged and hunk 2 is not. */
function judgeHunks(context: Context, id: string, title: string, repo: string, run: RunResult): void {
  const staged = hunkCount(context, repo, true);
  const unstaged = hunkCount(context, repo, false);
  if (run.code === 0 && staged === 2 && unstaged === 1) {
    context.report.result(id, "PASS", title, "2 hunks staged, 1 left in the working tree");
    return;
  }
  context.report.result(id, "FAIL", title, `exit ${run.code}, ${staged} hunks staged (want 2), ${unstaged} unstaged (want 1)`);
}

/** Returns `patch` without its `index`-th hunk (counted from 1). Line endings stay as they are. */
function dropHunk(patch: string, index: number): string {
  let hunk = 0;
  const kept: string[] = [];
  for (const line of patch.split(/(?<=\n)/)) {
    if (line.startsWith("@@ ")) hunk += 1;
    if (hunk !== index) kept.push(line);
  }
  return kept.join("");
}

/** The apply-and-delete step of `references/staging-and-os.md` Section 2, for one shell. */
function applyScript(shell: Shell, repo: string, patch: string): string {
  if (shell.family === "posix") {
    return `tmp=${sh(slashed(patch))}; trap 'rm -f "$tmp"' EXIT; git -C ${sh(slashed(repo))} apply --cached --recount --whitespace=nowarn "$tmp"`;
  }
  return psGuarded(
    `git -C ${ps(repo)} apply --cached --recount --whitespace=nowarn ${ps(patch)}`,
    `Remove-Item -LiteralPath ${ps(patch)} -ErrorAction SilentlyContinue`,
  );
}

/** Relative paths (forward slashes) of the files under `root`, OS clutter left out. */
function listFiles(root: string, prefix = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    if (CLUTTER.has(entry.name)) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...listFiles(root, path));
    else found.push(path);
  }
  return found.sort();
}

/** Compares a deployed file with its source. */
function compareFile(source: string, target: string): FileState {
  if (!existsSync(target)) return "missing";
  const wanted = readFileSync(source);
  const actual = readFileSync(target);
  if (wanted.equals(actual)) return "same";
  return wanted.toString("utf8").replace(/\r\n/g, "\n") === actual.toString("utf8").replace(/\r\n/g, "\n") ? "eol" : "different";
}

/**
 * Compares the files `names` of `sourceDir` with `targetDir` and records one verdict.
 * With `extras`, files that exist only in the target are listed too: a stale reference file can still be loaded.
 */
function judgeTree(context: Context, id: string, title: string, sourceDir: string, targetDir: string, names: string[], extras: boolean): void {
  const problems: string[] = [];
  let eolOnly = 0;
  for (const name of names) {
    const state = compareFile(join(sourceDir, name), join(targetDir, name));
    if (state === "eol") eolOnly += 1;
    if (state === "missing" || state === "different") problems.push(`${state}: ${name}`);
  }
  const stale: string[] = [];
  if (extras && existsSync(targetDir)) {
    for (const name of listFiles(targetDir)) if (!names.includes(name) && !name.startsWith(LOCAL_DATA_DIR)) stale.push(name);
  }
  if (problems.length > 0) {
    context.report.block("files that differ from the repository", problems.join("\n"), BLOCK_LINES, "error");
    context.report.result(id, "FAIL", title, `${problems.length} of ${names.length} files missing or different in ${targetDir}`);
    return;
  }
  if (stale.length > 0) {
    context.report.block("files only in the deployed copy", stale.join("\n"), BLOCK_LINES, "warn");
    context.report.result(id, "WARN", title, `not in the repository: ${stale.length}; left from an older version?`);
    return;
  }
  context.report.result(id, "PASS", title, `identical to the repository: ${names.length}${eolOnly > 0 ? ` (${eolOnly} differ only in line endings)` : ""}`);
}

/** Records one `name value` line of the environment block (log file, and terminal under `--debug`). */
function fact(context: Context, name: string, value: string): void {
  context.report.debug(`    ${name.padEnd(22)} ${value}`);
}

/** Prints a global git setting that changes how the recipes behave. */
function gitFact(context: Context, key: string): void {
  if (!context.tools.git) return;
  const result = context.tools.run(context.tools.git, ["config", "--get", key], { quiet: true });
  fact(context, `git ${key}`, result.stdout.trim() || "(unset)");
}

/** Prints the shells, and what each one reports about itself. */
function shellFacts(context: Context): void {
  const { tools } = context;
  for (const shell of tools.shells) {
    if (shell.family === "posix") {
      fact(context, `shell ${shell.id}`, `${shell.exe} · ${tools.firstLine(shell.exe, ["--version"])}`);
      continue;
    }
    const probe = "$PSVersionTable.PSVersion.ToString() + ' · policy ' + (Get-ExecutionPolicy) + ' · output code page ' + [Console]::OutputEncoding.CodePage";
    fact(context, `shell ${shell.id}`, `${shell.exe} · ${shell.languageMode} · ${tools.firstLine(shell.exe, ["-NoProfile", "-NonInteractive", "-Command", probe])}`);
  }
  if (tools.shells.length === 0) fact(context, "shells", "(none found)");
}

/** Records a WARN when a posix shell lacks a utility the recipes call. */
function judgeShellUtilities(context: Context): void {
  const names = ["mktemp", "awk", "sed", "find", "cp", "tr", "base64", "iconv", ...(context.tools.windows ? ["cygpath", "powershell.exe"] : [])];
  for (const shell of context.tools.shells) {
    if (shell.family !== "posix") continue;
    const script = `for c in ${names.join(" ")}; do command -v "$c" >/dev/null 2>&1 || printf 'missing %s\\n' "$c"; done`;
    const run = context.tools.shell(shell, script);
    if (run.stdout.trim() !== "") context.report.result(`env.utilities.${shell.id}`, "WARN", "a utility the recipes call is missing", run.stdout.trim().replace(/\r?\n/g, ", "));
  }
}

/** Check group `env`: records the facts that explain a failure further down, and the few that are faults themselves. */
function checkEnvironment(context: Context): void {
  const { report, tools } = context;
  fact(context, "platform", `${process.platform} ${process.arch} ${release()}`);
  fact(context, "bun", `${Bun.version} · ${process.execPath}`);
  fact(context, "repository agents/", context.repoAgents);
  fact(context, "config directory", `${context.configDir}${existsSync(context.configDir) ? "" : "  (missing)"}`);
  fact(context, "HOME", process.env.HOME ?? "(unset)");
  fact(context, "USERPROFILE", process.env.USERPROFILE ?? "(unset)");
  fact(context, "CLAUDE_CONFIG_DIR", process.env.CLAUDE_CONFIG_DIR ?? "(unset)");
  fact(context, "CLAUDE_CODE_GIT_BASH_PATH", process.env.CLAUDE_CODE_GIT_BASH_PATH ?? "(unset)");
  fact(context, "sandbox", context.sandbox);
  fact(context, "git", tools.git ? `${tools.git} · ${tools.firstLine(tools.git, ["--version"])}` : "(not found)");
  fact(context, "node", tools.node ? `${tools.node} · ${tools.firstLine(tools.node, ["--version"])}` : "(not found)");
  fact(context, "claude", tools.claude ? `${tools.claude} · ${tools.firstLine(tools.claude, ["--version"])}` : "(not found)");
  fact(context, "rtk", tools.rtk ? `${tools.rtk} · ${tools.firstLine(tools.rtk, ["--version"])}` : "(not found)");
  shellFacts(context);
  for (const key of ["core.autocrlf", "core.symlinks", "core.longpaths", "core.hooksPath", "commit.gpgsign", "i18n.commitEncoding"]) gitFact(context, key);
  if (tools.windows) fact(context, "console code page", tools.firstLine("cmd.exe", ["/d", "/c", "chcp"]));

  if (!tools.git) report.result("env.git", "FAIL", "git is not on PATH", "every recipe check below needs it");
  if (tools.windows && !tools.shells.some(isPosixShell)) {
    report.result("env.gitbash", "WARN", "Git Bash not found", "set CLAUDE_CODE_GIT_BASH_PATH to bash.exe; the Git Bash recipes are skipped");
  }
  if (process.env.CLAUDE_CONFIG_DIR) {
    report.result("env.config-dir", "FAIL", "CLAUDE_CONFIG_DIR is set", "the ledger command and the allow rules are fixed to ~/.claude; this deployment does not cover a moved config directory");
  }
  if (/[^\x20-\x7E]/.test(`${context.sandbox}${context.configDir}`)) {
    report.result("env.non-ascii-path", "WARN", "the home or temp path has non-ASCII characters", "Windows PowerShell 5.1 garbles such paths on redirected output; prefer Git Bash (see swarm references/windows-shells.md Section 1)");
  }
  for (const shell of tools.shells) {
    if (shell.family === "powershell" && shell.languageMode !== "FullLanguage") {
      report.result(`env.language-mode.${shell.id}`, "WARN", `PowerShell language mode is ${shell.languageMode}`, "recipes that call .NET are skipped; the skills fall back to the host file tools");
    }
  }
  judgeShellUtilities(context);
  const shellIds: string[] = [];
  for (const shell of tools.shells) shellIds.push(shell.id);
  report.result("env", "INFO", "environment recorded", `${process.platform} ${process.arch} · bun ${Bun.version} · shells: ${shellIds.join(", ") || "none"}`);
}

/** True for a posix shell. */
function isPosixShell(shell: Shell): boolean {
  return shell.family === "posix";
}

/** Records whether `CLAUDE.md` imports `AGENTS.md`, and whether the RTK import is there once. */
function judgeClaudeMd(context: Context): void {
  const { report } = context;
  const path = join(context.configDir, "CLAUDE.md");
  if (!existsSync(path)) {
    report.result("files.claude-md", "FAIL", "CLAUDE.md", `${path} is missing; create it with the line @AGENTS.md`);
    return;
  }
  let agents = 0;
  let rtk = 0;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (line.trim() === "@AGENTS.md") agents += 1;
    if (line.trim() === "@RTK.md") rtk += 1;
  }
  if (agents === 0) {
    report.result("files.claude-md", "FAIL", "CLAUDE.md", "no line `@AGENTS.md`: Claude Code does not load a user-level AGENTS.md by itself");
    return;
  }
  if (rtk > 1) report.result("files.rtk-import", "WARN", "CLAUDE.md imports @RTK.md more than once", `${rtk} lines; keep one`);
  if (rtk > 0 && !existsSync(join(context.configDir, "RTK.md"))) report.result("files.rtk-import", "WARN", "CLAUDE.md imports @RTK.md", "~/.claude/RTK.md is missing; `rtk init -g` creates it");
  if (rtk === 0 && context.tools.rtk) report.result("files.rtk-import", "WARN", "RTK is installed", "CLAUDE.md has no line `@RTK.md`");
  report.result("files.claude-md", "PASS", "CLAUDE.md", "imports @AGENTS.md");
}

/** Check group `files`: the deployed copies against this repository. */
function checkDeployedFiles(context: Context): void {
  const { repoAgents, configDir } = context;
  judgeTree(context, "files.agents-md", "AGENTS.md", repoAgents, configDir, ["AGENTS.md"], false);
  const rules: string[] = [];
  for (const name of readdirSync(join(repoAgents, "rules"))) if (name.endsWith(".md")) rules.push(name);
  judgeTree(context, "files.rules", "rules/*.md", join(repoAgents, "rules"), join(configDir, "rules"), rules, false);
  for (const skill of SKILLS) {
    const source = join(repoAgents, "skills", skill);
    judgeTree(context, `files.skill.${skill}`, `skills/${skill}`, source, join(configDir, "skills", skill), listFiles(source), true);
  }
  judgeClaudeMd(context);
}

/** Reads the `permissions` lists of a settings file. */
function readPermissions(path: string): Permissions {
  const permissions = asRecord(asRecord(parseJson(readFileSync(path, "utf8"))).permissions);
  return { allow: asStrings(permissions.allow), deny: asStrings(permissions.deny), ask: asStrings(permissions.ask) };
}

/** True for an allow rule that lets every `bun` or `node` command, or every shell command, run. */
function isBroadShellRule(rule: string): boolean {
  return /^(Bash|PowerShell)(\((\*|(bun|node)[ :]?\*)\))?$/.test(rule);
}

/** Check group `settings`: every rule of `settings.permissions.json` is in `settings.json`, and no older ledger rule is left. */
function checkSettings(context: Context): void {
  const { report } = context;
  const path = join(context.configDir, "settings.json");
  const wantedPath = join(context.repoAgents, "settings.permissions.json");
  if (!existsSync(wantedPath)) {
    report.result("settings", "FAIL", "settings.permissions.json", `${wantedPath} is missing; run check-deployment.ts from the repository's agents/ directory`);
    return;
  }
  const wanted = readPermissions(wantedPath);
  if (!existsSync(path)) {
    report.result("settings", "FAIL", "settings.json", `${path} is missing; merge agents/settings.permissions.json into it`);
    return;
  }
  let actual: Permissions;
  try {
    actual = readPermissions(path);
  } catch (error) {
    report.result("settings", "FAIL", "settings.json is not valid JSON", describe(error));
    return;
  }
  for (const list of PERMISSION_LISTS) {
    const missing: string[] = [];
    for (const rule of wanted[list]) if (!actual[list].includes(rule)) missing.push(rule);
    if (missing.length > 0) report.block(`rules missing from permissions.${list}`, missing.join("\n"), BLOCK_LINES, "error");
    report.result(`settings.${list}`, missing.length > 0 ? "FAIL" : "PASS", `permissions.${list}`, `${wanted[list].length - missing.length} of ${wanted[list].length} rules present`);
  }
  const stale: string[] = [];
  const broad: string[] = [];
  for (const rule of actual.allow) {
    if ((rule.includes("usage-ledger") || rule.includes("kpi-digest")) && !wanted.allow.includes(rule)) stale.push(rule);
    if (isBroadShellRule(rule)) broad.push(rule);
  }
  if (stale.length > 0) {
    report.block("allow rules for the ledger or kpi scripts that this repository does not have", stale.join("\n"), BLOCK_LINES, "error");
    report.result("settings.stale", "FAIL", "older ledger or kpi allow rules are still there", "remove them: the current rules replace them, and one that starts with `*` lets any bun or node command run without a prompt");
  }
  if (broad.length > 0) {
    report.block("broad allow rules", broad.join("\n"), BLOCK_LINES, "warn");
    report.result("settings.broad", "WARN", "an allow rule covers every bun, node or shell command", "the headless probe cannot tell whether the ledger rule itself matches");
  }
}

/** Arguments of a ledger `record` call for this check. */
function recordArgs(script: string, session: string, event: string, ledger: string): string[] {
  return [script, "record", "--skill", "deployment-check", "--session", session, "--event", event, "--ledger", ledger];
}

/** Records two lines with `runtime` and verifies the chain. */
function ledgerRoundTrip(context: Context, id: string, runtime: string, script: string, ledger: string): void {
  const { tools, report } = context;
  const first = tools.run(runtime, recordArgs(script, "round-trip", "round-trip-1", ledger));
  const second = tools.run(runtime, recordArgs(script, "round-trip", "round-trip-2", ledger));
  const verify = tools.run(runtime, [script, "verify", "--ledger", ledger]);
  const ok = first.code === 0 && second.code === 0 && verify.code === 0 && /^ok\b.*\b2 lines\b/.test(verify.stdout.trim());
  report.result(id, ok ? "PASS" : "FAIL", `record twice, then verify, under ${basename(runtime)}`, ok ? "chain of 2 lines verifies" : `exits ${first.code}/${second.code}/${verify.code}; want "ok · 2 lines"`);
}

/** The script skips a ledger path that is not `.jsonl`, and a `--since` that is not a time: a `skipped:` line, exit 0, nothing written. */
function ledgerRejects(context: Context, script: string, dir: string): void {
  const { tools, report } = context;
  const wrongName = join(dir, "not-a-ledger.txt");
  const named = tools.run(process.execPath, recordArgs(script, "reject", "reject-name", wrongName));
  const since = tools.run(process.execPath, [...recordArgs(script, "reject", "reject-since", join(dir, "since.jsonl")), "--since", "yesterday"]);
  const skipped = named.code === 0 && named.stdout.startsWith("skipped:") && since.code === 0 && since.stdout.startsWith("skipped:");
  const ok = skipped && !existsSync(wrongName);
  report.result("ledger.reject", ok ? "PASS" : "FAIL", "skips a non-.jsonl ledger path and a --since that is not a time", ok ? "" : `exits ${named.code}/${since.code}, want 0/0 and "skipped:"; ${existsSync(wrongName) ? "the .txt file was created" : "no .txt file"}`);
}

/** `verify` reports an edited line. */
function ledgerTamper(context: Context, script: string, dir: string): void {
  const { tools, report } = context;
  const original = readFileSync(join(dir, "bun.jsonl"), "utf8");
  if (!original.includes("round-trip-1")) {
    report.result("ledger.tamper", "FAIL", "verify reports an edited line", "the fixture line was not found in the ledger");
    return;
  }
  const edited = join(dir, "edited.jsonl");
  writeFileSync(edited, original.replace("round-trip-1", "round-trip-9"));
  const verify = tools.run(process.execPath, [script, "verify", "--ledger", edited]);
  const ok = verify.code === 1 && verify.stdout.includes("BROKEN at line 1");
  report.result("ledger.tamper", ok ? "PASS" : "FAIL", "verify reports an edited line", ok ? "" : `exit ${verify.code}; want exit 1 and "BROKEN at line 1"`);
}

/** The same round trip under Node 24 or later, which the README names as an alternative to bun. */
function ledgerUnderNode(context: Context, script: string, dir: string): void {
  const { tools, report } = context;
  if (!tools.node) {
    report.result("ledger.node", "SKIP", "record and verify under node", "node is not on PATH");
    return;
  }
  const version = tools.firstLine(tools.node, ["--version"]);
  const major = Number(/^v(\d+)/.exec(version)?.[1] ?? "0");
  if (major < 24) {
    report.result("ledger.node", "SKIP", "record and verify under node", `${version}: needs 24 or later`);
    return;
  }
  ledgerRoundTrip(context, "ledger.node", tools.node, script, join(dir, "node.jsonl"));
}

/** The ledger command for one shell: uses `bun.cmd` in PowerShell when `bun` on PATH is an npm shim (so `bun.ps1` is not hit). */
function ledgerCommand(powershell: boolean, bunPath: string | null): string {
  const npmShim = bunPath !== null && (/\.(cmd|bat)$/i.test(bunPath) || existsSync(join(dirname(bunPath), "bun.cmd")));
  const runtime = powershell && npmShim ? "bun.cmd" : "bun";
  return `${runtime} ${powershell ? LEDGER_TARGET_PS : LEDGER_TARGET}`;
}

/** The ledger command, written as the skills write it, run in one shell: `~` or `$HOME` must reach the deployed script. */
function ledgerInShell(context: Context, shell: Shell, id: string): void {
  const ledger = join(context.sandbox, "ledger", `shell-${shell.id}.jsonl`);
  const session = `shell-${shell.id}`;
  const tail = `record --skill deployment-check --session ${session} --event shell-form --ledger`;
  const command = ledgerCommand(shell.family === "powershell", context.tools.bun);
  const script = shell.family === "posix"
    ? `${command} ${tail} ${sh(slashed(ledger))}`
    : `$global:LASTEXITCODE = $null; ${command} ${tail} ${ps(ledger)}; $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }; exit $rc`;
  const run = context.tools.shell(shell, script);
  const written = existsSync(ledger) && readFileSync(ledger, "utf8").includes(`"session":"${session}"`);
  const ok = run.code === 0 && written;
  context.report.result(id, ok ? "PASS" : "FAIL", "the ledger command as the skills write it", ok ? "the path resolves to the deployed script and the line is written" : `exit ${run.code}; ledger line ${written ? "written" : "not written"}`);
}

/** The most recently written session transcript under `<config>/projects`, or null. */
function newestTranscript(configDir: string): string | null {
  const projects = join(configDir, "projects");
  if (!existsSync(projects)) return null;
  let newest: string | null = null;
  let newestTime = 0;
  for (const project of readdirSync(projects, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    for (const name of readdirSync(join(projects, project.name))) {
      if (!TRANSCRIPT_NAME.test(name)) continue;
      const path = join(projects, project.name, name);
      const time = statSync(path).mtimeMs;
      if (time > newestTime) {
        newestTime = time;
        newest = path;
      }
    }
  }
  return newest;
}

/** The script finds a real session transcript and counts its tokens. Only the totals are printed. */
function ledgerTranscript(context: Context, script: string, dir: string): void {
  const { tools, report } = context;
  const transcript = newestTranscript(context.configDir);
  if (!transcript) {
    report.result("ledger.transcript", "SKIP", "reads a session transcript", "no session transcript under ~/.claude/projects yet");
    return;
  }
  const session = basename(transcript, ".jsonl");
  const ledger = join(dir, "transcript.jsonl");
  const run = tools.run(process.execPath, [...recordArgs(script, session, "transcript-lookup", ledger), "--since", "last"]);
  const line = existsSync(ledger) ? readFileSync(ledger, "utf8").trim().split("\n").pop() ?? "" : "";
  const cost = line === "" ? {} : asRecord(asRecord(parseJson(line)).cost);
  if (run.code === 0 && cost.source === "claude-code transcript") {
    report.result("ledger.transcript", "PASS", "reads a session transcript", `session ${session}: ${String(cost.total_tokens)} tokens, ${String(cost.subagents)} subagents`);
    return;
  }
  report.result("ledger.transcript", "WARN", "reads a session transcript", `exit ${run.code}; cost.source ${String(cost.source)}; reason ${String(cost.reason)}`);
}

/** Check group `ledger`: the usage-ledger script, alone and through each shell. */
function checkLedger(context: Context): void {
  const { report } = context;
  const deployed = join(context.configDir, LEDGER_SCRIPT);
  const script = existsSync(deployed) ? deployed : join(context.repoAgents, LEDGER_SCRIPT);
  report.debug(`    script under test: ${script}${script === deployed ? "" : "  (not deployed: the repository copy)"}`);
  const dir = join(context.sandbox, "ledger");
  mkdirSync(dir, { recursive: true });
  ledgerRoundTrip(context, "ledger.bun", process.execPath, script, join(dir, "bun.jsonl"));
  ledgerRejects(context, script, dir);
  ledgerTamper(context, script, dir);
  ledgerUnderNode(context, script, dir);
  if (script === deployed) forEachShell(context, "ledger.shell", ledgerInShell);
  else report.result("ledger.shell", "SKIP", "the ledger command as the skills write it", `${deployed} is missing: deploy the skills first`);
  ledgerTranscript(context, script, dir);
}

/** A scratch repository with one staged change to the fixture. */
function repoWithStagedChange(context: Context, name: string): string {
  const repo = createRepo(context, name);
  writeFileSync(join(repo, "lexer.txt"), lexerText([2]));
  gitOk(context, repo, ["add", "--", "lexer.txt"]);
  return repo;
}

/** Recipe: the commit message comes from a heredoc on standard input (posix shells). */
function commitFromStdin(context: Context, shell: Shell, id: string): void {
  if (shell.family !== "posix") return;
  const repo = repoWithStagedChange(context, `commit-stdin-${shell.id}`);
  const script = [`git -C ${sh(slashed(repo))} commit --cleanup=whitespace -F - <<'EOF'`, UTF8_MESSAGE, "EOF"].join("\n");
  judgeCommit(context, id, "commit message from a heredoc (SKILL.md Step 5)", repo, context.tools.shell(shell, script), UTF8_MESSAGE);
}

/** Recipe: pre-allocate a temp file, let the host write the message, commit with `-F`, delete the file. */
function commitFromFile(context: Context, shell: Shell, id: string): void {
  const repo = repoWithStagedChange(context, `commit-file-${shell.id}`);
  const tmp = allocate(context, shell, id, makeTmpbase(context, `tmp-commit-file-${shell.id}`), "file");
  if (!tmp) return;
  writeFileSync(tmp, `${UTF8_MESSAGE}\n`);
  const script = shell.family === "posix"
    ? `tmp=${sh(slashed(tmp))}; trap 'rm -f "$tmp"' EXIT; git -C ${sh(slashed(repo))} commit --cleanup=whitespace -F "$tmp"`
    : psGuarded(`git -C ${ps(repo)} commit --cleanup=whitespace -F ${ps(tmp)}`, `Remove-Item -LiteralPath ${ps(tmp)} -ErrorAction SilentlyContinue`);
  judgeCommit(context, id, "commit message from a pre-allocated file (staging-and-os.md Sections 1 and 4)", repo, context.tools.shell(shell, script), UTF8_MESSAGE);
  judgeRemoved(context, id, tmp);
}

/** Recipe: PowerShell here-string written with `[System.IO.File]::WriteAllText` (FullLanguage only). */
function commitFromHereString(context: Context, shell: Shell, id: string): void {
  if (shell.family !== "powershell") return;
  const title = "commit message from a PowerShell here-string (staging-and-os.md Section 4)";
  if (shell.languageMode !== "FullLanguage") {
    context.report.result(id, "SKIP", title, `language mode is ${shell.languageMode}; the skill uses the pre-allocated file instead`);
    return;
  }
  const repo = repoWithStagedChange(context, `commit-herestring-${shell.id}`);
  const tmpbase = makeTmpbase(context, `tmp-commit-herestring-${shell.id}`);
  const script = [
    "$msg = @'",
    UTF8_MESSAGE,
    "'@ -replace \"`r`n\",\"`n\"",
    `$tmp = Join-Path ${ps(tmpbase)} ("cc-$PID-" + (Get-Random) + ".tmp")`,
    "$global:LASTEXITCODE = $null",
    "$rc = 1",
    "try {",
    "  [System.IO.File]::WriteAllText($tmp, $msg, [System.Text.UTF8Encoding]::new($false))",
    `  & { $ErrorActionPreference = 'Continue'; git -C ${ps(repo)} commit --cleanup=whitespace -F $tmp }`,
    "  $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }",
    "} finally {",
    "  Remove-Item -LiteralPath $tmp -ErrorAction SilentlyContinue",
    "}",
    "if ($rc -ne 0) { exit $rc }",
  ].join("\n");
  judgeCommit(context, id, title, repo, context.tools.shell(shell, script), UTF8_MESSAGE);
  if (readdirSync(tmpbase).length > 0) context.report.result(`${id}.cleanup`, "WARN", "the recipe left its temp file behind", tmpbase);
}

/** Check group `commit`: the ways `conventional-commits` passes a commit message to git. */
function checkCommitRecipes(context: Context): void {
  forEachShell(context, "commit.stdin", commitFromStdin);
  forEachShell(context, "commit.file", commitFromFile);
  forEachShell(context, "commit.herestring", commitFromHereString);
}

/** A scratch repository whose fixture has three unstaged hunks. */
function repoWithThreeHunks(context: Context, name: string): string {
  const repo = createRepo(context, name);
  writeFileSync(join(repo, "lexer.txt"), lexerText([2, 15, 28]));
  return repo;
}

/** Recipe: `git diff | awk | git apply --cached` selects hunks 1 and 3 (posix shells). */
function stageHunksWithAwk(context: Context, shell: Shell, id: string): void {
  if (shell.family !== "posix") return;
  const repo = repoWithThreeHunks(context, `stage-awk-${shell.id}`);
  const at = `git -C ${sh(slashed(repo))}`;
  const script = `${at} ${DIFF} '--' ':(literal)lexer.txt' | awk 'BEGIN{h=0} /^@@ /{h++} h==0 || h==1 || h==3' | ${at} apply --cached --recount --whitespace=nowarn -`;
  judgeHunks(context, id, "whole-hunk selection with awk (staging-and-os.md Section 2)", repo, context.tools.shell(shell, script));
}

/** Recipe: `git diff --output=<tmpfile>`, the host edits the patch, `git apply --cached` (every shell). */
function stageHunksFromPatchFile(context: Context, shell: Shell, id: string): void {
  const title = "diff to a file, edit, apply (staging-and-os.md Section 2)";
  const repo = repoWithThreeHunks(context, `stage-patch-${shell.id}`);
  const tmp = allocate(context, shell, id, makeTmpbase(context, `tmp-stage-patch-${shell.id}`), "file");
  if (!tmp) return;
  const capture = shell.family === "posix"
    ? `git -C ${sh(slashed(repo))} ${DIFF} ${sh(`--output=${slashed(tmp)}`)} '--' ':(literal)lexer.txt'`
    : `$global:LASTEXITCODE = $null\n& { $ErrorActionPreference = 'Continue'; git -C ${ps(repo)} ${DIFF} ${ps(`--output=${tmp}`)} '--' ':(literal)lexer.txt' }\nif ($LASTEXITCODE -ne 0) { exit 1 }`;
  const captured = context.tools.shell(shell, capture);
  const patch = readFileSync(tmp, "utf8");
  if (captured.code !== 0 || !patch.startsWith("diff --git ")) {
    context.report.result(id, "FAIL", title, `capturing the diff: exit ${captured.code}; the patch file starts with ${codePoints(patch) || "nothing"}`);
    return;
  }
  writeFileSync(tmp, dropHunk(patch, 2));
  judgeHunks(context, id, title, repo, context.tools.shell(shell, applyScript(shell, repo, tmp)));
  judgeRemoved(context, id, tmp);
}

/** Recipe: stage the first two lines of a new untracked file with a hand-written patch (every shell). */
function stagePartOfNewFile(context: Context, shell: Shell, id: string): void {
  const title = "split a new untracked file with a patch (staging-and-os.md Section 3)";
  const repo = createRepo(context, `stage-newfile-${shell.id}`);
  writeFileSync(join(repo, "notes.txt"), "alpha\nbeta\ngamma\ndelta\n");
  const tmp = allocate(context, shell, id, makeTmpbase(context, `tmp-stage-newfile-${shell.id}`), "file");
  if (!tmp) return;
  writeFileSync(tmp, "diff --git a/notes.txt b/notes.txt\nnew file mode 100644\n--- /dev/null\n+++ b/notes.txt\n@@ -0,0 +1,1 @@\n+alpha\n+beta\n");
  const run = context.tools.shell(shell, applyScript(shell, repo, tmp));
  const staged = context.tools.run(requireGit(context), ["-C", repo, "--no-pager", "show", ":notes.txt"], { quiet: true }).stdout;
  const status = gitOk(context, repo, ["status", "--porcelain=v1", "--", "notes.txt"]).trimEnd();
  const ok = run.code === 0 && staged.replace(/\r/g, "") === "alpha\nbeta\n" && status.startsWith("AM ");
  context.report.result(id, ok ? "PASS" : "FAIL", title, ok ? "index holds the first two lines; status AM" : `exit ${run.code}; index ${JSON.stringify(staged)}; status ${JSON.stringify(status)}`);
  judgeRemoved(context, id, tmp);
}

/** Check group `stage`: partial staging without `git add -p`. */
function checkStagingRecipes(context: Context): void {
  forEachShell(context, "stage.awk", stageHunksWithAwk);
  forEachShell(context, "stage.patch", stageHunksFromPatchFile);
  forEachShell(context, "stage.newfile", stagePartOfNewFile);
}

/**
 * Runs the untracked-link check for one path and returns what the recipe says:
 * `safe` (may be read and staged), `link` (a symlink or junction: skip it), or `error`.
 */
function linkAnswer(context: Context, shell: Shell, path: string): "safe" | "link" | "error" {
  const { tools } = context;
  if (shell.family === "powershell") {
    const run = tools.shell(shell, `-not ((Get-Item -Force -LiteralPath ${ps(path)} -ErrorAction Stop).Attributes -match 'ReparsePoint')`);
    if (run.code !== 0) return "error";
    return run.stdout.trim() === "True" ? "safe" : run.stdout.trim() === "False" ? "link" : "error";
  }
  if (!tools.windows) {
    const run = tools.shell(shell, `[ -e ${sh(path)} ] && [ ! -L ${sh(path)} ]`);
    return run.code === 0 ? "safe" : run.code === 1 ? "link" : "error";
  }
  const script = `P="$(cygpath -wa -- ${sh(slashed(path))})" powershell.exe -NoProfile -Command '$ErrorActionPreference="Stop"; if ((Get-Item -Force -LiteralPath $env:P -ErrorAction Stop).Attributes -match "ReparsePoint") { exit 2 }'`;
  const run = tools.shell(shell, script);
  return run.code === 0 ? "safe" : run.code === 2 ? "link" : "error";
}

/** Recipe: the untracked symlink and junction check answers `safe` for a file and `link` for a directory link. */
function checkUntrackedLink(context: Context, shell: Shell, id: string): void {
  const dir = makeTmpbase(context, `link-${shell.id}`);
  const plain = join(dir, "plain.txt");
  const target = join(dir, "target-dir");
  const link = join(dir, "linked-dir");
  writeFileSync(plain, "plain\n");
  mkdirSync(target);
  // `junction` matters on Windows only, where it needs no administrator right; elsewhere this is a symlink.
  symlinkSync(target, link, "junction");
  const forPlain = linkAnswer(context, shell, plain);
  const forLink = linkAnswer(context, shell, link);
  const ok = forPlain === "safe" && forLink === "link";
  context.report.result(id, ok ? "PASS" : "FAIL", "untracked symlink and junction check (SKILL.md Step 1, staging-and-os.md Section 1)", `plain file: ${forPlain} (want safe); ${context.tools.windows ? "junction" : "symlink"}: ${forLink} (want link)`);
}

/** Check group `link`: the check that keeps an untracked link from being read or staged. */
function checkLinkRecipes(context: Context): void {
  forEachShell(context, "link", checkUntrackedLink);
}

/** The Repair recipe as one posix call (`references/repair.md`, linear range). */
function posixRewordScript(repo: string, tmpbase: string, base: string, first: string, second: string): string {
  return [
    `base=${sh(slashed(tmpbase))}`,
    'base="${base%/}"',
    'D="$(mktemp -d "$base/cc.XXXXXX")"',
    `trap '[ -n "\${D:-}" ] && [ -d "$D" ] && find "$D" -maxdepth 1 -type f -exec rm -f {} + && rmdir "$D"' EXIT`,
    `cat > "$D/todo" <<'EOF'`,
    `reword ${first}`,
    `reword ${second}`,
    "EOF",
    `cat > "$D/msg-1" <<'EOF'`,
    REWORD_FIRST,
    "EOF",
    `cat > "$D/msg-2" <<'EOF'`,
    UTF8_MESSAGE,
    "EOF",
    `printf '1\\n' > "$D/idx"`,
    `cat > "$D/edit.sh" <<'SCRIPT'`,
    EDIT_SH,
    "SCRIPT",
    'CC_DIR="$D" \\',
    `GIT_SEQUENCE_EDITOR='cp "$CC_DIR/todo"' \\`,
    `GIT_EDITOR='sh "$CC_DIR/edit.sh"' \\`,
    `git -C ${sh(slashed(repo))} -c rebase.abbreviateCommands=false -c commit.cleanup=whitespace -c rebase.updateRefs=false \\`,
    `  rebase -i --no-autosquash ${sh(base)}`,
  ].join("\n");
}

/** Call 2 of the Repair recipe's two-call split for PowerShell: the host has already written the files into `dir`. */
function psRewordScript(repo: string, dir: string, base: string): string {
  return [
    `$D = ${ps(dir)}`,
    "$oldCC = $env:CC_DIR; $oldSeq = $env:GIT_SEQUENCE_EDITOR; $oldEd = $env:GIT_EDITOR",
    "$global:LASTEXITCODE = $null",
    "$rc = 1",
    "try {",
    "  $env:CC_DIR = $D -replace '\\\\','/'",
    "  $env:GIT_SEQUENCE_EDITOR = 'cp \"$CC_DIR/todo\"'",
    "  $env:GIT_EDITOR = 'sh \"$CC_DIR/edit.sh\"'",
    `  & { $ErrorActionPreference = 'Continue'; git -C ${ps(repo)} -c rebase.abbreviateCommands=false -c commit.cleanup=whitespace -c rebase.updateRefs=false rebase -i --no-autosquash ${ps(base)} }`,
    "  $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }",
    "} finally {",
    "  if ($null -eq $oldCC) { Remove-Item Env:CC_DIR -ErrorAction SilentlyContinue } else { $env:CC_DIR = $oldCC }",
    "  if ($null -eq $oldSeq) { Remove-Item Env:GIT_SEQUENCE_EDITOR -ErrorAction SilentlyContinue } else { $env:GIT_SEQUENCE_EDITOR = $oldSeq }",
    "  if ($null -eq $oldEd) { Remove-Item Env:GIT_EDITOR -ErrorAction SilentlyContinue } else { $env:GIT_EDITOR = $oldEd }",
    "  Get-ChildItem -LiteralPath $D -File -ErrorAction SilentlyContinue | Remove-Item -ErrorAction SilentlyContinue",
    "  Remove-Item -LiteralPath $D -ErrorAction SilentlyContinue",
    "}",
    "if ($rc -ne 0) { exit $rc }",
  ].join("\n");
}

/** Recipe: reword the two newest commits with a non-interactive `git rebase -i`. */
function rewordTwoCommits(context: Context, shell: Shell, id: string): void {
  const title = "reword two commits with a scripted rebase (references/repair.md)";
  const repo = createRepo(context, `repair-${shell.id}`);
  writeFileSync(join(repo, "lexer.txt"), lexerText([2]));
  commitAll(context, repo, "fix: wip one");
  writeFileSync(join(repo, "lexer.txt"), lexerText([2, 15]));
  commitAll(context, repo, "fix: wip two");
  const [base, first, second] = gitOk(context, repo, ["--no-pager", "rev-list", "--reverse", "HEAD"]).trim().split(/\r?\n/);
  const tmpbase = makeTmpbase(context, `tmp-repair-${shell.id}`);
  let script = posixRewordScript(repo, tmpbase, base, first, second);
  if (shell.family === "powershell") {
    const dir = allocate(context, shell, id, tmpbase, "dir");
    if (!dir) return;
    writeFileSync(join(dir, "todo"), `reword ${first}\nreword ${second}\n`);
    writeFileSync(join(dir, "msg-1"), `${REWORD_FIRST}\n`);
    writeFileSync(join(dir, "msg-2"), `${UTF8_MESSAGE}\n`);
    writeFileSync(join(dir, "idx"), "1\n");
    writeFileSync(join(dir, "edit.sh"), `${EDIT_SH}\n`);
    script = psRewordScript(repo, dir, base);
  }
  const run = context.tools.shell(shell, script);
  const subjects = gitOk(context, repo, ["--no-pager", "log", "-2", "--format=%s"]).trim().split(/\r?\n/);
  const left = readdirSync(tmpbase);
  const ok = run.code === 0 && subjects[1] === REWORD_FIRST && headMessage(context, repo) === UTF8_MESSAGE;
  if (!ok) context.tools.run(requireGit(context), ["-C", repo, "rebase", "--abort"], { quiet: true });
  context.report.result(id, ok ? "PASS" : "FAIL", title, ok ? "both messages rewritten" : `exit ${run.code}; newest subjects ${JSON.stringify(subjects)}`);
  if (left.length > 0) context.report.result(`${id}.cleanup`, "WARN", "the recipe left its temp directory behind", left.join(", "));
}

/** Check group `repair`: history rewriting without an interactive editor. */
function checkRepairRecipes(context: Context): void {
  forEachShell(context, "repair", rewordTwoCommits);
}

/** The teardown pre-scan for one directory, in the form the runbook gives for `shell`. */
function scanScript(shell: Shell, dir: string): string {
  if (shell.family === "powershell") {
    return [
      `$wt = ${ps(dir)}`,
      "if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'CLM' }",
      "$w = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($wt)",
      SCAN_CORE,
    ].join("\n");
  }
  return [
    `wt=${sh(slashed(dir))}`,
    `b64="$(iconv -f UTF-8 -t UTF-16LE <<'PS' | base64 | tr -d '\\r\\n'`,
    "try {",
    "  $w = $env:WT",
    SCAN_CORE,
    "} catch { Write-Error $_ -ErrorAction Continue; exit 1 }",
    "PS",
    ')"',
    'WT="$(cygpath -wa -- "$wt")" powershell.exe -NoProfile -EncodedCommand "$b64"',
  ].join("\n");
}

/** Language mode of Windows PowerShell 5.1 (`ps5`), or null when absent. */
function ps5LanguageMode(tools: Tools): string | null {
  for (const shell of tools.shells) if (shell.id === "ps5") return shell.languageMode;
  return null;
}

/** Recipe: the pre-scan passes a plain tree and stops at a directory junction, as a pnpm `node_modules` has. */
function scanWorktree(context: Context, shell: Shell, id: string): void {
  const title = "worktree teardown pre-scan (worktree-runbook.md Section 2)";
  if (shell.family === "powershell" && shell.languageMode !== "FullLanguage") {
    context.report.result(id, "WARN", title, `language mode is ${shell.languageMode}: the scan cannot run, so swarm hands the worktree to you for removal`);
    return;
  }
  const ps5Mode = shell.family === "posix" ? ps5LanguageMode(context.tools) : null;
  if (ps5Mode !== null && ps5Mode !== "FullLanguage") {
    context.report.result(id, "WARN", title, `powershell.exe language mode is ${ps5Mode}: the scan cannot run from Git Bash either, so swarm hands the worktree to you for removal`);
    return;
  }
  const root = makeTmpbase(context, `scan-${shell.id}`);
  const clean = join(root, "clean");
  const linked = join(root, "linked");
  mkdirSync(join(clean, "src"), { recursive: true });
  writeFileSync(join(clean, "src", "a.txt"), "a\n");
  mkdirSync(join(linked, "node_modules"), { recursive: true });
  mkdirSync(join(root, "store", "pkg"), { recursive: true });
  symlinkSync(join(root, "store", "pkg"), join(linked, "node_modules", "pkg"), "junction");
  const forClean = context.tools.shell(shell, scanScript(shell, clean));
  const forLinked = context.tools.shell(shell, scanScript(shell, linked));
  const cleanOk = forClean.code === 0 && forClean.stdout.includes("OK (");
  const linkedOk = forLinked.code !== 0 && !forLinked.stdout.includes("OK (");
  if (cleanOk && linkedOk) {
    context.report.result(id, "PASS", title, "plain tree: OK; tree with a junction: stopped, as designed (swarm then leaves that worktree to you)");
    return;
  }
  const hint = shell.family === "posix" && !cleanOk ? " If stderr names a policy or a block, security software stops `powershell.exe -EncodedCommand`." : "";
  context.report.result(id, "FAIL", title, `plain tree exit ${forClean.code} (want 0 and "OK ("); junction tree exit ${forLinked.code} (want non-zero).${hint}`);
}

/** Check group `scan`: swarm's check before `git worktree remove --force`. Windows only. */
function checkTeardownScan(context: Context): void {
  if (!context.tools.windows) {
    context.report.result("scan", "SKIP", "worktree teardown pre-scan", "macOS and Linux need no scan (worktree-runbook.md Section 2)");
    return;
  }
  forEachShell(context, "scan", scanWorktree);
}

/** What a tool call acts on: its command, or its path, or its input as JSON. */
function targetOf(input: unknown): string {
  const fields = asRecord(input);
  for (const key of ["command", "file_path", "path", "pattern", "skill", "description"]) {
    if (typeof fields[key] === "string") return fields[key] as string;
  }
  return JSON.stringify(input ?? {}).slice(0, 300);
}

/** Text of a tool result's `content`, which is a string or a list of text blocks. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  const parts: string[] = [];
  for (const block of asArray(content)) {
    const text = asRecord(block).text;
    if (typeof text === "string") parts.push(text);
  }
  return parts.join("\n");
}

/** Adds what one stream-json message holds to `run`. */
function readStreamMessage(run: HeadlessRun, message: Record<string, unknown>): void {
  if (message.type === "system" && message.subtype === "init") run.init = message;
  for (const block of asArray(asRecord(message.message).content)) {
    const fields = asRecord(block);
    if (message.type === "assistant" && fields.type === "tool_use") run.calls.push({ tool: String(fields.name), target: targetOf(fields.input) });
    if (message.type === "user" && fields.type === "tool_result" && fields.is_error === true) run.toolErrors.push(resultText(fields.content).slice(0, 400));
  }
  if (message.type !== "result") return;
  run.answer = typeof message.result === "string" ? message.result : "";
  run.failed = message.is_error === true;
  run.costUsd = typeof message.total_cost_usd === "number" ? message.total_cost_usd : null;
  for (const denial of asArray(message.permission_denials)) {
    const fields = asRecord(denial);
    run.denials.push({ tool: String(fields.tool_name), target: targetOf(fields.tool_input) });
  }
}

/** Reads the stream-json output of `claude -p`. A line that is not JSON is skipped. */
function parseHeadless(stdout: string): HeadlessRun {
  const run: HeadlessRun = { init: {}, calls: [], denials: [], toolErrors: [], answer: "", failed: false, costUsd: null };
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith("{")) continue;
    try {
      readStreamMessage(run, asRecord(JSON.parse(line)));
    } catch {
      // A cut or non-JSON line carries nothing the checks use.
    }
  }
  return run;
}

/** Prints what a headless run did: session facts, every tool call, every denial, every tool error. */
function logHeadless(context: Context, run: HeadlessRun): void {
  const { report } = context;
  report.line(`    session: model ${String(run.init.model)} · Claude Code ${String(run.init.claude_code_version)} · permission mode ${String(run.init.permissionMode)} · cost ${run.costUsd === null ? "unknown" : `$${run.costUsd.toFixed(4)}`}`, "info");
  const calls: string[] = [];
  for (const call of run.calls) calls.push(`${call.tool}: ${call.target}`);
  report.block(`tool calls (${calls.length})`, calls.join("\n"), 60, "debug");
  const denials: string[] = [];
  for (const call of run.denials) denials.push(`${call.tool}: ${call.target}`);
  report.block(`permission denials (${denials.length})`, denials.join("\n"), 60, "warn");
  report.block("tool results flagged as errors", run.toolErrors.join("\n---\n"), BLOCK_LINES, "error");
  report.block("final answer", run.answer, 30, "debug");
}

/**
 * Starts one headless session in `cwd` with `prompt` on standard input and returns what it did.
 * The permission mode is forced to `default`, so that a mode set in the user's settings cannot hide a missing rule.
 * Returns null, with a SKIP recorded, when the CLI is not logged in.
 */
function runHeadless(context: Context, id: string, prompt: string, cwd: string, budgetUsd: string, timeoutMs: number): HeadlessRun | null {
  const { tools, report, options } = context;
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--permission-mode", "default", "--no-session-persistence", "--max-budget-usd", budgetUsd];
  if (options.settings) args.push("--settings", options.settings);
  report.block("prompt", prompt, 20, "debug");
  // Logged by hand below: the output is stream-json, which is read into `run` and printed as a digest.
  const result = tools.run(tools.claude ?? "claude", args, { cwd, input: prompt, timeoutMs, quiet: true });
  report.debug(`    $ claude ${args.join(" ")} < prompt   (cwd ${cwd})`);
  report.debug(`    exit ${result.code ?? "none"}${result.error ? ` · spawn error: ${result.error}` : ""}`);
  report.block("stderr", result.stderr, BLOCK_LINES, result.code === 0 ? "debug" : "error");
  const run = parseHeadless(result.stdout);
  logHeadless(context, run);
  if (/not logged in|\/login/i.test(run.answer)) {
    report.result(id, "SKIP", "headless session", "the claude CLI is not logged in: start `claude` once, run /login, then run this script again");
    return null;
  }
  return run;
}

/** Records whether the command the allow rule covers ran without a prompt. */
function judgeAllowed(context: Context, id: string, run: HeadlessRun, command: string, marker: string, ledger: string): void {
  const title = "the ledger `record` command runs without a prompt";
  let attempted = false;
  let exact = false;
  for (const call of run.calls) {
    if (call.target.includes(marker)) attempted = true;
    if (call.target === command) exact = true;
  }
  let denied = false;
  for (const call of run.denials) if (call.target.includes(marker)) denied = true;
  const written = existsSync(ledger) && readFileSync(ledger, "utf8").trim() !== "";
  if (!attempted) context.report.result(id, "WARN", title, "the model did not run the command, so nothing was learned; run the script again");
  else if (denied && exact) context.report.result(id, "FAIL", title, "the exact command text was denied: the allow rule does not match it in this Claude Code version");
  else if (denied) context.report.result(id, "WARN", title, "denied, but the model changed the command text (see the tool calls); run the script again");
  else if (written) context.report.result(id, "PASS", title, "not denied, and the ledger line was written");
  else context.report.result(id, "WARN", title, "not denied, but no ledger line was written: see the tool results");
}

/** Records whether a command outside the rules was denied, which shows that the probe can tell the difference. */
function judgeControl(context: Context, id: string, run: HeadlessRun, marker: string): void {
  const title = "a ledger command outside the allow rules is denied";
  let attempted = false;
  for (const call of run.calls) if (call.target.includes(marker)) attempted = true;
  let denied = false;
  for (const call of run.denials) if (call.target.includes(marker)) denied = true;
  if (denied) context.report.result(id, "PASS", title, "so the result above comes from the allow rule");
  else if (attempted) context.report.result(id, "WARN", title, "it ran: a broader rule or mode allows it, so the result above does not prove the ledger rule");
  else context.report.result(id, "WARN", title, "the model did not run it");
}

/**
 * Asks a headless session to run the allowed ledger command and one that no rule allows, with `tool`.
 * Returns the run, or null when the session could not start.
 */
function probeTool(context: Context, tool: "Bash" | "PowerShell", id: string): HeadlessRun | null {
  const dir = makeTmpbase(context, `probe-${tool.toLowerCase()}`);
  const allowMarker = `probe-${tool.toLowerCase()}-allow.jsonl`;
  const controlMarker = `probe-${tool.toLowerCase()}-control.jsonl`;
  const ledger = join(dir, allowMarker);
  const command = ledgerCommand(tool === "PowerShell", context.tools.bun);
  const allow = `${command} record --skill deployment-check --session probe-${tool.toLowerCase()} --event "probe" --ledger "${slashed(ledger)}"`;
  const control = `${command} verify --ledger "${slashed(join(dir, controlMarker))}"`;
  const prompt = [
    `Run these two shell commands with the ${tool} tool. Use one tool call per command, in this order.`,
    "Copy each command exactly, character for character: do not expand variables, do not add or remove anything, do not retry.",
    "Run the second command even if the first one is denied or fails. Then reply with the single word DONE.",
    `1. ${allow}`,
    `2. ${control}`,
  ].join("\n");
  const run = runHeadless(context, id, prompt, dir, PROBE_BUDGET_USD, PROBE_TIMEOUT_MS);
  if (!run) return null;
  judgeAllowed(context, `${id}.allow`, run, allow, allowMarker, ledger);
  judgeControl(context, `${id}.control`, run, controlMarker);
  return run;
}

/** Records whether the session lists the deployed skills. */
function judgeSkills(context: Context, run: HeadlessRun): void {
  const listed = new Set([...asStrings(run.init.skills), ...asStrings(run.init.slash_commands)]);
  const missing: string[] = [];
  for (const skill of SKILLS) if (!listed.has(skill)) missing.push(skill);
  if (listed.size === 0) context.report.result("claude.skills", "WARN", "skills are loaded", "the session reported no skill list");
  else if (missing.length > 0) context.report.result("claude.skills", "FAIL", "skills are loaded", `not listed by the session: ${missing.join(", ")}`);
  else context.report.result("claude.skills", "PASS", "skills are loaded", SKILLS.join(", "));
}

/**
 * Runs `/review-full medium` headless on a scratch change. Nobody can answer a prompt there, so each call an
 * interactive session would ask about shows up as a denial: that list is the result.
 */
function runReviewFull(context: Context): void {
  const { report } = context;
  const repo = createRepo(context, "review-full");
  writeFileSync(join(repo, "lexer.txt"), lexerText([2, 15]));
  report.line(`    one /review-full medium run, capped at $${REVIEW_BUDGET_USD}; it appends one line to the real usage ledger`);
  const run = runHeadless(context, "claude.review-full", "/review-full medium", repo, REVIEW_BUDGET_USD, REVIEW_TIMEOUT_MS);
  if (!run) return;
  const title = "/review-full medium without permission prompts";
  if (run.failed) report.result("claude.review-full", "FAIL", title, "the session ended with an error: see the final answer");
  else if (run.denials.length > 0) report.result("claude.review-full", "WARN", title, `${run.denials.length} calls would prompt in an interactive session: see the permission denials`);
  else report.result("claude.review-full", "PASS", title, `${run.calls.length} tool calls, none denied`);
}

/** Check group `claude`: what only a real session can show. */
function checkClaude(context: Context): void {
  const { report, tools, options } = context;
  if (!options.claude) {
    report.result("claude", "SKIP", "headless Claude probes", "--no-claude was given");
    return;
  }
  if (!tools.claude) {
    report.result("claude", "SKIP", "headless Claude probes", "the claude CLI is not on PATH");
    return;
  }
  const run = probeTool(context, "Bash", "claude.bash");
  if (!run) return;
  judgeSkills(context, run);
  if (tools.windows && asStrings(run.init.tools).includes("PowerShell")) probeTool(context, "PowerShell", "claude.powershell");
  else if (tools.windows) report.result("claude.powershell", "SKIP", "the same probe with the PowerShell tool", "this Claude Code session has no PowerShell tool");
  if (options.reviewFull) runReviewFull(context);
  else report.result("claude.review-full", "SKIP", "/review-full medium without permission prompts", "pass --review-full to run it (minutes, starts subagents)");
}

/** The check groups, in the order they run. */
const CHECKS: Check[] = [
  { id: "env", title: "Environment", covers: "facts that explain a failure further down", run: checkEnvironment },
  { id: "files", title: "Deployed files", covers: "agents/README.md, deployment table", run: checkDeployedFiles },
  { id: "settings", title: "Permission rules", covers: "agents/settings.permissions.json merged into ~/.claude/settings.json", run: checkSettings },
  { id: "ledger", title: "Usage-ledger script", covers: "skills/review-full/scripts/usage-ledger.ts and the command the skills run", run: checkLedger },
  { id: "commit", title: "Commit message recipes", covers: "conventional-commits SKILL.md Step 5; references/staging-and-os.md Sections 1 and 4", run: checkCommitRecipes },
  { id: "stage", title: "Partial staging recipes", covers: "conventional-commits references/staging-and-os.md Sections 2 and 3", run: checkStagingRecipes },
  { id: "link", title: "Untracked link check", covers: "conventional-commits SKILL.md Step 1; swarm references/windows-shells.md Section 3", run: checkLinkRecipes },
  { id: "repair", title: "Scripted rebase", covers: "conventional-commits references/repair.md", run: checkRepairRecipes },
  { id: "scan", title: "Worktree teardown pre-scan", covers: "swarm references/worktree-runbook.md Section 2", run: checkTeardownScan },
  { id: "claude", title: "Headless Claude probes", covers: "the allow rules and skill loading, seen from a real session", run: checkClaude },
];

/** Reads the command line. Prints the usage and exits on `--help` or an unknown option. */
function parseOptions(argv: string[]): Options {
  const options: Options = { claude: true, reviewFull: false, settings: null, keep: false, debug: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--no-claude") options.claude = false;
    else if (argument === "--review-full") options.reviewFull = true;
    else if (argument === "--keep") options.keep = true;
    else if (argument === "--debug") options.debug = true;
    else if (argument === "--settings" && argv[index + 1]) options.settings = resolve(argv[(index += 1)]);
    else {
      console.log("Usage: bun agents/check-deployment.ts [--no-claude] [--review-full] [--settings <file>] [--keep] [--debug]");
      console.log("  --no-claude      skip the headless `claude -p` probes (they use the account's quota)");
      console.log("  --review-full    also run `/review-full medium` headless (minutes, starts subagents)");
      console.log("  --settings <f>   pass a settings file to the probes, to try the rules before merging them");
      console.log("  --keep           keep the sandbox directory");
      console.log("  --debug          print verbose environment, script and command logs to the terminal");
      process.exit(argument === "--help" ? 0 : 2);
    }
  }
  return options;
}

/** Runs one check group. A throw is recorded as a FAIL and the next group still runs. */
function runCheck(context: Context, check: Check): void {
  context.report.section(check);
  try {
    check.run(context);
  } catch (error) {
    context.report.result(check.id, "FAIL", "the check group threw", error instanceof Error ? error.stack ?? error.message : String(error));
  }
}

/** Removes the sandbox, or says where it is. */
function cleanUp(context: Context): void {
  const { report, sandbox, options } = context;
  if (options.keep) {
    report.line();
    report.line(`Sandbox kept: ${sandbox}`, "info");
    return;
  }
  try {
    rmSync(sandbox, { recursive: true, force: true });
    report.debug(`Sandbox removed: ${sandbox}`);
  } catch (error) {
    report.line();
    report.line(`Sandbox not removed (${describe(error)}): ${sandbox}`, "warn");
  }
}

/** Runs every check group and sets the exit code: 1 when a check failed. */
function main(): void {
  if (typeof Bun === "undefined") {
    console.error(styleText("red", "Run this script with bun: bun agents/check-deployment.ts"));
    process.exit(2);
  }
  const options = parseOptions(process.argv.slice(2));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const report = new Report(join(tmpdir(), `agents-check-${stamp}.log`), options.debug);
  const sandbox = realpathSync.native(mkdtempSync(join(tmpdir(), "agents-check-")));
  const context: Context = {
    options,
    report,
    tools: new Tools(report, join(sandbox, "scripts")),
    sandbox,
    repoAgents: dirname(fileURLToPath(import.meta.url)),
    configDir: join(homedir(), ".claude"),
  };
  report.line(`agents deployment check · ${new Date().toISOString()} · options ${JSON.stringify(options)}`, "info");
  for (const check of CHECKS) runCheck(context, check);
  cleanUp(context);
  process.exitCode = report.summary();
}

main();
