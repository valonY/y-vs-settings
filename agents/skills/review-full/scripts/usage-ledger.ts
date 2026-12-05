#!/usr/bin/env bun
// Usage ledger for agent skills.
// Appends one JSON line per skill run: time, event, cost (token counts read from the
// Claude Code session transcript) and signature (signer plus a SHA-256 hash chain).
// Runs on Bun, on Windows, macOS and Linux. A Node version that runs TypeScript
// directly also works: the file uses only syntax that type stripping can erase.
//   usage-ledger.ts record --skill <name> --session <id> --event "<text>"
//                          [--since <ISO time>|last] [--ledger <path>] [--prices <path>]
// --since sets where the count starts. Default: the skill's latest start in the transcript, or
// the session's previous ledger line when that is later. `last`: the session's previous ledger
// line, or the whole session when it has none. Either way, records of one session never count
// a message twice.
//   usage-ledger.ts verify [--ledger <path>]

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { dirname, join } from "node:path";

/** `signature.prev` of the first ledger line. */
const GENESIS = "genesis";

/** Characters not allowed in `--event`; each is replaced, so the text is safe in every shell and viewer. */
const EVENT_UNSAFE = /[^A-Za-z0-9 ._:=/-]/g;

/** Characters not allowed in `--session`: the id names a transcript file, so it holds no path characters. */
const SESSION_UNSAFE = /[^A-Za-z0-9_-]/g;

/** Model id on the rows Claude Code writes itself (an API error notice). They carry no usage and are not counted. */
const SYNTHETIC_MODEL = "<synthetic>";

/** `--since` value that starts the count at the session's previous ledger line. */
const SINCE_LAST = "last";

/** Option names `record` accepts. */
const RECORD_OPTIONS = ["skill", "session", "event", "since", "ledger", "prices"];

/** Option names `verify` accepts. */
const VERIFY_OPTIONS = ["ledger"];

/** Token counts of one message or one model. In a price table: USD per million tokens. */
interface Tokens {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

/** Token totals of one model, with the number of messages counted. */
interface ModelTotals extends Tokens {
  messages: number;
}

/** Raw `usage` object of a transcript message. */
interface RawUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  iterations?: RawUsage[];
}

/** One block of a transcript message's content. */
interface ContentBlock {
  type?: string;
  text?: string;
  name?: string;
  input?: { skill?: unknown };
}

/** One line of a Claude Code session transcript: only the fields this script reads. The format is not documented. */
interface TranscriptRow {
  type?: string;
  timestamp?: string;
  message?: {
    id?: string;
    model?: string;
    usage?: RawUsage;
    content?: string | ContentBlock[];
  };
}

/** `event` block of a ledger entry: what ran. */
interface LedgerEvent {
  skill: string;
  summary: string;
  session: string;
  cwd: string;
}

/** `cost` block of a ledger entry: what the run used, or why that is unknown. */
type Cost =
  | { source: "unavailable"; reason: string; total_tokens: null; usd: null }
  | {
      source: "claude-code transcript";
      scope: string;
      excludes: string;
      subagents: number;
      models: Record<string, ModelTotals>;
      total_tokens: number;
      usd: number | null;
    };

/** `signature` block of a ledger entry. `hash` is absent only while the entry is being hashed. */
interface Signature {
  signer: string;
  prev: string;
  hash?: string;
}

/** One ledger line. The key order is part of the hash, so build entries in this order. */
interface LedgerEntry {
  time: string;
  event: LedgerEvent;
  cost: Cost;
  signature: Signature;
}

/**
 * Where a record's count starts. `skill`: the later of the skill's latest start in the transcript
 * and `floor` (the session's previous ledger line, null when none).
 * `fixed`: `start` (null counts the whole session), described by `scope`.
 */
type Window = { mode: "skill"; floor: string | null } | { mode: "fixed"; start: string | null; scope: string };

/** The later of two ISO times; null only when both are null. */
function laterOf(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return a > b ? a : b;
}

/** Result of a chain check. `brokenAt` is the 1-based number of the first bad line. */
interface VerifyResult {
  lines: number;
  brokenAt: number | null;
}

/**
 * Parses `--name value` pairs that follow the subcommand. Throws on a name the subcommand
 * does not accept (a mistyped `--ledger` must not fall back to the real ledger) or a missing value.
 */
function parseOptions(argv: string[], accepted: string[]): Map<string, string> {
  const options = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index];
    const value = argv[index + 1];
    const key = name.startsWith("--") ? name.slice(2) : "";
    if (!accepted.includes(key)) throw new Error(`unknown option: ${name}`);
    if (value === undefined) throw new Error(`missing value for ${name}`);
    options.set(key, value);
  }
  return options;
}

/** Returns an option that must be present. Throws when it is missing or empty. */
function required(options: Map<string, string>, name: string): string {
  const value = options.get(name);
  if (!value) throw new Error(`missing --${name}`);
  return value;
}

/** Claude Code's configuration directory. */
function configDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** Who signs an entry: OS user and host name. */
function signer(): string {
  return `${userInfo().username}@${hostname()}`;
}

/** Finds a session's transcript, `<config>/projects/<project>/<session>.jsonl`. Null when no project holds it. */
function findTranscript(sessionId: string): string | null {
  const projects = join(configDir(), "projects");
  if (!existsSync(projects)) return null;
  for (const project of readdirSync(projects)) {
    const candidate = join(projects, project, `${sessionId}.jsonl`);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** Lists the transcripts of the subagents a session spawned: `<session>/subagents/agent-*.jsonl`. */
function subagentTranscripts(transcriptPath: string): string[] {
  const directory = join(transcriptPath.replace(/\.jsonl$/, ""), "subagents");
  if (!existsSync(directory)) return [];
  const files: string[] = [];
  for (const name of readdirSync(directory)) {
    if (name.startsWith("agent-") && name.endsWith(".jsonl")) files.push(join(directory, name));
  }
  return files;
}

/** Reads a transcript, skipping a line that does not parse (the line being written right now). */
function readTranscript(path: string): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line) as TranscriptRow);
    } catch {
      // A partial last line is expected while the session is live.
    }
  }
  return rows;
}

/** Flattens a transcript message's content to plain text. */
function textOf(content: string | ContentBlock[] | undefined): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let text = "";
  for (const block of content) {
    if (typeof block?.text === "string") text += block.text;
  }
  return text;
}

/** Tells whether a transcript row starts a run of the skill: the user's slash command, or a Skill tool call. */
function startsSkill(row: TranscriptRow, skill: string): boolean {
  const content = row.message?.content;
  if (row.type === "user") return textOf(content).includes(`<command-name>/${skill}</command-name>`);
  if (row.type !== "assistant" || !Array.isArray(content)) return false;
  for (const block of content) {
    const called = block?.type === "tool_use" && block.name === "Skill" ? String(block.input?.skill ?? "") : "";
    if (called === skill || called.endsWith(`:${skill}`)) return true;
  }
  return false;
}

/** Finds when the skill last started in a transcript. Null when the transcript shows no start. */
function latestStart(rows: TranscriptRow[], skill: string): string | null {
  let start: string | null = null;
  for (const row of rows) {
    if (typeof row.timestamp === "string" && startsSkill(row, skill)) start = row.timestamp;
  }
  return start;
}

/**
 * Reads the token counts of one message. Some transcript lines carry zeros at the top
 * level and the real numbers under `iterations`, so `iterations` wins when present.
 */
function tokensOf(usage: RawUsage | undefined): Tokens {
  const parts = usage?.iterations && usage.iterations.length > 0 ? usage.iterations : [usage ?? {}];
  const tokens: Tokens = { input: 0, output: 0, cache_read: 0, cache_write: 0 };
  for (const part of parts) {
    tokens.input += part.input_tokens ?? 0;
    tokens.output += part.output_tokens ?? 0;
    tokens.cache_read += part.cache_read_input_tokens ?? 0;
    tokens.cache_write += part.cache_creation_input_tokens ?? 0;
  }
  return tokens;
}

/** Sums token usage per model. A message spans several transcript lines; it is counted once. */
class TokenTally {
  /** Message id to its usage. */
  #messages = new Map<string, { model: string; tokens: Tokens }>();

  /**
   * Adds the assistant messages of one transcript and returns how many were new.
   * Rows older than `since` (ISO time) are left out; null counts every row.
   */
  add(rows: TranscriptRow[], since: string | null): number {
    const before = this.#messages.size;
    for (const row of rows) {
      const message = row.message;
      if (row.type !== "assistant" || !message?.id || message.model === SYNTHETIC_MODEL) continue;
      if (since && (row.timestamp ?? "") < since) continue;
      const tokens = tokensOf(message.usage);
      const known = this.#messages.get(message.id);
      if (!known || tokens.output > known.tokens.output) {
        this.#messages.set(message.id, { model: message.model ?? "unknown", tokens });
      }
    }
    return this.#messages.size - before;
  }

  /** Messages counted so far. */
  get size(): number {
    return this.#messages.size;
  }

  /** Totals per model id. */
  byModel(): Record<string, ModelTotals> {
    const models: Record<string, ModelTotals> = {};
    for (const { model, tokens } of this.#messages.values()) {
      const sum = (models[model] ??= { input: 0, output: 0, cache_read: 0, cache_write: 0, messages: 0 });
      sum.input += tokens.input;
      sum.output += tokens.output;
      sum.cache_read += tokens.cache_read;
      sum.cache_write += tokens.cache_write;
      sum.messages += 1;
    }
    return models;
  }
}

/** Price table: model id to USD per million tokens. A hand-written file can lack a model or a field. */
type PriceTable = Record<string, Partial<Tokens> | undefined>;

/**
 * Reads the local price table, UTF-8 with or without a byte-order mark.
 * Null when there is no file. A file that is not a JSON object is also null, with a note
 * on stderr: a bad price table must not stop the token counts from being recorded.
 */
function readPrices(pricesPath: string): PriceTable | null {
  if (!existsSync(pricesPath)) return null;
  try {
    const table: unknown = JSON.parse(readFileSync(pricesPath, "utf8").replace(/^\uFEFF/, ""));
    if (table !== null && typeof table === "object") return table as PriceTable;
  } catch {
    // Reported below, together with JSON that is not an object.
  }
  console.error(`usage-ledger: price table ignored (not a UTF-8 JSON object): ${pricesPath}`);
  return null;
}

/**
 * Converts token counts to US dollars with the price table, when one exists.
 * Table shape: `{ "<model id>": { "input": n, "output": n, "cache_read": n, "cache_write": n } }`.
 * Null when the table is missing or lacks a model or a price field: a price is never guessed.
 */
function priceUsd(models: Record<string, Tokens>, pricesPath: string): number | null {
  const table = readPrices(pricesPath);
  if (!table) return null;
  let microUsd = 0;
  for (const [model, tokens] of Object.entries(models)) {
    const price = table[model];
    if (!price) return null;
    // A missing field makes the sum NaN, which the last line turns into null.
    microUsd += tokens.input * (price.input ?? NaN) + tokens.output * (price.output ?? NaN);
    microUsd += tokens.cache_read * (price.cache_read ?? NaN) + tokens.cache_write * (price.cache_write ?? NaN);
  }
  const usd = Math.round(microUsd / 100) / 10000;
  return Number.isFinite(usd) ? usd : null;
}

/** Builds the `cost` block of one skill run from the session's transcripts, counted from `window`. */
function costOf(sessionId: string, skill: string, window: Window, pricesPath: string): Cost {
  const transcript = findTranscript(sessionId);
  if (!transcript) {
    return { source: "unavailable", reason: "session transcript not found", total_tokens: null, usd: null };
  }
  const rows = readTranscript(transcript);
  const start = window.mode === "skill" ? laterOf(latestStart(rows, skill), window.floor) : window.start;
  const skillScope = start ? `since ${start}` : "whole session (skill start not found)";
  const tally = new TokenTally();
  tally.add(rows, start);
  let subagents = 0;
  for (const file of subagentTranscripts(transcript)) {
    if (tally.add(readTranscript(file), start) > 0) subagents += 1;
  }
  if (tally.size === 0) {
    return { source: "unavailable", reason: "no usage rows in transcript", total_tokens: null, usd: null };
  }
  const models = tally.byModel();
  let total = 0;
  for (const tokens of Object.values(models)) {
    total += tokens.input + tokens.output + tokens.cache_read + tokens.cache_write;
  }
  return {
    source: "claude-code transcript",
    scope: window.mode === "skill" ? skillScope : window.scope,
    excludes: "usually the message that runs this command",
    subagents,
    models,
    total_tokens: total,
    usd: priceUsd(models, pricesPath),
  };
}

/** Splits ledger text into its non-empty lines. */
function nonEmptyLines(text: string): string[] {
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    if (line.trim()) lines.push(line);
  }
  return lines;
}

/**
 * Append-only JSON Lines ledger. Each line holds the hash of the line before it, so `verify`
 * shows an edited line and a line removed from the start or the middle. Nothing anchors the
 * end: lines removed from the end, or a deleted file, still verify.
 */
class Ledger {
  /** The ledger file; created with its directory on first append. */
  #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** Hashes an entry: SHA-256 (hex) over its JSON text without `signature.hash`. */
  static hashOf(entry: LedgerEntry): string {
    const { hash: _stored, ...signature } = entry.signature;
    return createHash("sha256").update(JSON.stringify({ ...entry, signature })).digest("hex");
  }

  /** The ledger file's text; empty when the file does not exist yet. */
  #text(): string {
    return existsSync(this.#path) ? readFileSync(this.#path, "utf8") : "";
  }

  /** Appends one entry, linked to the last line, and returns its hash. Throws when the last line is not a ledger entry. */
  append(time: string, event: LedgerEvent, cost: Cost): string {
    const text = this.#text();
    const last = nonEmptyLines(text).at(-1);
    const prev = last === undefined ? GENESIS : (JSON.parse(last) as Partial<LedgerEntry> | null)?.signature?.hash;
    if (!prev) throw new Error("last ledger line has no hash; run verify");
    const entry: LedgerEntry = { time, event, cost, signature: { signer: signer(), prev } };
    const hash = Ledger.hashOf(entry);
    entry.signature.hash = hash;
    // A ledger edited by hand can end without a line break; the new entry still starts its own line.
    const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
    mkdirSync(dirname(this.#path), { recursive: true });
    appendFileSync(this.#path, `${lineBreak}${JSON.stringify(entry)}\n`);
    return hash;
  }

  /** Time of the session's last ledger line; null when it has none. A line that is not JSON is skipped (verify reports it). */
  lastTime(session: string): string | null {
    let time: string | null = null;
    for (const line of nonEmptyLines(this.#text())) {
      let entry: LedgerEntry | null = null;
      try {
        entry = JSON.parse(line) as LedgerEntry;
      } catch {
        continue;
      }
      if (entry?.event?.session === session) time = entry.time;
    }
    return time;
  }

  /** Checks every line's own hash and its link to the line before. */
  verify(): VerifyResult {
    let prev = GENESIS;
    let count = 0;
    for (const line of nonEmptyLines(this.#text())) {
      count += 1;
      let entry: LedgerEntry | null = null;
      try {
        entry = JSON.parse(line) as LedgerEntry | null;
      } catch {
        return { lines: count, brokenAt: count };
      }
      const signature = entry?.signature;
      if (!entry || !signature?.hash || signature.prev !== prev || signature.hash !== Ledger.hashOf(entry)) {
        return { lines: count, brokenAt: count };
      }
      prev = signature.hash;
    }
    return { lines: count, brokenAt: null };
  }
}

/** A `--since` time in UTC ISO form, the form of transcript times, so that the two compare as text. Throws when it is not a time. */
function utcIso(value: string): string {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) throw new Error(`--since is not a time: ${value}`);
  return time.toISOString();
}

/** Resolves `--since`: absent, `last`, or an ISO time. */
function windowOf(since: string | undefined, session: string, ledger: Ledger): Window {
  if (since === undefined) return { mode: "skill", floor: ledger.lastTime(session) };
  if (since !== SINCE_LAST) {
    const start = utcIso(since);
    return { mode: "fixed", start, scope: `since ${start}` };
  }
  const start = ledger.lastTime(session);
  const scope = start ? `since previous ledger record ${start}` : "whole session (no earlier ledger record)";
  return { mode: "fixed", start, scope };
}

/** `record`: appends one line for a skill run and prints a one-line result. */
function record(options: Map<string, string>): void {
  const skill = required(options, "skill").replace(EVENT_UNSAFE, "_");
  const session = required(options, "session").replace(SESSION_UNSAFE, "_");
  const summary = required(options, "event").replace(EVENT_UNSAFE, "_").slice(0, 200);
  const ledgerPath = options.get("ledger") ?? join(configDir(), "usage-ledger.jsonl");
  // A permission rule lets `record` run without a prompt, so it must not append to an arbitrary file.
  if (!ledgerPath.endsWith(".jsonl")) throw new Error("--ledger must name a .jsonl file");
  const pricesPath = options.get("prices") ?? join(configDir(), "usage-ledger.prices.json");
  const ledger = new Ledger(ledgerPath);
  const cost = costOf(session, skill, windowOf(options.get("since"), session, ledger), pricesPath);
  const event: LedgerEvent = { skill, summary, session, cwd: process.cwd() };
  const hash = ledger.append(new Date().toISOString(), event, cost);
  const tokens = cost.source === "unavailable" ? `tokens unknown (${cost.reason})` : `${cost.total_tokens} tokens`;
  const usd = cost.usd === null ? "" : ` · $${cost.usd}`;
  console.log(`written · ${tokens}${usd} · ${ledgerPath} · ${hash.slice(0, 12)}`);
}

/** `verify`: checks the hash chain and prints the result; exit code 1 when it is broken. */
function verify(options: Map<string, string>): void {
  const ledgerPath = options.get("ledger") ?? join(configDir(), "usage-ledger.jsonl");
  const result = new Ledger(ledgerPath).verify();
  if (result.brokenAt === null) {
    console.log(`ok · ${result.lines} lines · ${ledgerPath}`);
    return;
  }
  console.log(`BROKEN at line ${result.brokenAt} · ${ledgerPath}`);
  process.exitCode = 1;
}

/** Entry point: dispatches the subcommand. */
function main(): void {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "record") record(parseOptions(rest, RECORD_OPTIONS));
  else if (command === "verify") verify(parseOptions(rest, VERIFY_OPTIONS));
  else throw new Error("usage: usage-ledger.ts record|verify [--option value ...]");
}

try {
  main();
} catch (error) {
  console.error(`usage-ledger: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
