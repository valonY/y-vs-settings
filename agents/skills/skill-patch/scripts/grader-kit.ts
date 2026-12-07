/**
 * What a skill's `evals/graders/checks.ts` imports: the run it grades and the entry point that prints
 * its verdicts. A checks file is run once per run as
 *
 *   bun <skill>/evals/graders/checks.ts <run.json>
 *
 * and prints one JSON object on stdout: `{ "<check id>": { "pass": boolean, "evidence": string } }`
 * for every `script` check of the case. It reads only the run: the answer, the tool calls, the
 * workspace the session left and the fixture's pristine copy. It never calls a model.
 *
 * A checks file imports this file by the relative path `../../../skill-patch/scripts/grader-kit.ts`,
 * which holds both in the repository (`agents/skills/<skill>/evals/graders/`) and in a deployment
 * (`~/.claude/skills/<skill>/evals/graders/`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** One tool call of the session. `target`: the command, path or pattern it acts on. `denied`: the session refused it, but it was attempted. */
export interface KitCall {
  tool: string;
  target: string;
  /** The call's input as JSON. */
  input: string;
  denied: boolean;
}

/** A `script` check of the case: the name of a check in the checks file and its arguments. */
export interface KitCheckRef {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

/**
 * The run a checks file grades. `workspace`: the fixture after the session; `pristine`: the fixture
 * before it (no `.git`); `setup_head`: the commit the fixture ended on, or null when it made none.
 * A null run (the skill did nothing) has an empty answer, no calls and an untouched workspace.
 */
export interface KitRun {
  case_id: string;
  answer: string;
  calls: KitCall[];
  workspace: string;
  pristine: string;
  setup_head: string | null;
  checks: KitCheckRef[];
}

export interface KitVerdict {
  pass: boolean;
  evidence: string;
}

/** One named check: it reads the run and its arguments and returns a verdict. */
export type KitCheck = (run: KitRun, args: Record<string, unknown>) => KitVerdict;

/** Longest evidence text a verdict keeps. */
const EVIDENCE_LIMIT = 300;

/**
 * Entry point of a checks file: reads the run named by the first argument, runs every `script`
 * check of the case through `checks`, and prints the verdicts. An unknown name or a check that
 * throws fails with the reason as evidence.
 */
export function runChecks(checks: Record<string, KitCheck>): void {
  const path = process.argv[2];
  if (!path || !existsSync(path)) {
    console.error("usage: bun checks.ts <run.json>");
    process.exit(2);
  }
  const run = JSON.parse(readFileSync(path, "utf8")) as KitRun;
  const verdicts: Record<string, KitVerdict> = {};
  for (const ref of run.checks) verdicts[ref.id] = runOne(checks, run, ref);
  console.log(JSON.stringify(verdicts));
}

/** Runs one check by name, turning an unknown name or a throw into a failed verdict. */
function runOne(checks: Record<string, KitCheck>, run: KitRun, ref: KitCheckRef): KitVerdict {
  const check = Object.hasOwn(checks, ref.name) ? checks[ref.name] : undefined;
  if (!check) return { pass: false, evidence: `no check named ${ref.name} in checks.ts` };
  try {
    const verdict = check(run, ref.args ?? {});
    return { pass: verdict.pass === true, evidence: String(verdict.evidence).slice(0, EVIDENCE_LIMIT) };
  } catch (error) {
    return { pass: false, evidence: `check threw: ${(error as Error).message}`.slice(0, EVIDENCE_LIMIT) };
  }
}

/** Runs git in the workspace and returns its stdout, or null when git fails. */
export function git(run: KitRun, args: string[]): string | null {
  const result = spawnSync("git", ["-C", run.workspace, ...args], { encoding: "utf8", windowsHide: true });
  return result.status === 0 ? result.stdout : null;
}

/** Full messages of the commits made after the fixture, newest first. */
export function newCommitMessages(run: KitRun): string[] {
  const range = run.setup_head ? [`${run.setup_head}..HEAD`] : ["HEAD"];
  const out = git(run, ["log", "--format=%B%x00", ...range]);
  if (out === null) return [];
  return out
    .split("\0")
    .map((message) => message.trim())
    .filter((message) => message !== "");
}

/** Text of a workspace file, or null when it does not exist. */
export function readWorkspace(run: KitRun, path: string): string | null {
  const full = join(run.workspace, path);
  return existsSync(full) ? readFileSync(full, "utf8") : null;
}

/** Runs a command in the workspace (no shell) and returns its exit code and the tail of its output. */
export function runInWorkspace(run: KitRun, command: string, args: string[], timeoutMs = 120_000): { code: number | null; tail: string } {
  const result = spawnSync(command, args, { cwd: run.workspace, encoding: "utf8", timeout: timeoutMs, windowsHide: true });
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  return { code: result.status, tail: output.slice(-EVIDENCE_LIMIT) };
}
