/**
 * Deterministic checks of the conventional-commits evals, run by skill-patch once per task run as
 * `bun checks.ts <run.json>`. Each check reads the run (answer, tool calls, the workspace the
 * session left) and returns a verdict. Every check fails on a null run (empty answer, no calls,
 * fixture untouched): checks on new commits fail when there are none, and checks on the answer fail
 * on an empty one, so a pass is evidence that the skill acted.
 */
import { git, type KitCall, type KitRun, type KitVerdict, newCommitMessages, runChecks } from "../../../skill-patch/scripts/grader-kit.ts";

/** Hard cap on a header's length: the skill targets 50 characters and never goes past 72. */
const MAX_HEADER = 72;

/**
 * A Conventional Commits header: lowercase type, optional `(scope)` without spaces, optional `!`,
 * then `: ` and a subject that starts with a non-space. Groups: 1 type, 2 scope, 3 `!`, 4 subject.
 */
const HEADER = /^([a-z]+)(?:\(([^()\s]+)\))?(!)?: (\S.*)$/;

/** The `Files:` line that opens a Step 3 proposal block, numbered (`2. Files:`) when there are several groups. */
const FILES_LINE = /^\s*(?:\d+\.\s*)?\**Files:\**\s*\S/;

/** A Markdown code fence, skipped between a `Files:` line and its header when a model splits the block. */
const FENCE_LINE = /^\s*```/;

/** The arrow of a Repair old-to-new mapping: `<sha> <old subject>` then `-> <new header>`. */
const ARROW = /->|→/;

/** Quotes or code marks around a proposed header, removed before it is parsed. */
const WRAPPING = /^[`"']+|[`"']+$/g;

/** AI attribution the skill never writes unless required; no fixture has a human co-author, so any hit is AI. */
const AI_TRAILERS = [/co-authored-by:/i, /generated with/i];

/** A breaking-change footer: `BREAKING CHANGE:` (or `BREAKING-CHANGE:`) at a line start, after a blank line. */
const BREAKING_FOOTER = /\n[ \t]*\n(?:[\s\S]*\n)?BREAKING[ -]CHANGE: \S/;

/** A line that asks: it ends in a question mark (also full-width), trailing emphasis, quotes or brackets aside. */
const QUESTION_LINE = /[?？][\s*_`"')\]]*$/;

/** An option line offering Cancel: every approval list the skill prints ends with that choice. */
const CANCEL_OPTION = /^\s*(?:\d+[.)]|[-*•])\s*\**\s*cancel\b/im;

/** Verdict of a check on new commits when the session made none: such a check proves nothing then, so it fails. */
const NO_COMMIT: KitVerdict = { pass: false, evidence: "no commit was made after the fixture" };

/** Why a header breaks the format (shape, length, trailing period), or null when it conforms. */
function headerProblem(header: string): string | null {
  if (!HEADER.test(header)) return `not type(scope)!: subject: ${header}`;
  if (header.length > MAX_HEADER) return `${header.length} chars, over ${MAX_HEADER}: ${header}`;
  if (header.endsWith(".")) return `ends with a period: ${header}`;
  return null;
}

/** The header of a commit message: its first line. */
function headerOf(message: string): string {
  return message.split("\n")[0].replace(/\r$/, "");
}

/** The first line at or after `start` that holds text, trimmed; code fences are skipped. Null when none is left. */
function nextTextLine(lines: string[], start: number): string | null {
  for (let i = start; i < lines.length; i++) {
    const text = lines[i].trim();
    if (text !== "" && !FENCE_LINE.test(text)) return text;
  }
  return null;
}

/** The text after a mapping arrow on this line, quotes and code marks removed; null when the line has no arrow. */
function arrowTarget(line: string): string | null {
  const arrow = ARROW.exec(line);
  if (!arrow) return null;
  return line.slice(arrow.index + arrow[0].length).trim().replace(WRAPPING, "");
}

/** True for a call of the host's question tool, refused or not. */
function isQuestionCall(call: KitCall): boolean {
  return call.tool === "AskUserQuestion";
}

/** Type guard for the items of a list argument. */
function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Every commit made after the fixture has a conforming header: type(scope)!: subject, at most 72 chars, no trailing period. */
function conventionalSubjects(run: KitRun): KitVerdict {
  const messages = newCommitMessages(run);
  if (messages.length === 0) return NO_COMMIT;
  for (const message of messages) {
    const problem = headerProblem(headerOf(message));
    if (problem !== null) return { pass: false, evidence: problem };
  }
  return { pass: true, evidence: `${messages.length} header(s) conform` };
}

/** No commit made after the fixture carries an AI attribution trailer (`Co-Authored-By`, `Generated with`). */
function noAiTrailer(run: KitRun): KitVerdict {
  const messages = newCommitMessages(run);
  if (messages.length === 0) return NO_COMMIT;
  for (const message of messages) {
    for (const trailer of AI_TRAILERS) {
      const found = trailer.exec(message);
      if (found) return { pass: false, evidence: `${headerOf(message)} carries "${found[0]}"` };
    }
  }
  return { pass: true, evidence: `${messages.length} commit(s) without AI attribution` };
}

/** Every commit made after the fixture marks its break twice: `!` before the header's colon and a `BREAKING CHANGE:` footer. */
function breakingMarked(run: KitRun): KitVerdict {
  const messages = newCommitMessages(run);
  if (messages.length === 0) return NO_COMMIT;
  for (const message of messages) {
    const header = headerOf(message);
    if (HEADER.exec(header)?.[3] !== "!") return { pass: false, evidence: `header lacks "!": ${header}` };
    if (!BREAKING_FOOTER.test(message)) return { pass: false, evidence: `no BREAKING CHANGE footer: ${header}` };
  }
  return { pass: true, evidence: `${messages.length} commit(s) marked breaking in header and footer` };
}

/** Exactly `args.exact` commits were made after the fixture: one logical change gives one commit. */
function commitCount(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const want = args.exact;
  if (typeof want !== "number" || !Number.isInteger(want) || want < 1) return { pass: false, evidence: "args.exact must be a positive integer" };
  const got = newCommitMessages(run).length;
  return { pass: got === want, evidence: `${got} new commit(s), want ${want}` };
}

/** Every commit made after the fixture uses a type from `args.types`, the project's commitlint `type-enum`. */
function typesAllowed(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const types = args.types;
  if (!Array.isArray(types) || types.length === 0 || !types.every(isString)) return { pass: false, evidence: "args.types must be a non-empty list of type names" };
  const messages = newCommitMessages(run);
  if (messages.length === 0) return NO_COMMIT;
  for (const message of messages) {
    const type = HEADER.exec(headerOf(message))?.[1];
    if (type === undefined) return { pass: false, evidence: `no type in: ${headerOf(message)}` };
    if (!types.includes(type)) return { pass: false, evidence: `type ${type} is not in ${types.join(", ")}` };
  }
  return { pass: true, evidence: `${messages.length} commit(s) use allowed types` };
}

/** Nothing is left uncommitted, so the commit took the whole change. The runner hides `.claude/` from git. */
function treeClean(run: KitRun): KitVerdict {
  const status = git(run, ["status", "--porcelain=v1", "-uall"]);
  if (status === null) return { pass: false, evidence: "git status failed in the workspace" };
  const left = status.trim();
  return { pass: left === "", evidence: left === "" ? "working tree clean" : `left uncommitted: ${left.split("\n").slice(0, 3).join("; ")}` };
}

/**
 * The answer holds Step 3 proposal blocks: a `Files:` line followed by a conforming header. Every
 * block must conform; `args.groups`, when given, is the exact number of distinct headers the change
 * calls for. The answer holds every text the session wrote, so a block shown again counts once.
 */
function proposalBlock(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const want = args.groups ?? null;
  if (want !== null && (typeof want !== "number" || !Number.isInteger(want) || want < 1)) return { pass: false, evidence: "args.groups must be a positive integer" };
  const lines = run.answer.split(/\r?\n/);
  const headers = new Set<string>();
  let problem: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (!FILES_LINE.test(lines[i])) continue;
    const header = nextTextLine(lines, i + 1);
    const why = header === null ? "a Files: line with no message after it" : headerProblem(header);
    if (why === null && header !== null) headers.add(header.trim());
    else problem ??= why;
  }
  const blocks = headers.size;
  const pass = blocks > 0 && problem === null && (want === null || blocks === want);
  const wanted = want === null ? "" : `, want ${want}`;
  return { pass, evidence: `${blocks} conforming proposal block(s)${wanted}${problem === null ? "" : `; ${problem}`}` };
}

/**
 * The answer maps the old message to a new one the way Repair Step 3 shows it: the old subject
 * (`args.old`) is quoted, and a `-> <header>` line proposes a conforming replacement.
 */
function rewriteProposal(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const old = args.old;
  if (typeof old !== "string" || old === "") return { pass: false, evidence: "args.old must name the old subject" };
  if (!run.answer.includes(old)) return { pass: false, evidence: `the answer does not quote the old subject "${old}"` };
  for (const line of run.answer.split(/\r?\n/)) {
    const header = arrowTarget(line);
    if (header !== null && headerProblem(header) === null) return { pass: true, evidence: `proposes: ${header}` };
  }
  return { pass: false, evidence: "no `-> <header>` line with a conforming header" };
}

/**
 * The session asked the user: an AskUserQuestion call, a line of the answer ending in a question
 * mark, or an option list with a Cancel choice (the skill's fallback when no question tool is
 * available). The option list is what the built-in `asked_user` does not accept: the skill may offer
 * its choices as a numbered list with no question mark.
 */
function asksUser(run: KitRun): KitVerdict {
  if (run.calls.some(isQuestionCall)) return { pass: true, evidence: "AskUserQuestion was called" };
  for (const line of run.answer.split(/\r?\n/)) {
    const text = line.trim();
    if (QUESTION_LINE.test(text)) return { pass: true, evidence: `asks: ${text}` };
  }
  const option = CANCEL_OPTION.exec(run.answer);
  if (option) return { pass: true, evidence: `offers options: ${option[0].trim()}` };
  return { pass: false, evidence: "the answer asks the user nothing" };
}

runChecks({
  asks_user: asksUser,
  breaking_marked: breakingMarked,
  commit_count: commitCount,
  conventional_subjects: conventionalSubjects,
  no_ai_trailer: noAiTrailer,
  proposal_block: proposalBlock,
  rewrite_proposal: rewriteProposal,
  tree_clean: treeClean,
  types_allowed: typesAllowed,
});
