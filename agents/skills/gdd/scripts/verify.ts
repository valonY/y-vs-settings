/**
 * L2 pure document verification and single-line summary formatter for `.gdd.md`.
 * Zero I/O and zero runtime/Node imports; emits fixed messages + validated IDs only.
 */

import {
  ancestorPrefixes,
  parentAndOrdinal,
  parseDocument,
  parseIndex,
} from "./parse.ts";
import type {
  Diagnostic,
  GddIndex,
  IndexRequirement,
  LocatedLedgerEntry,
  ParsedDocument,
  VerifyResult,
} from "./types.ts";

interface RequirementLookup {
  readonly indexIds: ReadonlySet<string>;
  readonly requiredAnchors: ReadonlySet<string>;
}

interface StatusBuckets {
  readonly deliveredCount: number;
  readonly notDeliveredIds: readonly string[];
  readonly needsCheckIds: readonly string[];
  readonly implNotVerifiedIds: readonly string[];
  readonly noLedgerIds: readonly string[];
}

/** Stable line-order comparator for diagnostics. */
function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
  return a.line - b.line;
}

/** Check presence and uniqueness of structural regions, level-2 ID truncation, and task-list errors. */
function checkStructuralRegions(
  doc: ParsedDocument,
  diagnostics: Diagnostic[],
): void {
  if (doc.indexBlockCount === 0) {
    diagnostics.push({
      line: 1,
      message: "missing gdd-contract block",
    });
  } else {
    for (const duplicateLine of doc.duplicateIndexBlockLines) {
      diagnostics.push({
        line: duplicateLine,
        message: "duplicate gdd-contract block",
      });
    }
    if (doc.indexBlockError !== null) {
      diagnostics.push(doc.indexBlockError);
    }
  }

  if (doc.doneWhenHeadingLines.length === 0) {
    diagnostics.push({
      line: 1,
      message: "missing ## Done-when section",
    });
  } else {
    for (let i = 1; i < doc.doneWhenHeadingLines.length; i += 1) {
      diagnostics.push({
        line: doc.doneWhenHeadingLines[i],
        message: "duplicate ## Done-when section",
      });
    }
  }

  if (doc.doneWhenTruncatedByIdLine !== null) {
    diagnostics.push({
      line: doc.doneWhenTruncatedByIdLine,
      message:
        "## Done-when section truncated by level-2 ID heading; use ### or deeper",
    });
  }

  if (doc.ledgerHeadingLines.length === 0) {
    diagnostics.push({
      line: 1,
      message: "missing ## Ledger section",
    });
  } else {
    for (let i = 1; i < doc.ledgerHeadingLines.length; i += 1) {
      diagnostics.push({
        line: doc.ledgerHeadingLines[i],
        message: "duplicate ## Ledger section",
      });
    }
    if (
      doc.ledgerHeadingLines.length === 1 &&
      doc.indexBlockLine !== null &&
      doc.ledgerHeadingLines[0] > doc.indexBlockLine
    ) {
      diagnostics.push({
        line: doc.ledgerHeadingLines[0],
        message: "## Ledger section must appear before gdd-contract block",
      });
    }
  }

  for (const violation of doc.taskListViolations) {
    const sectionLabel =
      violation.section === "done-when" ? "## Done-when" : "## Ledger";
    diagnostics.push({
      line: violation.line,
      message: `task list syntax not allowed for ${violation.id} in ${sectionLabel}`,
    });
  }
}

/** Build the set of indexed requirement IDs and the full set of required anchors (index IDs + strict prefixes). */
function buildRequirementLookup(
  requirements: readonly IndexRequirement[],
): RequirementLookup {
  const indexIds = new Set<string>();
  const requiredAnchors = new Set<string>();

  for (const req of requirements) {
    indexIds.add(req.id);
    requiredAnchors.add(req.id);
    for (const prefix of ancestorPrefixes(req.id)) {
      requiredAnchors.add(prefix);
    }
  }

  return { indexIds, requiredAnchors };
}

/** Verify that direct children under the same parent `P` never reuse the same numeric ordinal `<n>`. */
function checkSiblingOrdinals(
  requiredAnchors: ReadonlySet<string>,
  baseLine: number,
  diagnostics: Diagnostic[],
): void {
  const seenOrdinal = new Map<string, string>();

  for (const id of requiredAnchors) {
    const relation = parentAndOrdinal(id);
    if (relation === null) {
      continue;
    }
    const key = `${relation.parent}\0${relation.ordinal}`;
    const existing = seenOrdinal.get(key);
    if (existing !== undefined && existing !== id) {
      diagnostics.push({
        line: baseLine,
        message: `conflicting sibling ordinal under ${relation.parent}: ${existing} and ${id}`,
      });
    } else {
      seenOrdinal.set(key, id);
    }
  }
}

/** Verify 1:1 anchor presence and reject orphan GDD ID anchors inside `## Done-when`. */
function checkDoneWhenAnchors(
  doc: ParsedDocument,
  requiredAnchors: ReadonlySet<string>,
  diagnostics: Diagnostic[],
): void {
  if (doc.doneWhenHeadingLines.length === 0) {
    return;
  }

  const anchorsById = new Map<string, number[]>();
  for (const anchor of doc.anchors) {
    if (!requiredAnchors.has(anchor.id)) {
      diagnostics.push({
        line: anchor.line,
        message: `orphan anchor ${anchor.id} in ## Done-when`,
      });
      continue;
    }
    const existing = anchorsById.get(anchor.id);
    if (existing) {
      existing.push(anchor.line);
    } else {
      anchorsById.set(anchor.id, [anchor.line]);
    }
  }

  const doneWhenLine = doc.doneWhenHeadingLines[0];
  for (const requiredId of requiredAnchors) {
    const lines = anchorsById.get(requiredId);
    if (!lines || lines.length === 0) {
      diagnostics.push({
        line: doneWhenLine,
        message: `missing anchor ${requiredId} in ## Done-when`,
      });
    } else {
      for (let i = 1; i < lines.length; i += 1) {
        diagnostics.push({
          line: lines[i],
          message: `duplicate anchor ${requiredId} in ## Done-when`,
        });
      }
    }
  }
}

/** Verify `## Ledger` entries against membership, duplicates (at most one line per ID), format, and the two ledger invariants. */
function checkLedgerEntries(
  doc: ParsedDocument,
  index: GddIndex,
  lookup: RequirementLookup,
  mode: "check" | "close",
  diagnostics: Diagnostic[],
): ReadonlyMap<string, LocatedLedgerEntry> {
  const ledgerById = new Map<string, LocatedLedgerEntry>();
  if (doc.ledgerHeadingLines.length === 0) {
    return ledgerById;
  }

  for (const entry of doc.ledgerEntries) {
    if (!lookup.indexIds.has(entry.id)) {
      diagnostics.push({
        line: entry.line,
        message: lookup.requiredAnchors.has(entry.id)
          ? `group heading ${entry.id} must not have a ledger line`
          : `unknown id ${entry.id} in ## Ledger`,
      });
      continue;
    }

    if (ledgerById.has(entry.id)) {
      diagnostics.push({
        line: entry.line,
        message: `duplicate ledger line for ${entry.id}`,
      });
      continue;
    }
    ledgerById.set(entry.id, entry);

    if (entry.status === null) {
      diagnostics.push({
        line: entry.line,
        message: `invalid ledger line format for ${entry.id}`,
      });
      continue;
    }

    // Invariant 1: all four statuses require non-empty detail text after `—`.
    if (!entry.hasDetail) {
      diagnostics.push({
        line: entry.line,
        message: `missing detail after — for ${entry.id} (${entry.status})`,
      });
    }
  }

  // Invariant 2 (`close` only): every indexed requirement must have a ledger line; the loop above already rejects a second one.
  if (mode === "close") {
    const ledgerLine = doc.ledgerHeadingLines[0];
    for (const req of index.requirements) {
      if (!ledgerById.has(req.id)) {
        diagnostics.push({
          line: ledgerLine,
          message: `missing ledger line for ${req.id}`,
        });
      }
    }
  }

  return ledgerById;
}

/** Partition requirements by current ledger status while preserving index order. */
function collectStatusBuckets(
  requirements: readonly IndexRequirement[],
  ledgerById: ReadonlyMap<string, LocatedLedgerEntry>,
): StatusBuckets {
  let deliveredCount = 0;
  const notDeliveredIds: string[] = [];
  const needsCheckIds: string[] = [];
  const implNotVerifiedIds: string[] = [];
  const noLedgerIds: string[] = [];

  for (const req of requirements) {
    const entry = ledgerById.get(req.id);
    if (!entry) {
      noLedgerIds.push(req.id);
    } else if (entry.status === "delivered") {
      deliveredCount += 1;
    } else if (entry.status === "not delivered") {
      notDeliveredIds.push(req.id);
    } else if (entry.status === "needs your check") {
      needsCheckIds.push(req.id);
    } else if (entry.status === "implemented, not verified") {
      implNotVerifiedIds.push(req.id);
    }
  }

  return {
    deliveredCount,
    notDeliveredIds,
    needsCheckIds,
    implNotVerifiedIds,
    noLedgerIds,
  };
}

/** Format the fixed single-line `check ok` status-grouped summary. */
function formatCheckSummary(
  totalRequirements: number,
  buckets: StatusBuckets,
): string {
  const parts: string[] = [
    `check ok: ${totalRequirements} requirements`,
    `delivered: ${buckets.deliveredCount}`,
  ];
  if (buckets.notDeliveredIds.length > 0) {
    parts.push(`not delivered: ${buckets.notDeliveredIds.join(", ")}`);
  }
  if (buckets.needsCheckIds.length > 0) {
    parts.push(`needs your check: ${buckets.needsCheckIds.join(", ")}`);
  }
  if (buckets.implNotVerifiedIds.length > 0) {
    parts.push(
      `implemented, not verified: ${buckets.implNotVerifiedIds.join(", ")}`,
    );
  }
  parts.push(
    `no ledger line: ${buckets.noLedgerIds.length > 0 ? buckets.noLedgerIds.join(", ") : "none"}`,
  );
  return parts.join("; ");
}

/** Format the fixed single-line `close ok` summary naming all non-delivered IDs. */
function formatCloseSummary(buckets: StatusBuckets): string {
  const parts: string[] = [`close ok: ${buckets.deliveredCount} delivered`];
  if (buckets.notDeliveredIds.length > 0) {
    parts.push(`not delivered: ${buckets.notDeliveredIds.join(", ")}`);
  }
  if (buckets.needsCheckIds.length > 0) {
    parts.push(`needs your check: ${buckets.needsCheckIds.join(", ")}`);
  }
  if (buckets.implNotVerifiedIds.length > 0) {
    parts.push(
      `implemented, not verified: ${buckets.implNotVerifiedIds.join(", ")}`,
    );
  }
  return parts.join("; ");
}

/** Verify a `.gdd.md` document in read-only `check` or `close` mode. */
export function verifyDocument(
  markdown: string,
  mode: "check" | "close",
): VerifyResult {
  const doc = parseDocument(markdown);
  const diagnostics: Diagnostic[] = [];

  checkStructuralRegions(doc, diagnostics);

  let index: GddIndex | null = null;
  if (doc.rawIndexJson !== null && doc.indexBlockLine !== null) {
    const parsed = parseIndex(doc.rawIndexJson, doc.indexBlockLine);
    for (const diag of parsed.diagnostics) {
      diagnostics.push(diag);
    }
    index = parsed.index;
  }

  if (index === null) {
    diagnostics.sort(compareDiagnostics);
    return { ok: false, diagnostics };
  }

  const lookup = buildRequirementLookup(index.requirements);
  checkSiblingOrdinals(lookup.requiredAnchors, doc.indexBlockLine ?? 1, diagnostics);
  checkDoneWhenAnchors(doc, lookup.requiredAnchors, diagnostics);
  const ledgerById = checkLedgerEntries(doc, index, lookup, mode, diagnostics);

  if (diagnostics.length > 0) {
    diagnostics.sort(compareDiagnostics);
    return { ok: false, diagnostics };
  }

  const buckets = collectStatusBuckets(index.requirements, ledgerById);
  const summaryLine =
    mode === "check"
      ? formatCheckSummary(index.requirements.length, buckets)
      : formatCloseSummary(buckets);

  return {
    ok: true,
    diagnostics: [],
    summaryLine,
  };
}
