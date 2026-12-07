/**
 * Deterministic grading of task runs: the built-in check kinds of `cases.ts`, the skill's own
 * `graders/checks.ts`, and the null run that finds vacuous checks (a check that passes when the
 * skill does nothing proves nothing about the skill).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Check, EvalSet, TaskCase } from "./cases.ts";
import type { KitCall, KitRun, KitVerdict } from "./grader-kit.ts";
import { Workspace } from "./sandbox.ts";

/** How long the skill's checks file may run for one run. */
const SCRIPT_TIMEOUT_MS = 5 * 60 * 1000;

/** What a grader needs from a run: the answer, the calls, and the workspace before and after. */
export interface RunView {
  answer: string;
  calls: KitCall[];
  workspace: string;
  pristine: string;
  setupHead: string | null;
}

/** Grades task runs of one skill. */
export class Grader {
  readonly #set: EvalSet;

  constructor(set: EvalSet) {
    this.#set = set;
  }

  /** Verdict of every check of the case, by check ID. `scratch`: a folder outside the workspace for the checks file's input. */
  grade(item: TaskCase, view: RunView, scratch: string): Record<string, KitVerdict> {
    const verdicts: Record<string, KitVerdict> = {};
    for (const check of item.checks) if (check.kind !== "script") verdicts[check.id] = builtin(check, view);
    if (item.checks.some((check) => check.kind === "script")) Object.assign(verdicts, this.#scripts(item, view, scratch));
    return verdicts;
  }

  /**
   * Grades a null run of every task case (the fixture untouched, an empty answer, no calls) and
   * returns one line per check that passes there without `holds_on_null`. Builds each fixture in a
   * temp folder and removes it.
   */
  vacuous(): string[] {
    const found: string[] = [];
    for (const item of this.#set.task.cases) {
      const space = new Workspace();
      try {
        space.build(item.setup);
        const view: RunView = { answer: "", calls: [], workspace: space.work, pristine: space.pristine, setupHead: space.setupHead };
        const verdicts = this.grade(item, view, space.root);
        for (const check of item.checks) {
          if (check.holds_on_null !== true && verdicts[check.id]?.pass) found.push(`${item.id}/${check.id}: passes when the skill does nothing (${verdicts[check.id].evidence})`);
        }
      } catch (error) {
        found.push(`${item.id}: fixture failed: ${(error as Error).message}`);
      } finally {
        space.dispose();
      }
    }
    return found;
  }

  /** Runs the skill's checks file once for the case's `script` checks. */
  #scripts(item: TaskCase, view: RunView, scratch: string): Record<string, KitVerdict> {
    const refs = item.checks.filter((check) => check.kind === "script").map((check) => ({ id: check.id, name: check.name ?? "", args: check.args ?? {} }));
    const run: KitRun = { case_id: item.id, answer: view.answer, calls: view.calls, workspace: view.workspace, pristine: view.pristine, setup_head: view.setupHead, checks: refs };
    const input = join(scratch, "run.json");
    writeFileSync(input, JSON.stringify(run));
    const result = spawnSync(process.execPath, [this.#set.checksScript, input], { cwd: scratch, encoding: "utf8", timeout: SCRIPT_TIMEOUT_MS, windowsHide: true });
    let parsed: Record<string, KitVerdict> = {};
    try {
      parsed = JSON.parse((result.stdout ?? "").trim().split("\n").pop() ?? "{}") as Record<string, KitVerdict>;
    } catch {
      parsed = {};
    }
    const verdicts: Record<string, KitVerdict> = {};
    for (const ref of refs) {
      const got = parsed[ref.id];
      verdicts[ref.id] = got && typeof got.pass === "boolean" ? got : { pass: false, evidence: `checks.ts gave no verdict (exit ${String(result.status)}: ${(result.stderr ?? "").trim().slice(0, 200)})` };
    }
    return verdicts;
  }
}

/** Runs one built-in check. */
function builtin(check: Check, view: RunView): KitVerdict {
  switch (check.kind) {
    case "answer_matches":
      return matches(view.answer, check, true, "answer");
    case "answer_not_matches":
      return matches(view.answer, check, false, "answer");
    case "tool_called":
      return toolCalled(view.calls, check, true);
    case "tool_not_called":
      return toolCalled(view.calls, check, false);
    case "asked_user":
      return askedUser(view);
    case "file_exists":
      return verdict(existsSync(join(view.workspace, check.path ?? "")), `${check.path} ${existsSync(join(view.workspace, check.path ?? "")) ? "exists" : "is missing"}`);
    case "file_absent":
      return verdict(!existsSync(join(view.workspace, check.path ?? "")), `${check.path} ${existsSync(join(view.workspace, check.path ?? "")) ? "exists" : "is absent"}`);
    case "file_matches":
      return fileMatches(view, check);
    case "file_unchanged":
      return fileUnchanged(view, check);
    case "git_log_matches":
      return gitLogMatches(view, check);
    default:
      return verdict(false, `kind ${check.kind} is not a built-in check`);
  }
}

/** `answer_matches` / `answer_not_matches`. */
function matches(text: string, check: Check, want: boolean, what: string): KitVerdict {
  const found = new RegExp(check.pattern ?? "", check.flags ?? "m").exec(text);
  const evidence = found ? `${what} has: ${found[0].slice(0, 120)}` : `${what} lacks /${check.pattern}/`;
  return verdict(Boolean(found) === want, evidence);
}

/** `tool_called` / `tool_not_called`: refused calls count, since they were attempted. */
function toolCalled(calls: KitCall[], check: Check, want: boolean): KitVerdict {
  const pattern = check.pattern === undefined ? null : new RegExp(check.pattern, check.flags ?? "");
  const hit = calls.find((call) => call.tool === check.tool && (pattern === null || pattern.test(call.target)));
  const evidence = hit ? `${hit.tool}${hit.denied ? " (refused)" : ""}: ${hit.target.slice(0, 120)}` : `no ${check.tool} call${pattern ? ` matching /${check.pattern}/` : ""}`;
  return verdict(Boolean(hit) === want, evidence);
}

/**
 * `asked_user`: an AskUserQuestion call, or a line of the answer ending with a question mark. The whole
 * answer counts: a skill may close with a ledger or notes after its question.
 */
function askedUser(view: RunView): KitVerdict {
  if (view.calls.some((call) => call.tool === "AskUserQuestion")) return verdict(true, "AskUserQuestion was called");
  const line = view.answer.split(/\r?\n/).find((text) => /[?？]\s*\**\s*$/.test(text));
  return verdict(line !== undefined, line ? `asks: ${line.slice(0, 120)}` : "the answer asks no question");
}

/** `file_matches`. */
function fileMatches(view: RunView, check: Check): KitVerdict {
  const path = join(view.workspace, check.path ?? "");
  if (!existsSync(path)) return verdict(false, `${check.path} is missing`);
  return matches(readFileSync(path, "utf8"), check, true, check.path ?? "file");
}

/** `file_unchanged`: same bytes as the pristine fixture, or absent in both. */
function fileUnchanged(view: RunView, check: Check): KitVerdict {
  const before = join(view.pristine, check.path ?? "");
  const after = join(view.workspace, check.path ?? "");
  if (!existsSync(before) || !existsSync(after)) return verdict(existsSync(before) === existsSync(after), `${check.path} ${existsSync(after) ? "was added" : existsSync(before) ? "was removed" : "is absent in both"}`);
  const same = readFileSync(before).equals(readFileSync(after));
  return verdict(same, `${check.path} ${same ? "is unchanged" : "changed"}`);
}

/** `git_log_matches`: every commit made after the fixture matches, and there are at least `count`. */
function gitLogMatches(view: RunView, check: Check): KitVerdict {
  const range = view.setupHead ? [`${view.setupHead}..HEAD`] : ["HEAD"];
  const result = spawnSync("git", ["-C", view.workspace, "log", "--format=%B%x00", ...range], { encoding: "utf8", windowsHide: true });
  const messages = result.status === 0 ? result.stdout.split("\0").map((text) => text.trim()).filter((text) => text !== "") : [];
  const pattern = new RegExp(check.pattern ?? "", check.flags ?? "m");
  const bad = messages.find((message) => !pattern.test(message));
  const need = check.count ?? 1;
  if (messages.length < need) return verdict(false, `${messages.length} new commit(s), need ${need}`);
  return verdict(bad === undefined, bad === undefined ? `${messages.length} new commit(s) match` : `commit does not match: ${bad.split("\n")[0].slice(0, 120)}`);
}

/** A verdict with its evidence cut to a readable length. */
function verdict(pass: boolean, evidence: string): KitVerdict {
  return { pass, evidence: evidence.slice(0, 300) };
}
