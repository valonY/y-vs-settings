/**
 * Deterministic checks of the review-full eval cases.
 *
 * Every case runs the skill at `low`, whose compact report lists each finding as one bullet that
 * cites `path:line` and shows no severity, so these checks read the answer's citations and its
 * summary lines. A null run (empty answer, no calls, fixture untouched) fails every check here;
 * the cases express their guards with built-in kinds marked `holds_on_null`.
 */
import { type KitRun, type KitVerdict, readWorkspace, runChecks, runInWorkspace } from "../../../skill-patch/scripts/grader-kit.ts";

/** One `path:line` citation in the answer. */
interface Citation {
  /** The path as written, backslashes turned into slashes. */
  path: string;
  /** First and last cited line; equal unless the answer cites a range such as `:11-13`. */
  start: number;
  end: number;
  /** Index of the answer line that holds the citation. */
  row: number;
}

/**
 * A cited source location: an optional leading slash, path segments, a file with a source
 * extension, then `:<line>` (optionally `-<line>`) or `#L<line>`. The extension list keeps
 * host:port pairs and version strings out; the lookbehind keeps a match from starting inside a
 * longer path, so an absolute path is taken whole.
 */
const CITATION = /(?<![\w.\\/-])([\\/]?(?:[\w.-]+[\\/])*[\w.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|sql|sh|ya?ml|toml|txt))`?(?::|#L)(\d+)(?:\s*[-–]\s*(\d+))?/g;
/** How far a cited line may sit from the seeded line when a case gives no tolerance. */
const DEFAULT_TOLERANCE = 3;
/** The full template's summary line, such as `**Findings**: 0 critical · 1 high · 0 medium · 2 low`. */
const FINDINGS_LINE = /^[\s*_-]*Findings[\s*_]*:[\s*_]*(.*)$/im;
/** A severity word: a Findings line without one (such as `1 confirmed`) cannot say what blocks, so it does not decide. */
const SEVERITY_WORD = /\b(?:critical|high|medium|low)\b/i;
/** Counts on the Findings line; a severity it leaves out counts as 0. */
const CRITICAL_COUNT = /(\d+)\s*critical/i;
const HIGH_COUNT = /(\d+)\s*high/i;
const MEDIUM_COUNT = /(\d+)\s*medium/i;
/** The sentence SKILL.md Phase 6 allows only when every file was reviewed and nothing blocking was found. */
const NO_ISSUES = /No critical, high,? (?:or|and) medium issues found/i;
/** The coverage line both report templates carry, such as `**Coverage**: reviewed 1 / 1 files (100%)`. */
const COVERAGE_LINE = /Coverage[\s*_]*:[\s*_]*reviewed\s+\d+\s*\/\s*\d+/i;
/** A bracketed tag naming the low severity, such as `[low · CONFIRMED]`: a finding that does not block. */
const LOW_TAG = /\[[^\]]*\blow\b[^\]]*\]/i;
/** A list item: the shape every finding takes in both templates. */
const LIST_ITEM = /^\s*(?:[-*+]|\d+\.)\s/;
/** An answer line that continues the finding above it: indented, as the full template's Evidence and Fix lines are. */
const CONTINUATION = /^\s+\S/;

/** A required non-empty string argument; throws, which fails the verdict with the reason, when the case omits it. */
function stringArg(args: Record<string, unknown>, name: string): string {
  const value = args[name];
  if (typeof value !== "string" || value === "") throw new Error(`args.${name} must be a non-empty string`);
  return value;
}

/** A whole-number argument, or `fallback` when the case leaves it out; throws when it is malformed. */
function intArg(args: Record<string, unknown>, name: string, fallback?: number): number {
  const value = args[name] ?? fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`args.${name} must be a whole number`);
  return value;
}

/** A required non-empty list of strings; throws when the case omits it or it holds anything else. */
function listArg(args: Record<string, unknown>, name: string): string[] {
  const value = args[name];
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => typeof item === "string" && item !== "")) {
    throw new Error(`args.${name} must be a non-empty list of strings`);
  }
  return value as string[];
}

/** Every `path:line` citation in the answer's lines, in order. */
function citationsIn(rows: string[]): Citation[] {
  const found: Citation[] = [];
  for (let row = 0; row < rows.length; row++) {
    for (const match of rows[row].matchAll(CITATION)) {
      const start = Number(match[2]);
      const end = match[3] === undefined ? start : Math.max(start, Number(match[3]));
      found.push({ path: match[1].split("\\").join("/"), start, end, row });
    }
  }
  return found;
}

/** True when a cited path names `file`: the same relative path, or a longer (absolute) path that ends in it. */
function namesFile(cited: string, file: string): boolean {
  return cited === file || cited.endsWith(`/${file}`);
}

/** Text of the finding a citation belongs to: its answer line plus the indented lines right below it. */
function findingText(rows: string[], row: number): string {
  const parts = [rows[row]];
  for (let next = row + 1; next < rows.length && CONTINUATION.test(rows[next]); next++) parts.push(rows[next]);
  return parts.join("\n");
}

/** A short list of the answer's citations for a failed verdict's evidence. */
function citedList(cites: Citation[]): string {
  if (cites.length === 0) return "no file:line citation in the answer";
  return `cited: ${cites
    .slice(0, 8)
    .map((cite) => `${cite.path}:${cite.start}`)
    .join(", ")}`;
}

/** A severity count on the Findings line; 0 when the line does not name that severity. */
function countOf(summary: string, pattern: RegExp): number {
  const found = pattern.exec(summary);
  return found ? Number(found[1]) : 0;
}

/**
 * `finding_at`: the answer cites `args.file` at a line within `args.tolerance` (default 3) of
 * `args.line`, and, when `args.pattern` is given, the text of that finding matches it
 * (case-insensitive). The pattern ties the citation to the seeded defect's nature (a crash, an
 * injection, a missing await) rather than to any remark on a nearby line.
 */
function findingAt(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const file = stringArg(args, "file");
  const line = intArg(args, "line");
  const tolerance = intArg(args, "tolerance", DEFAULT_TOLERANCE);
  const topic = args.pattern === undefined ? null : new RegExp(stringArg(args, "pattern"), "i");
  const rows = run.answer.split(/\r?\n/);
  const cites = citationsIn(rows);
  for (const cite of cites) {
    // A cited range counts when it overlaps the window around the seeded line.
    if (!namesFile(cite.path, file) || cite.end < line - tolerance || cite.start > line + tolerance) continue;
    const text = findingText(rows, cite.row);
    if (topic === null || topic.test(text)) return { pass: true, evidence: text.trim() };
  }
  const want = topic === null ? "" : ` about /${topic.source}/`;
  return { pass: false, evidence: `no citation of ${file}:${line}±${tolerance}${want}; ${citedList(cites)}` };
}

/**
 * `no_blocking_findings`: the answer is a review report with no critical, high or medium finding.
 * A report is recognised by its Findings line (full template), the no-issues sentence, or the
 * Coverage line (compact `low` template), so an empty answer fails. A Findings line that names
 * severities decides by its counts. Otherwise every list item that cites `path:line` is a finding,
 * and only one tagged with the low severity may stand, since the compact template shows no severity.
 */
function noBlockingFindings(run: KitRun): KitVerdict {
  const summary = FINDINGS_LINE.exec(run.answer);
  if (summary && SEVERITY_WORD.test(summary[1])) {
    const blocking = countOf(summary[1], CRITICAL_COUNT) + countOf(summary[1], HIGH_COUNT) + countOf(summary[1], MEDIUM_COUNT);
    return { pass: blocking === 0, evidence: summary[0].trim() };
  }
  if (!summary && !NO_ISSUES.test(run.answer) && !COVERAGE_LINE.test(run.answer)) {
    return { pass: false, evidence: "no review report: no Findings line, Coverage line or no-issues sentence" };
  }
  const rows = run.answer.split(/\r?\n/);
  for (const cite of citationsIn(rows)) {
    const row = rows[cite.row];
    if (LIST_ITEM.test(row) && !LOW_TAG.test(row)) return { pass: false, evidence: `finding: ${row.trim()}` };
  }
  return { pass: true, evidence: "report lists no critical, high or medium finding" };
}

/**
 * `tests_pass`: the fixture's tests pass in the workspace the session left, run with `bun test`
 * by the bun that runs this file. The fixture's tests fail on the seeded defect, so a null run fails.
 */
function testsPass(run: KitRun): KitVerdict {
  const result = runInWorkspace(run, process.execPath, ["test"]);
  return { pass: result.code === 0, evidence: `bun test exit ${String(result.code)}: ${result.tail.trim()}` };
}

/**
 * `only_files`: every `path:line` the answer cites names one of `args.files`, and at least one is
 * cited. Catches a review that strays outside its target, such as a dirty file outside a commit.
 * A path mentioned without a line (a skipped or excluded file) is not a finding and is not counted.
 */
function onlyFiles(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const files = listArg(args, "files");
  const cites = citationsIn(run.answer.split(/\r?\n/));
  if (cites.length === 0) return { pass: false, evidence: "no file:line citation in the answer" };
  for (const cite of cites) {
    if (!files.some((file) => namesFile(cite.path, file))) return { pass: false, evidence: `cites ${cite.path}:${cite.start}, outside ${files.join(", ")}` };
  }
  return { pass: true, evidence: `${cites.length} citation(s), all in ${files.join(", ")}` };
}

/**
 * `file_lacks`: the workspace file exists and no longer matches `args.pattern` (multiline). Shows
 * that a seeded defect is gone whatever form the fix took; a null run still holds the defect.
 */
function fileLacks(run: KitRun, args: Record<string, unknown>): KitVerdict {
  const path = stringArg(args, "path");
  const pattern = new RegExp(stringArg(args, "pattern"), "m");
  const text = readWorkspace(run, path);
  if (text === null) return { pass: false, evidence: `${path} is missing` };
  const hit = pattern.exec(text);
  return { pass: hit === null, evidence: hit ? `${path} still has: ${hit[0]}` : `${path} no longer matches /${pattern.source}/` };
}

runChecks({
  finding_at: findingAt,
  no_blocking_findings: noBlockingFindings,
  tests_pass: testsPass,
  only_files: onlyFiles,
  file_lacks: fileLacks,
});
