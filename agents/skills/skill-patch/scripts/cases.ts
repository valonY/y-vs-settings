/**
 * The eval files of one skill (`<skill>/evals/`): their shapes, loading and validation.
 *
 *   evals/trigger_cases.json   should-load / should-not-load user messages
 *   evals/task_cases.json      real inputs with a fixture, expected result, boundary and checks
 *   evals/graders/checks.ts    the skill's own deterministic checks (see grader-kit.ts)
 *   evals/graders/rubric.md    criteria for the blind LLM judge, one `## J<n> <title>` section each
 *   evals/baseline.json        the snapshot of the skill at the main branch that a candidate is gated against
 *
 * `references/evals-format.md` describes every field for people; this file is the contract the
 * scripts enforce. It only reads files.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** `dev` cases guide a patch and may be read while patching; `holdout` cases decide the gate and are not read while patching. */
export type Split = "dev" | "holdout";

/** One trigger case: a user message and whether the skill should load for it. */
export interface TriggerCase {
  id: string;
  split: Split;
  query: string;
  should_trigger: boolean;
  /** Why the case sits on its side of the line, for the people who maintain it. */
  why: string;
}

/**
 * `invocation`: `auto` when the model may load the skill by itself; `manual` when the skill's
 * frontmatter sets `disable-model-invocation`, so only should-not-load cases apply.
 */
export interface TriggerFile {
  skill: string;
  invocation: "auto" | "manual";
  cases: TriggerCase[];
}

/** Deterministic check kinds that `grade.ts` runs itself; `script` asks the skill's `graders/checks.ts`. */
export const CHECK_KINDS = [
  "answer_matches",
  "answer_not_matches",
  "tool_called",
  "tool_not_called",
  "asked_user",
  "file_exists",
  "file_absent",
  "file_matches",
  "file_unchanged",
  "git_log_matches",
  "script",
] as const;
export type CheckKind = (typeof CHECK_KINDS)[number];

/**
 * One deterministic check. Fields by kind:
 * - `answer_matches` / `answer_not_matches`: `pattern` (+ `flags`, default `m`) on the answer.
 * - `tool_called` / `tool_not_called`: `tool` (exact tool name), optional `pattern` on the call's target;
 *   a call the session refused counts, since it was attempted.
 * - `asked_user`: the session asked the user (an AskUserQuestion call, or a line of the answer ending with a question mark).
 * - `file_exists` / `file_absent` / `file_unchanged`: `path`, relative to the workspace.
 * - `file_matches`: `path` and `pattern`.
 * - `git_log_matches`: every commit made after the fixture matches `pattern`, and there are at least `count` (default 1).
 * - `script`: `name` of a check in `graders/checks.ts`, with optional `args`.
 * `holds_on_null`: the check is a guard that also passes when the skill does nothing (a file left alone);
 * it needs `why`, and a case needs at least one check without it.
 */
export interface Check {
  id: string;
  kind: CheckKind;
  pattern?: string;
  flags?: string;
  tool?: string;
  path?: string;
  count?: number;
  name?: string;
  args?: Record<string, unknown>;
  holds_on_null?: boolean;
  why?: string;
}

/** One fixture step, run in order in the workspace: write files, or run git with these arguments. */
export type SetupStep = { write: Record<string, string> } | { git: string[] };

/**
 * One task case. `invoke`: `slash` sends the prompt as `/<skill> <prompt>` when the variant has the skill
 * (and as the bare prompt when it does not); `auto` sends the prompt as it is.
 */
export interface TaskCase {
  id: string;
  split: Split;
  /** Where the case came from: `seed`, `OD-<n>` for an RSI entry, or a short note. */
  source: string;
  prompt: string;
  invoke: "slash" | "auto";
  setup: SetupStep[];
  /** Permission rules the session gets (`--allowedTools`); everything else is refused, since no one can be asked. */
  allowed_tools: string[];
  permission_mode: "default" | "acceptEdits";
  max_turns: number;
  budget_usd: number;
  /** The expected result, in words: what the judge and the spot-check reader compare against. */
  expect: string;
  /** The edge condition this case probes. */
  boundary: string;
  checks: Check[];
  /** Rubric criteria (`J<n>`) the blind judge scores for this case; empty when code checks cover it. */
  judge: string[];
}

export interface TaskFile {
  skill: string;
  cases: TaskCase[];
}

/** Gate thresholds, kept in `baseline.json` so they change in review like any other eval input. */
export interface Thresholds {
  /** Fewest models a gain must hold on; fewer leaves the verdict UNPROVEN (single-model survivorship). */
  min_models: number;
  /** Fewest runs per case and model; fewer leaves stability unknown and the verdict UNPROVEN. */
  min_k: number;
  /** Smallest mean pass-rate gain that counts, on top of twice its standard error. */
  min_gain: number;
  /** Largest allowed rise of the median cost and the median number of turns, as a fraction. */
  cost_tolerance: number;
  turns_tolerance: number;
  /** Largest allowed rise of the share of flaky cases (passing in some runs, failing in others). */
  flaky_tolerance: number;
  /** Length of the character shingles the leak check compares. */
  shingle: number;
}

/** What one model measured on one variant: per-case rates (0..1) and run medians. */
export interface ModelMetrics {
  /** Task cases: share of runs that passed every check. */
  task: Record<string, number>;
  /** Trigger cases: share of runs that loaded or skipped the skill as the case says. */
  trigger: Record<string, number>;
  runs: number;
  cost_usd_median: number | null;
  turns_median: number | null;
  tokens_median: number | null;
  /** Share of cases that passed in some runs and failed in others. */
  flaky_share: number;
}

/**
 * `baseline.json`. `ref` names the main branch the snapshot measures; `skill_files_sha256` is the
 * skill at that commit (empty when `skill_present_at_ref` is false: the baseline is then the
 * session without the skill). `measured` stays false, with no metrics, until `evals.ts snapshot`
 * fills it from real runs; `evals_sha256` are the eval files those runs used.
 */
export interface Baseline {
  skill: string;
  ref: string;
  ref_commit: string | null;
  skill_present_at_ref: boolean;
  skill_files_sha256: Record<string, string>;
  measured: boolean;
  measured_at: string | null;
  k: number;
  evals_sha256: Record<string, string>;
  models: Record<string, ModelMetrics>;
  thresholds: Thresholds;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  min_models: 2,
  min_k: 3,
  min_gain: 0.05,
  cost_tolerance: 0.15,
  turns_tolerance: 0.2,
  flaky_tolerance: 0.15,
  shingle: 30,
};

/** IDs of cases and checks: lowercase, digits and hyphens. */
const ID = /^[a-z0-9][a-z0-9-]*$/;
/** Rubric criterion IDs. */
const CRITERION = /^J[1-9][0-9]*$/;
/** Tools a session under evaluation never gets: the web would let it read this public repository's evals. */
const BANNED_TOOLS = new Set(["WebFetch", "WebSearch"]);
/** A permission rule: a tool name with an optional `(pattern)`. Bare `Bash` or `Bash(*)` would allow any command. */
const RULE = /^[A-Za-z][A-Za-z0-9_]*(\(.+\))?$/;
/** Git arguments in a fixture never reach a network. */
const NETWORK_ARG = /:\/\/|^git@|^[\w.-]+@[\w.-]+:/;
/** Cost and turn caps of one task run. */
const MAX_TURNS = 80;
const MAX_BUDGET_USD = 10;

/** The evals of one skill, loaded from `<skillDir>/evals/`. */
export class EvalSet {
  readonly skillDir: string;
  readonly name: string;
  readonly evalsDir: string;
  readonly trigger: TriggerFile;
  readonly task: TaskFile;
  readonly baseline: Baseline;
  /** Rubric criteria: `J<n>` to its text. */
  readonly rubric: Map<string, string>;

  /** Reads the eval files; throws when one is missing or is not valid JSON. Shape problems come from `problems()`. */
  constructor(skillDir: string) {
    this.skillDir = skillDir;
    this.name = basename(skillDir);
    this.evalsDir = join(skillDir, "evals");
    this.trigger = readJson(join(this.evalsDir, "trigger_cases.json")) as TriggerFile;
    this.task = readJson(join(this.evalsDir, "task_cases.json")) as TaskFile;
    this.baseline = readJson(join(this.evalsDir, "baseline.json")) as Baseline;
    this.rubric = parseRubric(readText(join(this.evalsDir, "graders", "rubric.md")));
    if (!existsSync(this.checksScript)) throw new Error(`missing ${this.checksScript}`);
  }

  /** The skill's deterministic check script. */
  get checksScript(): string {
    return join(this.evalsDir, "graders", "checks.ts");
  }

  /** Thresholds from `baseline.json`, with defaults for any it leaves out. */
  get thresholds(): Thresholds {
    return { ...DEFAULT_THRESHOLDS, ...(this.baseline.thresholds ?? {}) };
  }

  /** SHA-256 of every eval input file (all of `evals/` but `baseline.json`), by path relative to `evals/`. */
  hashes(): Record<string, string> {
    const found: Record<string, string> = {};
    for (const path of listFiles(this.evalsDir)) if (path !== "baseline.json") found[path] = sha256(readFileSync(join(this.evalsDir, path)));
    return found;
  }

  /** One digest of `hashes()`, stored in every run record so runs made with different evals are never compared. */
  digest(): string {
    return digestOf(this.hashes());
  }

  /** Every shape problem of the eval files, one line each; empty when they are valid. */
  problems(): string[] {
    const out: string[] = [];
    const ids = new Set<string>();
    this.#checkTriggerFile(out, ids);
    this.#checkTaskFile(out, ids);
    this.#checkBaseline(out);
    return out;
  }

  #checkTriggerFile(out: string[], ids: Set<string>): void {
    const file = this.trigger;
    if (file.skill !== this.name) out.push(`trigger_cases.json: skill is ${String(file.skill)}, expected ${this.name}`);
    if (file.invocation !== "auto" && file.invocation !== "manual") out.push("trigger_cases.json: invocation must be auto or manual");
    if (!Array.isArray(file.cases)) {
      out.push("trigger_cases.json: cases must be an array");
      return;
    }
    for (const item of file.cases) checkTriggerCase(out, ids, item, file.invocation);
    const positive = file.cases.filter((item) => item.should_trigger === true);
    const negative = file.cases.filter((item) => item.should_trigger === false);
    if (file.invocation === "auto") {
      if (positive.length < 3 || negative.length < 3) out.push("trigger_cases.json: an auto skill needs at least 3 should-load and 3 should-not-load cases");
      if (!positive.some((item) => item.split === "holdout") || !negative.some((item) => item.split === "holdout")) out.push("trigger_cases.json: each side needs at least one holdout case");
    } else if (!negative.some((item) => item.split === "holdout")) out.push("trigger_cases.json: needs at least one holdout case");
  }

  #checkTaskFile(out: string[], ids: Set<string>): void {
    const file = this.task;
    if (file.skill !== this.name) out.push(`task_cases.json: skill is ${String(file.skill)}, expected ${this.name}`);
    if (!Array.isArray(file.cases)) {
      out.push("task_cases.json: cases must be an array");
      return;
    }
    for (const item of file.cases) checkTaskCase(out, ids, item, this.rubric);
    if (!file.cases.some((item) => item.split === "dev") || !file.cases.some((item) => item.split === "holdout")) out.push("task_cases.json: needs at least one dev and one holdout case");
  }

  #checkBaseline(out: string[]): void {
    const base = this.baseline;
    if (base.skill !== this.name) out.push(`baseline.json: skill is ${String(base.skill)}, expected ${this.name}`);
    if (typeof base.ref !== "string" || base.ref === "") out.push("baseline.json: ref must name the main branch, such as origin/main");
    if (typeof base.measured !== "boolean") out.push("baseline.json: measured must be true or false");
    if (base.measured && Object.keys(base.models ?? {}).length === 0) out.push("baseline.json: measured is true but no model has metrics");
  }

  /** The task case with this ID, or undefined. */
  taskCase(id: string): TaskCase | undefined {
    return this.task.cases.find((item) => item.id === id);
  }

  /** The trigger case with this ID, or undefined. */
  triggerCase(id: string): TriggerCase | undefined {
    return this.trigger.cases.find((item) => item.id === id);
  }
}

/** Adds the problems of one trigger case. */
function checkTriggerCase(out: string[], ids: Set<string>, item: TriggerCase, invocation: string): void {
  const where = `trigger ${String(item.id)}`;
  checkId(out, ids, item.id, where);
  if (item.split !== "dev" && item.split !== "holdout") out.push(`${where}: split must be dev or holdout`);
  if (typeof item.query !== "string" || item.query.trim() === "") out.push(`${where}: query is empty`);
  if (typeof item.should_trigger !== "boolean") out.push(`${where}: should_trigger must be true or false`);
  if (invocation === "manual" && item.should_trigger === true) out.push(`${where}: a manual skill never loads by itself, so it has no should-load cases`);
  if (typeof item.why !== "string" || item.why.trim() === "") out.push(`${where}: why is empty`);
}

/** Adds the problems of one task case and its checks. */
function checkTaskCase(out: string[], ids: Set<string>, item: TaskCase, rubric: Map<string, string>): void {
  const where = `task ${String(item.id)}`;
  checkId(out, ids, item.id, where);
  if (item.split !== "dev" && item.split !== "holdout") out.push(`${where}: split must be dev or holdout`);
  for (const field of ["source", "prompt", "expect", "boundary"] as const) {
    if (typeof item[field] !== "string" || item[field].trim() === "") out.push(`${where}: ${field} is empty`);
  }
  if (item.invoke !== "slash" && item.invoke !== "auto") out.push(`${where}: invoke must be slash or auto`);
  if (item.permission_mode !== "default" && item.permission_mode !== "acceptEdits") out.push(`${where}: permission_mode must be default or acceptEdits`);
  if (!Number.isInteger(item.max_turns) || item.max_turns < 1 || item.max_turns > MAX_TURNS) out.push(`${where}: max_turns must be 1..${MAX_TURNS}`);
  if (typeof item.budget_usd !== "number" || item.budget_usd <= 0 || item.budget_usd > MAX_BUDGET_USD) out.push(`${where}: budget_usd must be above 0 and at most ${MAX_BUDGET_USD}`);
  checkSetup(out, where, item.setup);
  checkRules(out, where, item.allowed_tools);
  checkChecks(out, where, item.checks);
  if (!Array.isArray(item.judge)) out.push(`${where}: judge must be an array`);
  else for (const id of item.judge) if (!CRITERION.test(id) || !rubric.has(id)) out.push(`${where}: judge criterion ${id} is not in graders/rubric.md`);
}

/** Adds a problem when `id` is malformed or already used. */
function checkId(out: string[], ids: Set<string>, id: unknown, where: string): void {
  if (typeof id !== "string" || !ID.test(id)) out.push(`${where}: id must match ${ID.source}`);
  else if (ids.has(id)) out.push(`${where}: id is used twice`);
  else ids.add(id);
}

/** Adds the problems of a fixture: paths stay inside the workspace, git never reaches a network. */
function checkSetup(out: string[], where: string, setup: unknown): void {
  if (!Array.isArray(setup)) {
    out.push(`${where}: setup must be an array of steps`);
    return;
  }
  for (const step of setup as SetupStep[]) {
    if ("write" in step && step.write && typeof step.write === "object") {
      for (const [path, text] of Object.entries(step.write)) {
        if (!safeRelative(path)) out.push(`${where}: setup path ${path} must be relative and stay inside the workspace`);
        if (typeof text !== "string") out.push(`${where}: setup file ${path} must be text`);
      }
    } else if ("git" in step && Array.isArray(step.git) && step.git.length > 0) {
      for (const arg of step.git) if (typeof arg !== "string" || NETWORK_ARG.test(arg)) out.push(`${where}: setup git argument ${String(arg)} must be local`);
    } else out.push(`${where}: each setup step is {"write": {...}} or {"git": [...]}`);
  }
}

/** Adds the problems of the permission rules a task run gets. */
function checkRules(out: string[], where: string, rules: unknown): void {
  if (!Array.isArray(rules)) {
    out.push(`${where}: allowed_tools must be an array`);
    return;
  }
  for (const rule of rules) {
    const tool = typeof rule === "string" ? rule.replace(/\(.*$/, "") : "";
    if (typeof rule !== "string" || !RULE.test(rule)) out.push(`${where}: allowed_tools entry ${String(rule)} is not a permission rule`);
    else if (BANNED_TOOLS.has(tool)) out.push(`${where}: ${tool} is never allowed in an eval run`);
    else if (rule === "Bash" || rule === "Bash(*)" || rule === "PowerShell" || rule === "PowerShell(*)") out.push(`${where}: ${rule} would allow any command; name the commands`);
    else if (/\.claude[\\/]/.test(rule)) out.push(`${where}: ${rule} would run the user's deployed files, not the variant under test`);
  }
}

/** Adds the problems of a case's checks. */
function checkChecks(out: string[], where: string, checks: unknown): void {
  if (!Array.isArray(checks) || checks.length === 0) {
    out.push(`${where}: needs at least one check`);
    return;
  }
  const ids = new Set<string>();
  for (const check of checks as Check[]) {
    const at = `${where} check ${String(check.id)}`;
    if (typeof check.id !== "string" || !ID.test(check.id) || ids.has(check.id)) out.push(`${at}: id must be unique in the case and match ${ID.source}`);
    ids.add(check.id);
    checkCheckFields(out, at, check);
  }
  if (!(checks as Check[]).some((check) => check.holds_on_null !== true)) out.push(`${where}: every check holds when the skill does nothing; add one that only the expected result passes`);
}

/** Adds the problems of one check's kind-specific fields. */
function checkCheckFields(out: string[], at: string, check: Check): void {
  if (!(CHECK_KINDS as readonly string[]).includes(check.kind)) {
    out.push(`${at}: unknown kind ${String(check.kind)}`);
    return;
  }
  const needsPattern = ["answer_matches", "answer_not_matches", "file_matches", "git_log_matches"].includes(check.kind);
  if (needsPattern && typeof check.pattern !== "string") out.push(`${at}: needs pattern`);
  if (typeof check.pattern === "string" && !compiles(check.pattern, check.flags)) out.push(`${at}: pattern does not compile`);
  if ((check.kind === "tool_called" || check.kind === "tool_not_called") && typeof check.tool !== "string") out.push(`${at}: needs tool`);
  if (check.kind.startsWith("file_") && (typeof check.path !== "string" || !safeRelative(check.path))) out.push(`${at}: needs a relative path inside the workspace`);
  if (check.kind === "script" && (typeof check.name !== "string" || check.name === "")) out.push(`${at}: needs the name of a check in graders/checks.ts`);
  if (check.count !== undefined && (!Number.isInteger(check.count) || check.count < 1)) out.push(`${at}: count must be a positive integer`);
  if (check.holds_on_null === true && (typeof check.why !== "string" || check.why.trim() === "")) out.push(`${at}: a guard check (holds_on_null) needs why`);
}

/** True when `pattern` is a valid regular expression with these flags. */
function compiles(pattern: string, flags: string | undefined): boolean {
  try {
    new RegExp(pattern, flags ?? "m");
    return true;
  } catch {
    return false;
  }
}

/** True for a relative path with forward slashes that never climbs out of its root. */
export function safeRelative(path: string): boolean {
  if (path === "" || path.startsWith("/") || /^[A-Za-z]:/.test(path) || path.includes("\\")) return false;
  return !path.split("/").includes("..");
}

/** Parses `## J<n> <title>` sections of the rubric into ID to text. */
function parseRubric(text: string): Map<string, string> {
  const found = new Map<string, string>();
  let current: string | null = null;
  let lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const head = /^## (J[1-9][0-9]*)\b(.*)$/.exec(line);
    if (head) {
      if (current) found.set(current, lines.join("\n").trim());
      current = head[1];
      lines = [head[2].trim()];
    } else if (/^## /.test(line)) {
      if (current) found.set(current, lines.join("\n").trim());
      current = null;
    } else if (current) lines.push(line);
  }
  if (current) found.set(current, lines.join("\n").trim());
  return found;
}

/** Relative paths (forward slashes) of the files under `root`, sorted; OS clutter left out. */
export function listFiles(root: string, prefix = ""): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    if (entry.name === ".DS_Store" || entry.name === "Thumbs.db") continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...listFiles(root, path));
    else found.push(path);
  }
  return found.sort();
}

/** SHA-256 of bytes, hex. */
export function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** One digest of a path-to-hash map, independent of key order. */
export function digestOf(hashes: Record<string, string>): string {
  const lines: string[] = [];
  for (const path of Object.keys(hashes).sort()) lines.push(`${path} ${hashes[path]}`);
  return sha256(lines.join("\n"));
}

/** Reads a UTF-8 file, BOM removed; throws with the path when it cannot. */
export function readText(path: string): string {
  if (!existsSync(path)) throw new Error(`missing ${path}`);
  return readFileSync(path, "utf8").replace(/^﻿/, "");
}

/** Reads a JSON file; throws with the path when it is missing or not valid JSON. */
export function readJson(path: string): unknown {
  const text = readText(path);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${path}: not valid JSON (${(error as Error).message})`);
  }
}
