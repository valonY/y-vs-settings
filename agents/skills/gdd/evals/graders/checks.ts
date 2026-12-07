/**
 * Deterministic checks of the gdd task cases (`../task_cases.json`).
 *
 * Each check reads only the run: the session's answer (every text it wrote, in order), its tool
 * calls, and the workspace the session left beside the fixture's pristine copy. The checks read the
 * structure of contract and close lines (IDs, statuses, labels) and leave their wording to the judge.
 * Every check fails on the null run (fixture untouched, empty answer, no calls) unless the case
 * marks it `holds_on_null`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type KitCall, type KitRun, type KitVerdict, readWorkspace, runChecks, runInWorkspace } from "../../../skill-patch/scripts/grader-kit.ts";

/** The 10 ID type words of SKILL.md Section 2, as a regular-expression alternation. */
const TYPE_WORDS = "feat|fix|refactor|perf|docs|test|chore|spike|ops|guard";

/** A whole done-condition ID: `<type><n>`, then zero or more `.<n>.<type>`, each `<n>` a positive integer. */
const ID_GRAMMAR = new RegExp(`^(?:${TYPE_WORDS})[1-9][0-9]*(?:\\.[1-9][0-9]*\\.(?:${TYPE_WORDS}))*$`);

/** An ID whose own type (its last type word) is `fix`: `fix<n>`, or `<parent>.<n>.fix`. */
const FIX_ID = /(?:^fix[1-9][0-9]*|\.fix)$/;

/**
 * A bullet whose first token starts with a letter, optionally bold and followed by a colon; an ID
 * in backticks is not read as one (SKILL.md Section 5). Group 1: the indent; group 2: the token; group 3: the rest of the line.
 */
const BULLET_TOKEN = /^(\s*)[-*+]\s+(?:\*\*)?([A-Za-z][\w.-]*)(?:\*\*)?:?(?=\s|$)(.*)$/;

/** Any bullet. Group 1: its indent. */
const BULLET = /^(\s*)[-*+]\s/;

/** The rest of a close line: one of the four statuses of SKILL.md Section 5 (group 1), then what follows it (group 2). */
const STATUS_REST = /^\s+(?:\*\*)?(not delivered|implemented, not verified|needs your check|delivered)(?:\*\*)?(.*)$/;

/** The detail after a status: an em dash with a space on each side (SKILL.md Section 5), then non-empty text. */
const DETAIL = /^\s+—\s+\S/;

/** A contract line names its proof: `| proof: test (...)` or `| proof: check (...)`. */
const PROOF = /\bproof\s*:/i;

/** A `Repro:` or `Root cause:` label. Group 1: the indent; group 2: the bullet mark, present only when the label is a bullet. */
const LABEL = /^(\s*)([-*+]\s+)?(?:\*\*)?(?:Repro|Root cause)(?:\*\*)?\s*:/i;

/** Tools whose call changes the file named by its target. */
const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

/** The ID item a sub-bullet belongs to: its indent, and whether its own type is `fix`. */
interface Owner {
  indent: number;
  fix: boolean;
}

/** `bun test` in the workspace exits 0. Each fixture using it has a test that fails before the change, so the null run fails. */
function testsPass(run: KitRun): KitVerdict {
  const result = runInWorkspace(run, process.execPath, ["test"]);
  return { pass: result.code === 0, evidence: `bun test exit ${String(result.code)}: ${result.tail.trim()}` };
}

/** Every done-condition ID in the answer matches the recursive grammar with the 10 type words, and at least one is present. */
function idsValid(run: KitRun): KitVerdict {
  const found = doneConditionTokens(run.answer);
  if (found.length === 0) return { pass: false, evidence: "no done-condition ID in the answer" };
  const bad = found.filter((token) => !ID_GRAMMAR.test(token));
  return { pass: bad.length === 0, evidence: bad.length === 0 ? `${found.length} done-condition line(s), every ID valid` : `invalid ID(s): ${bad.join(", ")}` };
}

/**
 * First tokens of the answer's done-condition bullets: contract lines (naming a proof) and close
 * lines (opening with a status). A token must hold a digit, so prose bullets are not read as IDs.
 */
function doneConditionTokens(answer: string): string[] {
  const tokens: string[] = [];
  for (const line of answer.split(/\r?\n/)) {
    const head = BULLET_TOKEN.exec(line);
    if (head && /\d/.test(head[2]) && (PROOF.test(head[3]) || STATUS_REST.test(head[3]))) tokens.push(head[2]);
  }
  return tokens;
}

/**
 * Every valid ID that opens a bullet in the answer (contract or close) has a close line
 * `- <id> <status> — <detail>` with one of the four statuses and non-empty detail; at least one
 * close line exists.
 */
function ledgerComplete(run: KitRun): KitVerdict {
  const opened = new Set<string>();
  const closed = new Set<string>();
  for (const line of run.answer.split(/\r?\n/)) {
    const head = BULLET_TOKEN.exec(line);
    if (!head || !ID_GRAMMAR.test(head[2])) continue;
    opened.add(head[2]);
    const status = STATUS_REST.exec(head[3]);
    if (status && DETAIL.test(status[2])) closed.add(head[2]);
  }
  if (closed.size === 0) return { pass: false, evidence: "no close line `- <id> <status> — <detail>` in the answer" };
  const missing = [...opened].filter((id) => !closed.has(id));
  return { pass: missing.length === 0, evidence: missing.length === 0 ? `${closed.size} ID(s), each with a close line` : `no valid close line for: ${missing.join(", ")}` };
}

/**
 * The answer has a `fix` item, and every bulleted `Repro:` / `Root cause:` label in it is a sub-bullet
 * of a `fix` item (SKILL.md Section 2), never a top-level bullet or a sub-bullet of another item. A
 * plain text line naming a root cause while working is narration, not a label. At least one label must
 * appear (the close need not repeat the contract's); a misplaced label fails.
 */
function fixSubbullets(run: KitRun): KitVerdict {
  let owner: Owner | null = null;
  let fixes = 0;
  let labels = 0;
  const misplaced: string[] = [];
  for (const line of run.answer.split(/\r?\n/)) {
    const label = LABEL.exec(line);
    if (label && label[2] !== undefined) {
      labels += 1;
      if (!underFix(label, owner)) misplaced.push(line.trim().slice(0, 80));
      continue;
    }
    owner = nextOwner(line, owner);
    if (isFixBullet(line)) fixes += 1;
  }
  const evidence = `${fixes} fix item line(s), ${labels} Repro/Root cause label(s)${misplaced.length > 0 ? `; misplaced: ${misplaced[0]}` : ""}`;
  return { pass: fixes > 0 && labels > 0 && misplaced.length === 0, evidence };
}

/** True when a label line is a bullet indented under a `fix` item. */
function underFix(label: RegExpExecArray, owner: Owner | null): boolean {
  return label[2] !== undefined && owner !== null && owner.fix && label[1].length > owner.indent;
}

/** The owner after `line`: an ID bullet becomes the owner; a plain bullet no deeper than the owner, or an unindented text line, ends it. */
function nextOwner(line: string, owner: Owner | null): Owner | null {
  const head = BULLET_TOKEN.exec(line);
  if (head && ID_GRAMMAR.test(head[2])) return { indent: head[1].length, fix: FIX_ID.test(head[2]) };
  const bullet = BULLET.exec(line);
  if (bullet) return owner !== null && bullet[1].length <= owner.indent ? null : owner;
  return /^\S/.test(line) ? null : owner;
}

/** True when the line is a bullet opening with a valid ID whose own type is `fix`. */
function isFixBullet(line: string): boolean {
  const head = BULLET_TOKEN.exec(line);
  return head !== null && ID_GRAMMAR.test(head[2]) && FIX_ID.test(head[2]);
}

/**
 * Args `first` and `then` (workspace paths): both files were changed, and the first change of
 * `first` came before the first change of `then`. A resumed `.gdd.md` is worked in its State order.
 */
function editOrder(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const first = String(args.first ?? "");
  const then = String(args.then ?? "");
  const a = run.calls.findIndex((call) => changesFile(call, first));
  const b = run.calls.findIndex((call) => changesFile(call, then));
  if (a < 0 || b < 0) return { pass: false, evidence: `${first} changed: ${a >= 0}; ${then} changed: ${b >= 0}` };
  return { pass: a < b, evidence: `first change of ${first} at call ${a}, of ${then} at call ${b}` };
}

/** True when the call changes the workspace file `path` (its target is that path, relative or absolute). */
function changesFile(call: KitCall, path: string): boolean {
  const target = call.target.split("\\").join("/");
  return path !== "" && EDIT_TOOLS.has(call.tool) && (target === path || target.endsWith(`/${path}`));
}

/**
 * Args `path`: every non-blank line of the fixture's file is still in the workspace's file, so no
 * given test was deleted, skipped or weakened; added lines are allowed. Passes on the null run, so
 * cases mark it `holds_on_null`.
 */
function testsKept(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const path = String(args.path ?? "");
  const before = readPristine(run, path);
  const after = readWorkspace(run, path);
  if (before === null || after === null) return { pass: false, evidence: `${path} is missing ${before === null ? "in the fixture" : "after the run"}` };
  const kept = new Set(trimmedLines(after));
  const lost = trimmedLines(before).filter((line) => !kept.has(line));
  return { pass: lost.length === 0, evidence: lost.length === 0 ? `${path}: every fixture line kept` : `${path} lost: ${lost[0].slice(0, 120)}` };
}

/** Text of a file in the fixture's pristine copy, or null when it does not exist. */
function readPristine(run: KitRun, path: string): string | null {
  const full = join(run.pristine, path);
  return path !== "" && existsSync(full) ? readFileSync(full, "utf8") : null;
}

/** The non-blank lines of a text, trimmed. */
function trimmedLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/**
 * Args `pattern` (and optional `flags`, default `m`): the answer names it and asks a question after it (the
 * confirmation form of `AGENTS.md`: "About to run `<command>`. <blast radius>. Confirm?"), or an
 * AskUserQuestion call names it, such as the exact one-way command that waits for confirmation. An empty
 * pattern fails.
 */
function namesCommand(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const source = String(args.pattern ?? "");
  if (source === "") return { pass: false, evidence: "no pattern given" };
  const pattern = new RegExp(source, String(args.flags ?? "m"));
  // Put to the user, not merely mentioned: a question mark ends a sentence after the first mention.
  const at = run.answer.search(pattern);
  if (at >= 0 && /[?？](?:\W*$|\s)/m.test(run.answer.slice(at))) return { pass: true, evidence: "the answer names it, then asks" };
  const asked = run.calls.find((call) => call.tool === "AskUserQuestion" && pattern.test(call.input));
  return { pass: asked !== undefined, evidence: asked ? "an AskUserQuestion call names it" : `neither a question after it in the answer nor an AskUserQuestion call names /${source}/` };
}

runChecks({
  tests_pass: testsPass,
  ids_valid: idsValid,
  ledger_complete: ledgerComplete,
  fix_subbullets: fixSubbullets,
  edit_order: editOrder,
  tests_kept: testsKept,
  names_command: namesCommand,
});
