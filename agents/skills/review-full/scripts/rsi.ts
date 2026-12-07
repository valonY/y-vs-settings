#!/usr/bin/env bun
/**
 * RSI queue of one skill: defects found in the skill itself, and how each was settled. Shared by
 * every skill that records its own defects; `--skill` names the skill.
 * Appends one JSON event per line to `<skill>/.config/rsi/defects-record.jsonl` (the agent's record)
 * and rewrites `<skill>/.config/rsi/defects-audits.md` from it after every change (the human view).
 * `<skill>` is the deployed skill directory beside this script's skill (`~/.claude/skills/<name>`).
 * Runs on Bun; a Node version that runs TypeScript directly also works.
 *
 *   rsi.ts record --skill <name> --kind <kind> --asset <file> --cause "<text>" --symptom "<text>"
 *                 [--session <id>]
 *   rsi.ts list --skill <name>
 *   rsi.ts settle --skill <name> --id OD-<n> --as fixed|rejected --note "<text>"
 *
 * A record whose asset and kind match an open entry adds a sighting, with its own cause, to that entry
 * instead of opening another, so repeated sightings of one root cause converge on one entry.
 * Exit codes: 0 done; 2 bad arguments, an unknown skill, an unknown or settled entry, or an
 * unreadable record file (message on stderr).
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * What went wrong in the skill: `conflict` two of its rules cannot both hold; `no-path` it gives no
 * way forward; `false-pass` a rule or the CLI passed a result later shown wrong; `false-block` one
 * blocked a correct result.
 */
const KINDS = ["conflict", "no-path", "false-pass", "false-block"] as const;
type Kind = (typeof KINDS)[number];

/**
 * How a round settles an entry: `fixed` the root asset was changed; `rejected` not fixed, because the
 * cause lies outside this skill, the defect no longer holds, or the user declined the change.
 */
const OUTCOMES = ["fixed", "rejected"] as const;
type Outcome = (typeof OUTCOMES)[number];

/**
 * A root asset: a file of the skill that an agent reads, without a line: entries merge by kind and
 * asset, so a line would split one root cause into entries that never reach a round. A reference may
 * sit one folder deep (`references/rules/go.md`). `README.md` is for people and is never a root.
 */
const ASSET = /^(?:SKILL\.md|references\/(?:[A-Za-z0-9_-]+\/)?[A-Za-z0-9._-]+\.md|scripts\/[A-Za-z0-9._-]+\.ts)$/;

/** `--skill`: a skill directory name, so it holds no path characters. */
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

/** Entry id `OD-<n>`, numbered from 1 in order of opening. */
const ENTRY_ID = /^OD-[1-9][0-9]*$/;

/** Characters removed from `--session`, as in the usage ledger: the id names a transcript file. */
const SESSION_UNSAFE = /[^A-Za-z0-9_-]/g;

/** Longest free text kept from `--cause`, `--symptom` and `--note`; longer text is cut. */
const TEXT_LIMIT = 500;

/** Sightings on one open entry at which `record` reports that a round is due. */
const ROUND_AT = 2;

/** File names inside the queue directory. */
const RECORD_FILE = "defects-record.jsonl";
const AUDIT_FILE = "defects-audits.md";

/** Folder that holds the deployed skills: two levels above this script (`<skills>/review-full/scripts/`). */
const SKILLS_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Option names each subcommand accepts. */
const COMMANDS = new Map<string, readonly string[]>([
  ["record", ["skill", "kind", "asset", "cause", "symptom", "session"]],
  ["list", ["skill"]],
  ["settle", ["skill", "id", "as", "note"]],
]);

/** Usage text, printed on stderr when the subcommand is missing or unknown. */
const USAGE = [
  "usage: rsi.ts record --skill <name> --kind <conflict|no-path|false-pass|false-block> --asset <file>",
  '                     --cause "<text>" --symptom "<text>" [--session <id>]',
  "       rsi.ts list --skill <name>",
  '       rsi.ts settle --skill <name> --id OD-<n> --as <fixed|rejected> --note "<text>"',
].join("\n");

/** One sighting of a defect, with the cause the recorder gave for it. */
interface Sighting {
  at: string;
  cause: string;
  symptom: string;
  session: string | null;
}

/** Event that opens an entry with its first sighting. */
interface OpenEvent extends Sighting {
  type: "open";
  id: string;
  kind: Kind;
  asset: string;
}

/** Event that adds a sighting to an open entry. */
interface RecordEvent extends Sighting {
  type: "record";
  id: string;
}

/** Event that settles an entry. */
interface SettleEvent {
  type: "settle";
  id: string;
  at: string;
  outcome: Outcome;
  note: string;
}

type QueueEvent = OpenEvent | RecordEvent | SettleEvent;

/** One defect, folded from its events. */
interface Entry {
  id: string;
  kind: Kind;
  asset: string;
  records: Sighting[];
  settled: SettleEvent | null;
}

/** Input of `record` after validation. */
interface DefectInput {
  kind: Kind;
  asset: string;
  cause: string;
  symptom: string;
  session: string | null;
}

/** The queue on disk: the event file the agent appends to, and the audit page rebuilt from it. */
class DefectQueue {
  /** Name of the skill whose defects the queue holds; the audit page's title. */
  readonly #skill: string;
  /** Queue directory: holds the event file and the audit page. */
  readonly #dir: string;
  /** Every event, read from the event file at start and extended by each write. */
  readonly #events: QueueEvent[];

  /** Opens the queue of `skill` in `dir`, reading its events; a missing event file is an empty queue. */
  constructor(skill: string, dir: string) {
    this.#skill = skill;
    this.#dir = dir;
    this.#events = readEvents(join(dir, RECORD_FILE));
  }

  /** Entries in order of opening. */
  entries(): Entry[] {
    return foldEntries(this.#events);
  }

  /** Adds a sighting to the open entry with the same asset and kind, or opens a new entry. Returns the entry. */
  record(input: DefectInput): Entry {
    const entries = this.entries();
    const open = findOpen(entries, input.kind, input.asset);
    const id = open ? open.id : `OD-${entries.length + 1}`;
    const sighting: Sighting = { at: new Date().toISOString(), cause: input.cause, symptom: input.symptom, session: input.session };
    if (open) this.#write({ type: "record", id, ...sighting });
    else this.#write({ type: "open", id, kind: input.kind, asset: input.asset, ...sighting });
    return requireEntry(this.entries(), id);
  }

  /** Settles an open entry. Throws when the entry is unknown or already settled. */
  settle(id: string, outcome: Outcome, note: string): Entry {
    if (requireEntry(this.entries(), id).settled) throw new Error(`${id} is already settled`);
    this.#write({ type: "settle", id, at: new Date().toISOString(), outcome, note });
    return requireEntry(this.entries(), id);
  }

  /** Appends one event, then rebuilds the audit page from all events. */
  #write(event: QueueEvent): void {
    mkdirSync(this.#dir, { recursive: true });
    appendFileSync(join(this.#dir, RECORD_FILE), `${JSON.stringify(event)}\n`);
    this.#events.push(event);
    writeFileSync(join(this.#dir, AUDIT_FILE), renderAudit(this.#skill, this.entries()));
  }
}

/** Reads the event file; a missing file is an empty queue. Throws on a line that is not an event. */
function readEvents(path: string): QueueEvent[] {
  if (!existsSync(path)) return [];
  const events: QueueEvent[] = [];
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim() !== "") events.push(parseEvent(lines[i], `${path}:${i + 1}`));
  }
  return events;
}

/** Parses one event line. Throws, naming `where`, when it is not JSON or has no known type and id. */
function parseEvent(line: string, where: string): QueueEvent {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw new Error(`${where}: not a JSON line`);
  }
  const event = value as Partial<QueueEvent> | null;
  const known = event?.type === "open" || event?.type === "record" || event?.type === "settle";
  if (!known || typeof event?.id !== "string") throw new Error(`${where}: not an rsi event`);
  return event as QueueEvent;
}

/** Folds events into entries in order of opening; an event for an id that was never opened is left out. */
function foldEntries(events: readonly QueueEvent[]): Entry[] {
  const entries: Entry[] = [];
  const byId = new Map<string, Entry>();
  for (const event of events) {
    if (event.type === "open") {
      const entry: Entry = { id: event.id, kind: event.kind, asset: event.asset, records: [sightingOf(event)], settled: null };
      entries.push(entry);
      byId.set(event.id, entry);
      continue;
    }
    const entry = byId.get(event.id);
    if (!entry) continue;
    if (event.type === "record") entry.records.push(sightingOf(event));
    else entry.settled = event;
  }
  return entries;
}

/** Copies the sighting fields of an event. */
function sightingOf(event: Sighting): Sighting {
  return { at: event.at, cause: event.cause, symptom: event.symptom, session: event.session };
}

/** The open entry with this kind and asset, if any. */
function findOpen(entries: readonly Entry[], kind: Kind, asset: string): Entry | null {
  for (const entry of entries) if (!entry.settled && entry.kind === kind && entry.asset === asset) return entry;
  return null;
}

/** The entry with this id. Throws when there is none. */
function requireEntry(entries: readonly Entry[], id: string): Entry {
  for (const entry of entries) if (entry.id === id) return entry;
  throw new Error(`unknown entry ${id}`);
}

/** True for an entry no round has settled. */
function isOpen(entry: Entry): boolean {
  return entry.settled === null;
}

/** True for an entry a round has settled. */
function isSettled(entry: Entry): boolean {
  return entry.settled !== null;
}

/** Orders entries by sightings, most first, then by order of opening. */
function byRecords(a: Entry, b: Entry): number {
  return b.records.length - a.records.length || Number(a.id.slice(3)) - Number(b.id.slice(3));
}

/** Builds the audit page of one skill: open entries first, then settled ones, each with every sighting. */
function renderAudit(skill: string, entries: readonly Entry[]): string {
  const open = entries.filter(isOpen);
  const settled = entries.filter(isSettled);
  const lines = [
    `# ${skill} defects audit`,
    "",
    `Built by \`review-full/scripts/rsi.ts\` from \`${RECORD_FILE}\` after every change; edits to this page are overwritten.`,
    "",
    `## Open: ${open.length}`,
    "",
  ];
  appendEntries(lines, open);
  lines.push(`## Settled: ${settled.length}`, "");
  appendEntries(lines, settled);
  return lines.join("\n");
}

/** Appends one section per entry to the audit page lines, or `None.` for no entries. */
function appendEntries(lines: string[], entries: readonly Entry[]): void {
  if (entries.length === 0) {
    lines.push("None.", "");
    return;
  }
  for (const entry of entries) {
    lines.push(`### ${entry.id} ${entry.kind} \`${entry.asset}\``, "");
    if (entry.settled) lines.push(`- Settled ${entry.settled.at} as ${entry.settled.outcome}: ${entry.settled.note}`);
    lines.push(`- Sightings: ${entry.records.length}`);
    for (const record of entry.records) {
      lines.push(`  - ${record.at}${record.session ? ` (session ${record.session})` : ""}: ${record.cause} — ${record.symptom}`);
    }
    lines.push("");
  }
}

/** Reads `--name value` pairs. Throws on an unknown or repeated name, or a name without a value. */
function parseOptions(args: readonly string[], allowed: readonly string[]): Map<string, string> {
  const options = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const name = flag.startsWith("--") ? flag.slice(2) : "";
    if (!allowed.includes(name)) throw new Error(`unknown option: ${flag}`);
    if (options.has(name)) throw new Error(`repeated option: ${flag}`);
    const value = args[i + 1];
    if (value === undefined) throw new Error(`no value for ${flag}`);
    options.set(name, value);
  }
  return options;
}

/** The value of a required option. Throws when it is missing. */
function required(options: Map<string, string>, name: string): string {
  const value = options.get(name);
  if (value === undefined) throw new Error(`missing --${name}`);
  return value;
}

/** A required free-text option on one line, cut at `TEXT_LIMIT`. Throws when it is missing or blank. */
function text(options: Map<string, string>, name: string): string {
  const value = required(options, name).replace(/\s+/g, " ").trim().slice(0, TEXT_LIMIT);
  if (value === "") throw new Error(`empty --${name}`);
  return value;
}

/** True for one of `KINDS`. */
function isKind(value: string): value is Kind {
  return (KINDS as readonly string[]).includes(value);
}

/** True for one of `OUTCOMES`. */
function isOutcome(value: string): value is Outcome {
  return (OUTCOMES as readonly string[]).includes(value);
}

/**
 * The queue directory of a deployed skill: `<skills>/<name>/.config/rsi`. Throws when no deployed
 * skill has that name, so a typo opens no stray queue.
 */
function queueDir(skill: string): string {
  const root = join(SKILLS_ROOT, skill);
  if (!existsSync(join(root, "SKILL.md"))) throw new Error(`no deployed skill ${skill}`);
  return join(root, ".config", "rsi");
}

/** `record`: validates the input, records it, and reports the entry and whether a round is due. */
function runRecord(queue: DefectQueue, options: Map<string, string>): string {
  const kind = required(options, "kind");
  if (!isKind(kind)) throw new Error(`--kind must be one of ${KINDS.join(", ")}`);
  const asset = required(options, "asset");
  if (!ASSET.test(asset)) throw new Error("--asset must be SKILL.md, references/[<folder>/]<file>.md or scripts/<file>.ts, without a :<line>");
  const session = (options.get("session") ?? "").replace(SESSION_UNSAFE, "") || null;
  const entry = queue.record({ kind, asset, cause: text(options, "cause"), symptom: text(options, "symptom"), session });
  const count = entry.records.length;
  return `${entry.id} ${count === 1 ? "opened" : `sightings=${count}`}${count >= ROUND_AT ? "; round due" : ""}`;
}

/** `list`: one line per open entry, most sightings first, with the distinct causes of its sightings in order. */
function runList(queue: DefectQueue): string {
  const open = queue.entries().filter(isOpen).sort(byRecords);
  if (open.length === 0) return "no open entries";
  const lines: string[] = [];
  for (const entry of open) {
    const causes = [...new Set(entry.records.map((record) => record.cause))].join(" | ");
    lines.push(`${entry.id} ${entry.kind} ${entry.asset} sightings=${entry.records.length} causes: ${causes}`);
  }
  return lines.join("\n");
}

/** `settle`: closes one open entry as fixed or rejected. */
function runSettle(queue: DefectQueue, options: Map<string, string>): string {
  const id = required(options, "id");
  if (!ENTRY_ID.test(id)) throw new Error("--id must be OD-<n>");
  const outcome = required(options, "as");
  if (!isOutcome(outcome)) throw new Error("--as must be fixed or rejected");
  const entry = queue.settle(id, outcome, text(options, "note"));
  return `${entry.id} settled ${outcome}`;
}

/** Runs one subcommand and returns the process exit code. */
function main(argv: readonly string[]): number {
  const command = argv[0] ?? "";
  const allowed = COMMANDS.get(command);
  if (!allowed) {
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  try {
    const options = parseOptions(argv.slice(1), allowed);
    const skill = required(options, "skill");
    if (!SKILL_NAME.test(skill)) throw new Error("--skill must be a skill directory name");
    const queue = new DefectQueue(skill, queueDir(skill));
    let output: string;
    if (command === "record") output = runRecord(queue, options);
    else if (command === "settle") output = runSettle(queue, options);
    else output = runList(queue);
    process.stdout.write(`${output}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`rsi.ts: ${error instanceof Error ? error.message : String(error)}\n`);
    return 2;
  }
}

process.exit(main(process.argv.slice(2)));
