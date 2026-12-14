#!/usr/bin/env bun
// Usage ledger for agent skills.
// Appends one JSON line per skill run: time, event, cost (token counts read from the
// Claude Code session transcript), timing (start, end, elapsed and blocked time, the
// blocks themselves, an optional estimate) and signature (signer plus a SHA-256 hash chain).
// Runs on Bun, on Windows, macOS and Linux. A Node version that runs TypeScript
// directly also works: the file uses only syntax that type stripping can erase.
//   usage-ledger.ts record --skill <name> --session <id> --event "<text>"
//                          [--since <ISO time>|last|first] [--estimate <minutes>]
//                          [--ledger <path>] [--prices <path>]
// `record` never fails. The skills run it as a silent last step and neither retry nor report it,
// so a run that cannot be recorded (a bad option, a `--session` left as an unexpanded `${...}`,
// a ledger that cannot be written) prints one `skipped: <reason>` line and exits 0.
// The run starts at the skill's latest start in the transcript after the session's previous ledger
// line of the same skill (the whole session when it has none); with `--since first`, at its first
// such start, for a skill whose one task can call it more than once.
// --since sets where the count starts. Default and `first`: the run's start or the session's
// previous ledger line of any skill, whichever is later (that line when the run's start is not
// found; the whole session when neither is). `last`: the session's previous ledger line, or the
// whole session when it has none. Either way, records of one session never count a message twice.
// Rows a forked session copied from its parent, its subagents' included, carry the parent's
// session id and are not read.
// Timing starts at the run's start, so a ledger line of another skill in between does not cut the
// run short; without one it starts at the same skill's previous ledger line, else where the count starts.
// --estimate is the run's expected length in minutes without blocks, stated before the work began:
// compare it with active_s.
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

/** Characters that show a `--session` value was never expanded, as in a literal `${CLAUDE_SESSION_ID}`. */
const SESSION_UNEXPANDED = /[${}]/;

/**
 * Model id on the rows Claude Code writes itself (after an interrupt, or an API or usage-limit error).
 * They carry no usage and are not counted; for timing they end the turn.
 */
const SYNTHETIC_MODEL = "<synthetic>";

/** `--since` value that starts the count at the session's previous ledger line. */
const SINCE_LAST = "last";

/** `--since` value that starts the count and the timing at the skill's first start, not its latest. */
const SINCE_FIRST = "first";

/** Which start of the skill a window takes when the skill started more than once after its floor. */
type StartPick = "first" | "latest";

/** Option names `record` accepts. */
const RECORD_OPTIONS = ["skill", "session", "event", "since", "estimate", "ledger", "prices"];

/** `--estimate`: whole minutes, 1 to 99999. */
const ESTIMATE = /^[1-9][0-9]{0,4}$/;

/** Most blocks kept in one entry, in time order; the rest are only counted in `blocks_omitted`. */
const BLOCK_LIMIT = 100;

/** Longest kept `detail` of a block. */
const DETAIL_LIMIT = 60;

/** Start of the text Claude Code writes when the user stops a turn. */
const INTERRUPT_TEXT = "[Request interrupted";

/**
 * `turnOrigin` of a user row the user sent: `human` typed in the session, `sdk` sent through the SDK.
 * The other origins (`task_notification`, `peer` a subagent's hand-back, `host_synthetic`) come from
 * the run's own background work, so the time before them is no wait for the user.
 */
const USER_ORIGINS = ["human", "sdk"];

/** Start of a background task's notification text: in a transcript without `turnOrigin`, such a row is not from the user. */
const TASK_NOTIFICATION_TEXT = "<task-notification>";

/**
 * Kinds of block, each a time the run could not go on by itself:
 * `user-wait` the turn ended or was stopped and the run waited for the user's next message (`detail`: its `turnOrigin`);
 * `ask-user` a question to the user was open; `permission-prompt` a tool call waited for the
 * user's approval (from the call to its result: the transcript holds no time of the approval, so the
 * approved call's own run time is inside); `denied` a tool call was refused by the user, a rule, a hook or a classifier;
 * `interrupt` the user stopped a turn (an instant); `usage-limit` the usage limit held the session.
 */
type BlockEvent = "user-wait" | "ask-user" | "permission-prompt" | "denied" | "interrupt" | "usage-limit";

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
  /** Id of a `tool_use` block. */
  id?: string;
  /** On a `tool_result` block: the `tool_use` it answers. */
  tool_use_id?: string;
}

/** One line of a Claude Code session transcript: only the fields this script reads. The format is not documented. */
interface TranscriptRow {
  type?: string;
  timestamp?: string;
  /** The session that wrote the row: a forked session's transcript starts with its parent's rows, under the parent's id. */
  sessionId?: string;
  /** On a user row that starts a turn: who sent it (`human`, `peer`, ...). */
  turnOrigin?: string;
  /** True on a user row of text Claude Code added itself. */
  isMeta?: boolean;
  /** True on the user row that holds a compaction summary. */
  isCompactSummary?: boolean;
  /** On a user row: `wrap_up` when the usage limit stops the session, `release` when it lifts. */
  usageLimitNote?: string;
  /** On a tool-result row: why the call was refused. */
  toolDenialKind?: string;
  /**
   * On a tool-result row: who allowed or refused the call. `source` starts with `user` when the user
   * answered a prompt, or saved the rule that allowed the call (`reasonType` `rule`, no prompt shown).
   */
  permissionDecision?: { decision?: string; source?: string; reasonType?: string };
  message?: {
    id?: string;
    model?: string;
    usage?: RawUsage;
    stop_reason?: string;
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

/** One block of a run: when it began (`at`), when it ended (`until`), its length in seconds, its kind and a short detail. */
interface Block {
  at: string;
  until: string;
  s: number;
  event: BlockEvent;
  detail: string;
}

/**
 * `timing` block of a ledger entry: when the run started and ended, how long it took, how much of
 * that was blocked (the union of the blocks, so overlapping blocks count once), and the estimate
 * stated before the work, with the end it implied.
 */
type Timing =
  | { source: "unavailable"; reason: string; estimate_minutes: number | null }
  | {
      source: "claude-code transcript";
      scope: string;
      start: string;
      end: string;
      elapsed_s: number;
      blocked_s: number;
      active_s: number;
      estimate_minutes: number | null;
      estimated_end: string | null;
      blocks: Block[];
      blocks_omitted: number;
    };

/** `signature` block of a ledger entry. `hash` is absent only while the entry is being hashed. */
interface Signature {
  signer: string;
  prev: string;
  hash?: string;
}

/**
 * One ledger line. The key order is part of the hash, so build entries in this order.
 * Lines written before `timing` existed have no `timing` key and still verify.
 */
interface LedgerEntry {
  time: string;
  event: LedgerEvent;
  cost: Cost;
  timing?: Timing;
  signature: Signature;
}

/**
 * Where a record's count starts. `skill`: the run's start (the skill's start that `pick` names after
 * its own previous line) or `floor` (the session's previous ledger line, null when none), whichever is
 * later. `fixed`: `start` (null counts the whole session), described by `scope`.
 */
type Window = { mode: "skill"; floor: string | null; pick: StartPick } | { mode: "fixed"; start: string | null; scope: string };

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

/**
 * Keeps the rows `session` wrote, and message rows without a session id (older transcripts); drops the
 * rows a forked session copied from its parent, which carry the parent's id, and file-history rows without one.
 */
function ownRows(rows: TranscriptRow[], session: string): TranscriptRow[] {
  return rows.filter((row) => row.sessionId === session || (row.sessionId === undefined && (row.type === "user" || row.type === "assistant")));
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

/**
 * Finds when the skill started in a transcript after `floor` (an ISO time; null looks at the whole
 * transcript): its first or its latest start, as `pick` says. Null when the transcript shows no such start.
 */
function skillStart(rows: TranscriptRow[], skill: string, floor: string | null, pick: StartPick): string | null {
  let found: string | null = null;
  for (const row of rows) {
    const at = row.timestamp;
    if (typeof at !== "string" || (floor !== null && at <= floor) || !startsSkill(row, skill)) continue;
    if (found === null || (pick === "first" ? at < found : at > found)) found = at;
  }
  return found;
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

/** The later of two ISO times; null only when both are null. */
function laterOf(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  return a > b ? a : b;
}

/**
 * Where the count of `window` starts; null counts the whole session. In `skill` mode it is the run's
 * start (`runStart`) or the session's previous ledger line, whichever is later, so lines never overlap.
 */
function countStart(window: Window, runStart: string | null): string | null {
  return window.mode === "skill" ? laterOf(window.floor, runStart) : window.start;
}

/** Describes where the count starts, for `cost.scope`. */
function countScope(window: Window, start: string | null): string {
  if (window.mode === "fixed") return window.scope;
  return start ? `since ${start}` : "whole session (skill start not found)";
}

/**
 * Builds the `cost` block of one skill run from the session's transcript rows and its subagents'
 * transcripts, counted from `start`. `transcript` is null when the session's transcript was not found.
 */
function costOf(transcript: string | null, session: string, rows: TranscriptRow[], start: string | null, scope: string, pricesPath: string): Cost {
  if (!transcript) {
    return { source: "unavailable", reason: "session transcript not found", total_tokens: null, usd: null };
  }
  const tally = new TokenTally();
  tally.add(rows, start);
  let subagents = 0;
  for (const file of subagentTranscripts(transcript)) {
    if (tally.add(ownRows(readTranscript(file), session), start) > 0) subagents += 1;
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
    scope,
    excludes: "usually the message that runs this command",
    subagents,
    models,
    total_tokens: total,
    usd: priceUsd(models, pricesPath),
  };
}

/** Whole seconds from one ISO time to a later one; 0 when `until` is not later. */
function secondsBetween(at: string, until: string): number {
  return Math.max(0, Math.round((Date.parse(until) - Date.parse(at)) / 1000));
}

/** Orders blocks by start time. */
function byStart(a: Block, b: Block): number {
  if (a.at === b.at) return 0;
  return a.at < b.at ? -1 : 1;
}

/** Tells whether a message content holds a tool result. */
function hasToolResult(content: string | ContentBlock[] | undefined): boolean {
  if (!Array.isArray(content)) return false;
  for (const block of content) if (block?.type === "tool_result") return true;
  return false;
}

/**
 * Tells whether a user row starts a turn. A compaction summary never does: Claude Code writes it, at
 * times with a `turnOrigin`. Otherwise, in a transcript where `marked` (some row has `turnOrigin`),
 * only a row with `turnOrigin` does: a local command and its output have none. A transcript from a
 * version without that field falls back to any user row that is neither a tool result nor meta text.
 */
function startsTurn(row: TranscriptRow, marked: boolean): boolean {
  if (row.isCompactSummary === true) return false;
  if (marked) return typeof row.turnOrigin === "string";
  return row.isMeta !== true && !hasToolResult(row.message?.content);
}

/**
 * Tells whether a user row that starts a turn came from the user: its `turnOrigin` is one of
 * `USER_ORIGINS`, or, in a transcript without that field, its text is not a background task's notification.
 */
function fromUser(row: TranscriptRow): boolean {
  if (typeof row.turnOrigin === "string") return USER_ORIGINS.includes(row.turnOrigin);
  return !textOf(row.message?.content).startsWith(TASK_NOTIFICATION_TEXT);
}

/** Finds the blocks of a run in transcript rows, in one pass. */
class BlockScanner {
  /** True for a subagent's transcript: only its tool results (questions, prompts, refusals) are blocks. */
  #resultsOnly: boolean;
  /** Blocks found so far. */
  #blocks: Block[] = [];
  /** Open tool calls: `tool_use` id to when it was made and the tool's name. */
  #calls = new Map<string, { at: string; name: string }>();
  /** Time the run last stopped (a turn end, an interrupt, a synthetic row) not yet followed by a new turn; null inside a turn. */
  #turnEnd: string | null = null;
  /** Time `wrap_up` noted the usage limit; null when it does not hold. */
  #limitFrom: string | null = null;
  /** True when some row of the transcript has `turnOrigin`; see `startsTurn`. */
  #marked = false;

  /** `resultsOnly`: true for a subagent's transcript. */
  constructor(resultsOnly: boolean) {
    this.#resultsOnly = resultsOnly;
  }

  /** Scans the rows timed from `from` to `until` and returns the blocks, ordered by start. */
  scan(rows: TranscriptRow[], from: string, until: string): Block[] {
    this.#marked = rows.some((row) => typeof row.turnOrigin === "string");
    for (const row of rows) {
      const at = row.timestamp;
      if (typeof at !== "string" || at < from || at > until) continue;
      if (row.type === "assistant") this.#onAssistant(row, at);
      else if (row.type === "user") this.#onUser(row, at);
    }
    return this.#blocks.sort(byStart);
  }

  /**
   * An assistant row: notes a turn end, and the tool calls it makes. A row Claude Code wrote itself
   * (`SYNTHETIC_MODEL`) also ends the turn, but keeps an end already noted.
   */
  #onAssistant(row: TranscriptRow, at: string): void {
    if (row.message?.model === SYNTHETIC_MODEL) {
      if (this.#turnEnd === null) this.#turnEnd = at;
      return;
    }
    this.#turnEnd = row.message?.stop_reason === "end_turn" ? at : null;
    const content = row.message?.content;
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (block?.type === "tool_use" && typeof block.id === "string") this.#calls.set(block.id, { at, name: String(block.name ?? "") });
    }
  }

  /** A user row: its turn events (skipped in a subagent's transcript), then its tool results. */
  #onUser(row: TranscriptRow, at: string): void {
    if (!this.#resultsOnly) this.#onTurnEvents(row, at);
    const content = row.message?.content;
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (block?.type === "tool_result" && typeof block.tool_use_id === "string") this.#onResult(row, block.tool_use_id, at);
    }
  }

  /**
   * The turn events of a user row: closes the usage limit, and the wait for a new turn when the user
   * started it (a turn the run's own background work starts ends the wait without a block); notes an
   * interrupt, which starts a wait. The usage limit holds from `wrap_up` to `release`.
   */
  #onTurnEvents(row: TranscriptRow, at: string): void {
    if (row.usageLimitNote === "wrap_up" && this.#limitFrom === null) this.#limitFrom = at;
    if (row.usageLimitNote === "release" && this.#limitFrom !== null) {
      this.#add(this.#limitFrom, at, "usage-limit", "");
      this.#limitFrom = null;
    }
    if (startsTurn(row, this.#marked)) {
      if (this.#turnEnd !== null && fromUser(row)) this.#add(this.#turnEnd, at, "user-wait", row.turnOrigin ?? "");
      this.#turnEnd = null;
    }
    if (textOf(row.message?.content).startsWith(INTERRUPT_TEXT)) {
      this.#add(at, at, "interrupt", "");
      this.#turnEnd = at;
    }
  }

  /**
   * A tool result: a question to the user, a refused call, or a call the user had to approve is a block.
   * A call the user stopped with Esc while it ran (`toolDenialKind` `interrupted`) is not refused: the
   * interrupt row covers it. A call a rule the user saved earlier allowed (`reasonType` `rule`) showed no prompt.
   */
  #onResult(row: TranscriptRow, id: string, at: string): void {
    const call = this.#calls.get(id);
    if (!call) return;
    this.#calls.delete(id);
    const decision = row.permissionDecision;
    const refused = row.toolDenialKind !== "interrupted" && (Boolean(row.toolDenialKind) || decision?.decision === "reject");
    if (call.name === "AskUserQuestion") this.#add(call.at, at, "ask-user", "");
    else if (refused) {
      this.#add(call.at, at, "denied", `${call.name} ${row.toolDenialKind ?? decision?.reasonType ?? ""}`);
    } else if (decision?.source?.startsWith("user") && decision.reasonType !== "rule") {
      this.#add(call.at, at, "permission-prompt", call.name);
    }
  }

  /** Records one block; the detail keeps only characters that are safe in the ledger. */
  #add(at: string, until: string, event: BlockEvent, detail: string): void {
    const safe = detail.trim().replace(EVENT_UNSAFE, "_").slice(0, DETAIL_LIMIT);
    this.#blocks.push({ at, until, s: secondsBetween(at, until), event, detail: safe });
  }
}

/** Seconds covered by at least one block: overlapping blocks count once. */
function unionSeconds(blocks: readonly Block[]): number {
  let total = 0;
  let spanStart: string | null = null;
  let spanEnd = "";
  for (const block of [...blocks].sort(byStart)) {
    if (spanStart !== null && block.at <= spanEnd) {
      if (block.until > spanEnd) spanEnd = block.until;
      continue;
    }
    if (spanStart !== null) total += secondsBetween(spanStart, spanEnd);
    spanStart = block.at;
    spanEnd = block.until;
  }
  if (spanStart !== null) total += secondsBetween(spanStart, spanEnd);
  return total;
}

/** The first time in a transcript; null when no row has one. */
function firstTime(rows: TranscriptRow[]): string | null {
  for (const row of rows) if (typeof row.timestamp === "string") return row.timestamp;
  return null;
}

/**
 * Where timing starts, and how that was found: `runStart`, the run's start; else `sameSkillFloor`
 * (the session's previous ledger line of this skill); else `countFrom`, where the cost count
 * starts; else the transcript's first time. Null when the transcript has no time.
 */
function timingStart(rows: TranscriptRow[], skill: string, runStart: string | null, sameSkillFloor: string | null, countFrom: string | null): { start: string; scope: string } | null {
  if (runStart !== null) return { start: runStart, scope: `since skill start ${runStart}` };
  if (sameSkillFloor !== null) return { start: sameSkillFloor, scope: `since previous ${skill} ledger record ${sameSkillFloor}` };
  if (countFrom !== null) return { start: countFrom, scope: `since count start ${countFrom}` };
  const first = firstTime(rows);
  return first === null ? null : { start: first, scope: "whole session (skill start not found)" };
}

/**
 * Builds the `timing` block of one skill run: start, `end`, elapsed and blocked seconds, the
 * blocks, and the estimate with the end it implied. `transcript` is null when it was not found.
 * Blocks come from the session's rows, plus the questions, prompts and refusals in its subagents' transcripts.
 */
function timingOf(transcript: string | null, session: string, rows: TranscriptRow[], skill: string, runStart: string | null, sameSkillFloor: string | null, countFrom: string | null, end: string, estimate: number | null): Timing {
  if (transcript === null) return { source: "unavailable", reason: "session transcript not found", estimate_minutes: estimate };
  const from = timingStart(rows, skill, runStart, sameSkillFloor, countFrom);
  if (from === null) return { source: "unavailable", reason: "no times in transcript", estimate_minutes: estimate };
  const blocks = new BlockScanner(false).scan(rows, from.start, end);
  for (const file of subagentTranscripts(transcript)) {
    blocks.push(...new BlockScanner(true).scan(ownRows(readTranscript(file), session), from.start, end));
  }
  blocks.sort(byStart);
  const elapsed = secondsBetween(from.start, end);
  const blocked = Math.min(elapsed, unionSeconds(blocks));
  const kept = blocks.slice(0, BLOCK_LIMIT);
  return {
    source: "claude-code transcript",
    scope: from.scope,
    start: from.start,
    end,
    elapsed_s: elapsed,
    blocked_s: blocked,
    active_s: elapsed - blocked,
    estimate_minutes: estimate,
    estimated_end: estimate === null ? null : new Date(Date.parse(from.start) + estimate * 60_000).toISOString(),
    blocks: kept,
    blocks_omitted: blocks.length - kept.length,
  };
}

/** Reads `--estimate`: null when absent. Throws when it is not whole minutes from 1 to 99999. */
function estimateOf(value: string | undefined): number | null {
  if (value === undefined) return null;
  if (!ESTIMATE.test(value)) throw new Error("--estimate must be whole minutes, 1 to 99999");
  return Number(value);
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

  /** `path`: the ledger file. */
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
  append(time: string, event: LedgerEvent, cost: Cost, timing: Timing): string {
    const text = this.#text();
    const last = nonEmptyLines(text).at(-1);
    const prev = last === undefined ? GENESIS : (JSON.parse(last) as Partial<LedgerEntry> | null)?.signature?.hash;
    if (!prev) throw new Error("last ledger line has no hash; run verify");
    const entry: LedgerEntry = { time, event, cost, timing, signature: { signer: signer(), prev } };
    const hash = Ledger.hashOf(entry);
    entry.signature.hash = hash;
    // A ledger edited by hand can end without a line break; the new entry still starts its own line.
    const lineBreak = text === "" || text.endsWith("\n") ? "" : "\n";
    mkdirSync(dirname(this.#path), { recursive: true });
    appendFileSync(this.#path, `${lineBreak}${JSON.stringify(entry)}\n`);
    return hash;
  }

  /**
   * Time of the session's last ledger line, of `skill` only when it is given; null when there is none.
   * A line that is not JSON is skipped (verify reports it).
   */
  lastTime(session: string, skill?: string): string | null {
    let time: string | null = null;
    for (const line of nonEmptyLines(this.#text())) {
      let entry: LedgerEntry | null = null;
      try {
        entry = JSON.parse(line) as LedgerEntry;
      } catch {
        continue;
      }
      if (entry?.event?.session === session && (skill === undefined || entry.event.skill === skill)) time = entry.time;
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

/** Resolves `--since`: absent, `first`, `last`, or an ISO time. */
function windowOf(since: string | undefined, session: string, ledger: Ledger): Window {
  if (since === undefined) return { mode: "skill", floor: ledger.lastTime(session), pick: "latest" };
  if (since === SINCE_FIRST) return { mode: "skill", floor: ledger.lastTime(session), pick: "first" };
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
  const sessionArg = required(options, "session");
  // An unexpanded placeholder names no session: its line would carry no cost and no time.
  if (SESSION_UNEXPANDED.test(sessionArg)) throw new Error("--session was not expanded");
  const session = sessionArg.replace(SESSION_UNSAFE, "_");
  const summary = required(options, "event").replace(EVENT_UNSAFE, "_").slice(0, 200);
  const estimate = estimateOf(options.get("estimate"));
  const ledgerPath = options.get("ledger") ?? join(configDir(), "usage-ledger.jsonl");
  // A permission rule lets `record` run without a prompt, so it must not append to an arbitrary file.
  if (!ledgerPath.endsWith(".jsonl")) throw new Error("--ledger must name a .jsonl file");
  const pricesPath = options.get("prices") ?? join(configDir(), "usage-ledger.prices.json");
  const ledger = new Ledger(ledgerPath);
  const transcript = findTranscript(session);
  const rows = transcript ? ownRows(readTranscript(transcript), session) : [];
  const window = windowOf(options.get("since"), session, ledger);
  const sameSkillFloor = ledger.lastTime(session, skill);
  // The run starts at the skill's start after its own previous line, so a line of another skill in between does not move it.
  const runStart = skillStart(rows, skill, sameSkillFloor, window.mode === "skill" ? window.pick : "latest");
  const start = transcript ? countStart(window, runStart) : null;
  const cost = costOf(transcript, session, rows, start, countScope(window, start), pricesPath);
  const now = new Date().toISOString();
  const timing = timingOf(transcript, session, rows, skill, runStart, sameSkillFloor, start, now, estimate);
  const event: LedgerEvent = { skill, summary, session, cwd: process.cwd() };
  const hash = ledger.append(now, event, cost, timing);
  const tokens = cost.source === "unavailable" ? `tokens unknown (${cost.reason})` : `${cost.total_tokens} tokens`;
  const usd = cost.usd === null ? "" : ` · $${cost.usd}`;
  const time =
    timing.source === "unavailable"
      ? `time unknown (${timing.reason})`
      : `${Math.round(timing.elapsed_s / 60)} min elapsed, ${Math.round(timing.blocked_s / 60)} min blocked`;
  console.log(`written · ${tokens}${usd} · ${time} · ${ledgerPath} · ${hash.slice(0, 12)}`);
}

/** The text of a thrown value. */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * `record` as the skills run it: a run that cannot be recorded is skipped, not failed.
 * Prints one `skipped: <reason>` line and leaves the exit code at 0.
 */
function recordOrSkip(argv: string[]): void {
  try {
    record(parseOptions(argv, RECORD_OPTIONS));
  } catch (error) {
    console.log(`skipped: ${messageOf(error)}`);
  }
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
  if (command === "record") recordOrSkip(rest);
  else if (command === "verify") verify(parseOptions(rest, VERIFY_OPTIONS));
  else throw new Error("usage: usage-ledger.ts record|verify [--option value ...]");
}

try {
  main();
} catch (error) {
  console.error(`usage-ledger: ${messageOf(error)}`);
  process.exitCode = 1;
}
