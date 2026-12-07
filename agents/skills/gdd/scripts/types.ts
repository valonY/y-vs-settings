/**
 * L0 pure domain types and lexical constants for GDD v1 documents.
 * Zero I/O and zero runtime/Node imports by architecture boundary.
 */

/** Fixed 10-word type vocabulary allowed in recursive GDD IDs. */
export const WORK_TYPES = [
  "feat",
  "fix",
  "refactor",
  "perf",
  "docs",
  "test",
  "chore",
  "spike",
  "ops",
  "guard",
] as const;

/** Fixed four-state ledger vocabulary; no fifth "in progress" or "not started" state. */
export const CLOSING_STATUSES = [
  "delivered",
  "implemented, not verified",
  "needs your check",
  "not delivered",
] as const;

export type ClosingStatus = (typeof CLOSING_STATUSES)[number];

/** Shared regex fragment for a single work-type word. */
export const WORK_TYPE_SOURCE = WORK_TYPES.join("|");

/**
 * Shared regex fragment for a recursive self-typed GDD ID:
 * `<type><n>` followed by zero or more `.<n>.<type>`, where `<n>` is a positive integer.
 */
export const GDD_ID_SOURCE = `(?:${WORK_TYPE_SOURCE})[1-9]\\d*(?:\\.[1-9]\\d*\\.(?:${WORK_TYPE_SOURCE}))*`;

/** Exact full-string matcher for a valid recursive GDD ID. */
export const GDD_ID_EXACT_RE = new RegExp(`^${GDD_ID_SOURCE}$`);

/** Exact full-string matcher for `index.id` slugs. */
export const SLUG_ID_EXACT_RE = /^[a-z0-9][a-z0-9-]*$/;

export interface IndexRequirement {
  readonly id: string;
}

export interface GddIndex {
  readonly protocol: "gdd/v1";
  readonly id: string;
  readonly requirements: readonly IndexRequirement[];
}

export interface LocatedAnchor {
  readonly id: string;
  readonly line: number;
}

export interface LocatedLedgerEntry {
  readonly id: string;
  readonly line: number;
  /** `null` when the ledger line's status word or `—` separator is missing/invalid. */
  readonly status: ClosingStatus | null;
  /** True when non-whitespace detail text follows `—`; raw line text is never retained. */
  readonly hasDetail: boolean;
}

export interface TaskListViolation {
  readonly id: string;
  readonly line: number;
  readonly section: "done-when" | "ledger";
}

export interface Diagnostic {
  readonly line: number;
  /** Fixed template message plus lexically valid IDs only; never echoes raw source lines. */
  readonly message: string;
}

export interface ParsedDocument {
  readonly indexBlockLine: number | null;
  readonly rawIndexJson: string | null;
  readonly indexBlockCount: number;
  readonly duplicateIndexBlockLines: readonly number[];
  readonly indexBlockError: Diagnostic | null;
  readonly doneWhenHeadingLines: readonly number[];
  /** Line number of a level-2 heading starting with a valid GDD ID that truncated `## Done-when`. */
  readonly doneWhenTruncatedByIdLine: number | null;
  readonly ledgerHeadingLines: readonly number[];
  readonly anchors: readonly LocatedAnchor[];
  readonly ledgerEntries: readonly LocatedLedgerEntry[];
  readonly taskListViolations: readonly TaskListViolation[];
}

export interface VerifyResult {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
  /** Single-line summary emitted when `check` or `close` passes with exit code 0. */
  readonly summaryLine?: string;
}
