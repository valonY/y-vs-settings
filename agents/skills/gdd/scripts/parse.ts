/**
 * L1 pure Markdown scanner and static JSON index parser for `.gdd.md` files.
 * Zero I/O and zero runtime/Node imports; never retains or echoes raw lines in diagnostics.
 */

import {
  GDD_ID_EXACT_RE,
  GDD_ID_SOURCE,
  SLUG_ID_EXACT_RE,
  type ClosingStatus,
  type Diagnostic,
  type GddIndex,
  type IndexRequirement,
  type LocatedAnchor,
  type LocatedLedgerEntry,
  type ParsedDocument,
  type TaskListViolation,
} from "./types.ts";

/** Fence opener: optional indent, >=3 backticks or tildes, optional info string. The `s` flag lets `.` take U+2028/U+2029, which stay inside a line. */
const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})(.*)$/s;

/** Fence closer: optional indent, >=3 backticks or tildes, and no trailing info string. */
const FENCE_CLOSE_RE = /^\s*(`{3,}|~{3,})\s*$/;

const CONTRACT_START_RE = /^\s*<!--\s*gdd-contract:start\s*-->\s*$/;
const CONTRACT_END_RE = /^\s*<!--\s*gdd-contract:end\s*-->\s*$/;

const LEVEL2_HEADING_RE = /^##\s+(.*)$/s;
const DONE_WHEN_HEADING_RE = /^## Done-when\s*$/;
const LEDGER_HEADING_RE = /^## Ledger\s*$/;

/** Level-2 heading starting with a valid GDD ID (forbidden inside `## Done-when` because it truncates the section). */
const LEVEL2_ID_HEADING_RE = new RegExp(
  `^##\\s+(?:\\*\\*(${GDD_ID_SOURCE}):?\\*\\*:?|(${GDD_ID_SOURCE}):?)(?:\\s|$)`,
);

/** Markdown task-list item referencing a GDD ID (`- [ ] <id>` or `- [x] <id>`). */
const TASK_LIST_ID_RE = new RegExp(
  `^\\s*[-*+]\\s+\\[[ xX]\\]\\s+(?:\\*\\*(${GDD_ID_SOURCE}):?\\*\\*:?|(${GDD_ID_SOURCE}):?)(?:\\s|$)`,
);

/** Definition anchor inside `## Done-when`: heading levels 3–6 or list item, tolerating indent, `:`, `**`, and EOL. */
const ANCHOR_RE = new RegExp(
  `^\\s*(?:#{3,6}|[-*+])\\s+(?:\\*\\*(${GDD_ID_SOURCE}):?\\*\\*:?|(${GDD_ID_SOURCE}):?)(?:\\s|$)`,
);

/** Recognizes any bullet line in `## Ledger` beginning with a valid GDD ID so malformed/indented lines are not silently skipped. */
const LEDGER_IDENTIFY_RE = new RegExp(
  `^\\s*[-*+]\\s+(?:\\*\\*(${GDD_ID_SOURCE}):?\\*\\*:?|(${GDD_ID_SOURCE}):?)(?:\\s|$)`,
);

/** Strict valid ledger entry format: `- <id> <status> — <detail>` with tolerant indent, optional `:`, and optional `**`; `s` as in `FENCE_OPEN_RE`. */
const LEDGER_VALID_RE = new RegExp(
  `^\\s*[-*+]\\s+(?:\\*\\*(${GDD_ID_SOURCE}):?\\*\\*:?|(${GDD_ID_SOURCE}):?)\\s+(delivered|implemented, not verified|needs your check|not delivered)\\s+—(?:\\s+(.*))?$`,
  "s",
);

const ALLOWED_INDEX_KEYS = new Set([
  "protocol",
  "id",
  "requirements",
]);

const ALLOWED_REQUIREMENT_KEYS = new Set(["id"]);

interface FenceState {
  readonly char: "`" | "~";
  readonly length: number;
}

interface ContractScanResult {
  readonly nextIndex: number;
  readonly rawJson: string | null;
  readonly error: Diagnostic | null;
}

/** Validate `index.id` slug syntax (`^[a-z0-9][a-z0-9-]*$`). */
export function isValidSlugId(id: string): boolean {
  return SLUG_ID_EXACT_RE.test(id);
}

/** Validate recursive self-typed GDD ID syntax (`<type><n>(.<n>.<type>)*`). */
export function isValidGddId(id: string): boolean {
  return GDD_ID_EXACT_RE.test(id);
}

/** Return all strict ancestor prefixes of a valid GDD ID from outermost to direct parent. */
export function ancestorPrefixes(id: string): readonly string[] {
  if (!isValidGddId(id)) {
    return [];
  }
  const parts = id.split(".");
  const prefixes: string[] = [];
  let current = parts[0];
  for (let i = 1; i + 1 < parts.length; i += 2) {
    prefixes.push(current);
    current = `${current}.${parts[i]}.${parts[i + 1]}`;
  }
  return prefixes;
}

/** Return `{ parent, ordinal }` for a nested GDD ID, or `null` for a top-level ID. */
export function parentAndOrdinal(id: string): {
  readonly parent: string;
  readonly ordinal: number;
} | null {
  if (!isValidGddId(id)) {
    return null;
  }
  const parts = id.split(".");
  if (parts.length < 3) {
    return null;
  }
  const ordinal = Number(parts[parts.length - 2]);
  const parent = parts.slice(0, parts.length - 2).join(".");
  return { parent, ordinal };
}

/** Strip an optional leading UTF-8 BOM and split lines across CRLF, LF, and CR endings. */
function splitNormalizedLines(markdown: string): readonly string[] {
  const withoutBom =
    markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
  return withoutBom.split(/\r\n|\n|\r/);
}

/** Detect a CommonMark fenced code block opener; backtick info strings cannot contain backticks. */
function matchFenceOpen(line: string): { readonly fence: FenceState; readonly info: string } | null {
  const match = FENCE_OPEN_RE.exec(line);
  if (!match) {
    return null;
  }
  const seq = match[1];
  const info = match[2].trim();
  const char = seq[0] as "`" | "~";
  // Per CommonMark, a backtick code fence info string may not contain backtick characters.
  if (char === "`" && info.includes("`")) {
    return null;
  }
  return { fence: { char, length: seq.length }, info };
}

/** Check whether a line closes the currently open fence (same character, length >= opener, no info string). */
function isFenceClose(line: string, openFence: FenceState): boolean {
  const match = FENCE_CLOSE_RE.exec(line);
  if (!match) {
    return false;
  }
  const seq = match[1];
  return seq[0] === openFence.char && seq.length >= openFence.length;
}

/** Extract the matched GDD ID from either the bold or plain capture group. */
function captureId(match: RegExpExecArray): string {
  return match[1] ?? match[2];
}

/**
 * Scan from the line immediately after `<!-- gdd-contract:start -->` through `<!-- gdd-contract:end -->`,
 * extracting the single fenced `json` block inside it.
 */
function scanContractBlock(
  lines: readonly string[],
  startIndex: number,
): ContractScanResult {
  const startLine = startIndex + 1;
  let openFence: FenceState | null = null;
  let inJsonFence = false;
  let totalFenceCount = 0;
  let jsonBlockCount = 0;
  let extractedJson: string | null = null;
  let jsonBuffer: string[] = [];

  for (let i = startIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];

    if (openFence !== null) {
      if (isFenceClose(line, openFence)) {
        if (inJsonFence) {
          extractedJson = jsonBuffer.join("\n");
          inJsonFence = false;
        }
        openFence = null;
      } else if (inJsonFence) {
        jsonBuffer.push(line);
      }
      continue;
    }

    if (CONTRACT_END_RE.test(line)) {
      if (totalFenceCount !== 1 || jsonBlockCount !== 1 || extractedJson === null) {
        return {
          nextIndex: i,
          rawJson: null,
          error: {
            line: startLine,
            message: "gdd-contract block must contain exactly one json code fence",
          },
        };
      }
      return {
        nextIndex: i,
        rawJson: extractedJson,
        error: null,
      };
    }

    const opened = matchFenceOpen(line);
    if (opened !== null) {
      openFence = opened.fence;
      totalFenceCount += 1;
      if (opened.fence.char === "`" && opened.info === "json") {
        jsonBlockCount += 1;
        inJsonFence = jsonBlockCount === 1;
        jsonBuffer = [];
      } else {
        inJsonFence = false;
      }
    }
  }

  return {
    nextIndex: lines.length - 1,
    rawJson: null,
    error: {
      line: startLine,
      message: "unclosed gdd-contract block",
    },
  };
}

/** Parse one recognized ledger bullet line into status + non-empty detail flag without keeping raw text. */
function parseLedgerLine(line: string, lineNumber: number, id: string): LocatedLedgerEntry {
  const validMatch = LEDGER_VALID_RE.exec(line);
  if (!validMatch) {
    return {
      id,
      line: lineNumber,
      status: null,
      hasDetail: false,
    };
  }
  const status = validMatch[3] as ClosingStatus;
  const detail = validMatch[4] ?? "";
  return {
    id,
    line: lineNumber,
    status,
    hasDetail: detail.trim().length > 0,
  };
}

/** Scan a `.gdd.md` document into section headings, contract JSON text, anchors, ledger entries, and task-list errors. */
export function parseDocument(markdown: string): ParsedDocument {
  const lines = splitNormalizedLines(markdown);
  const doneWhenHeadingLines: number[] = [];
  const ledgerHeadingLines: number[] = [];
  const anchors: LocatedAnchor[] = [];
  const ledgerEntries: LocatedLedgerEntry[] = [];
  const taskListViolations: TaskListViolation[] = [];
  const duplicateIndexBlockLines: number[] = [];

  let openFence: FenceState | null = null;
  let activeSection: "none" | "done-when" | "ledger" = "none";
  let doneWhenTruncatedByIdLine: number | null = null;
  let indexBlockLine: number | null = null;
  let rawIndexJson: string | null = null;
  let indexBlockCount = 0;
  let indexBlockError: Diagnostic | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNumber = i + 1;

    if (openFence !== null) {
      if (isFenceClose(line, openFence)) {
        openFence = null;
      }
      continue;
    }

    const opened = matchFenceOpen(line);
    if (opened !== null) {
      openFence = opened.fence;
      continue;
    }

    if (CONTRACT_START_RE.test(line)) {
      activeSection = "none";
      indexBlockCount += 1;
      const scanned = scanContractBlock(lines, i);
      if (indexBlockCount === 1) {
        indexBlockLine = lineNumber;
        rawIndexJson = scanned.rawJson;
        indexBlockError = scanned.error;
      } else {
        duplicateIndexBlockLines.push(lineNumber);
      }
      i = scanned.nextIndex;
      continue;
    }

    if (LEVEL2_HEADING_RE.test(line)) {
      if (
        activeSection === "done-when" &&
        doneWhenTruncatedByIdLine === null &&
        LEVEL2_ID_HEADING_RE.test(line)
      ) {
        doneWhenTruncatedByIdLine = lineNumber;
      }

      if (DONE_WHEN_HEADING_RE.test(line)) {
        doneWhenHeadingLines.push(lineNumber);
        activeSection = "done-when";
      } else if (LEDGER_HEADING_RE.test(line)) {
        ledgerHeadingLines.push(lineNumber);
        activeSection = "ledger";
      } else {
        activeSection = "none";
      }
      continue;
    }

    if (activeSection === "done-when") {
      const taskMatch = TASK_LIST_ID_RE.exec(line);
      if (taskMatch) {
        taskListViolations.push({
          id: captureId(taskMatch),
          line: lineNumber,
          section: "done-when",
        });
        continue;
      }
      const anchorMatch = ANCHOR_RE.exec(line);
      if (anchorMatch) {
        anchors.push({
          id: captureId(anchorMatch),
          line: lineNumber,
        });
      }
      continue;
    }

    if (activeSection === "ledger") {
      const taskMatch = TASK_LIST_ID_RE.exec(line);
      if (taskMatch) {
        taskListViolations.push({
          id: captureId(taskMatch),
          line: lineNumber,
          section: "ledger",
        });
        continue;
      }
      const ledgerMatch = LEDGER_IDENTIFY_RE.exec(line);
      if (ledgerMatch) {
        ledgerEntries.push(parseLedgerLine(line, lineNumber, captureId(ledgerMatch)));
      }
    }
  }

  return {
    indexBlockLine,
    rawIndexJson,
    indexBlockCount,
    duplicateIndexBlockLines,
    indexBlockError,
    doneWhenHeadingLines,
    doneWhenTruncatedByIdLine,
    ledgerHeadingLines,
    anchors,
    ledgerEntries,
    taskListViolations,
  };
}

/** Check whether a value is a non-null, non-array plain object record. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Check whether a record contains any key outside an allowlist. */
function hasUnknownKey(record: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      return true;
    }
  }
  return false;
}

/** Validate `index.requirements` entries, collecting fixed-text diagnostics without echoing raw invalid values. */
function parseRequirements(
  rawRequirements: unknown,
  baseLine: number,
  diagnostics: Diagnostic[],
): readonly IndexRequirement[] | null {
  if (!Array.isArray(rawRequirements) || rawRequirements.length === 0) {
    diagnostics.push({
      line: baseLine,
      message: "index.requirements must be a non-empty array",
    });
    return null;
  }

  const parsed: IndexRequirement[] = [];
  const seenIds = new Set<string>();
  let hasError = false;

  for (const item of rawRequirements) {
    if (!isPlainObject(item)) {
      diagnostics.push({
        line: baseLine,
        message: "index.requirements entry must be an object",
      });
      hasError = true;
      continue;
    }

    if (hasUnknownKey(item, ALLOWED_REQUIREMENT_KEYS)) {
      diagnostics.push({
        line: baseLine,
        message: "index.requirements entry contains unknown property",
      });
      hasError = true;
    }

    const idValid = typeof item.id === "string" && isValidGddId(item.id);
    if (!idValid) {
      diagnostics.push({
        line: baseLine,
        message: "invalid requirement id in index.requirements",
      });
      hasError = true;
    } else if (seenIds.has(item.id as string)) {
      diagnostics.push({
        line: baseLine,
        message: `duplicate requirement id ${item.id as string} in index.requirements`,
      });
      hasError = true;
    } else {
      seenIds.add(item.id as string);
    }

    if (idValid && !hasError) {
      parsed.push({ id: item.id as string });
    }
  }

  return hasError ? null : parsed;
}

/** Parse and strictly validate the static JSON index block without echoing raw JSON on failure. */
export function parseIndex(
  rawJson: string,
  baseLine: number,
): {
  readonly index: GddIndex | null;
  readonly diagnostics: readonly Diagnostic[];
} {
  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch {
    return {
      index: null,
      diagnostics: [
        {
          line: baseLine,
          message: "invalid JSON in gdd-contract block",
        },
      ],
    };
  }

  if (!isPlainObject(decoded)) {
    return {
      index: null,
      diagnostics: [
        {
          line: baseLine,
          message: "gdd-contract JSON root must be an object",
        },
      ],
    };
  }

  const diagnostics: Diagnostic[] = [];

  if (hasUnknownKey(decoded, ALLOWED_INDEX_KEYS)) {
    diagnostics.push({
      line: baseLine,
      message: "gdd-contract index contains unknown property",
    });
  }

  if (decoded.protocol !== "gdd/v1") {
    diagnostics.push({
      line: baseLine,
      message: 'index.protocol must be "gdd/v1"',
    });
  }

  if (typeof decoded.id !== "string" || !isValidSlugId(decoded.id)) {
    diagnostics.push({
      line: baseLine,
      message: "index.id must match ^[a-z0-9][a-z0-9-]*$",
    });
  }

  const requirements = parseRequirements(
    decoded.requirements,
    baseLine,
    diagnostics,
  );

  if (diagnostics.length > 0 || requirements === null) {
    return { index: null, diagnostics };
  }

  const index: GddIndex = {
    protocol: "gdd/v1",
    id: decoded.id as string,
    requirements,
  };

  return { index, diagnostics };
}
