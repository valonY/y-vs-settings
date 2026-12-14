#!/usr/bin/env bun
// Work digest for the kpi skill.
// Prints a text digest of what the user did in a time window, from two local sources: the
// Claude Code session transcripts under `<config>/projects`, and the git history of the
// repositories those transcripts know. It only reads: it writes no file.
// Runs on Bun, on Windows, macOS and Linux. A Node version that runs TypeScript directly also
// works: the file uses only syntax that type stripping can erase.
//   kpi-digest.ts [--days <n>] [--since <YYYY-MM-DD|ISO time>] [--until <YYYY-MM-DD|ISO time>]
//                 [--project <text>] [--session <id>] [--page <k>]
// --days: the window is the n x 24 hours before its end (default 1).
// --since: the window starts at that time instead; a bare date means local midnight.
// --until: the window ends at that time instead of now; a bare date means the end of that day.
// --project: only sessions whose working directory or edited files contain the text, and only
//   the repositories of directories that contain it.
// --session: only the session whose id starts with the text, with more text per turn and
//   without the commit lists.
// --page: which page to print (default 1). The digest is printed in pages of PAGE_BUDGET
//   characters. A page that is not the last one ends with the `--until` and `--page` values
//   that print the next page of the same window.
// Turn text is cut so that the digest aims at DIGEST_BUDGET characters; its `clip:` line says how.

import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createInterface } from "node:readline";

/** Option names the script accepts. */
const OPTIONS = ["days", "since", "until", "project", "session", "page"];

/** `--days` value when neither `--days` nor `--since` is given. */
const DEFAULT_DAYS = 1;

/** Largest `--days` value. */
const MAX_DAYS = 366;

/** Milliseconds in 24 hours. */
const DAY_MS = 86_400_000;

/** Characters of one page; the Bash tool cuts output above about 30000. */
const PAGE_BUDGET = 26_000;

/** Characters the whole digest aims at, just under three pages: turn text is cut to fit. Long commit and session lists can add pages. */
const DIGEST_BUDGET = 74_000;

/** Fewest characters the turn text gets, however long the commit and session lists are. */
const TURNS_FLOOR = 8000;

/** Smallest number of characters one turn (prompt, reply and their labels) takes. */
const TURN_MIN = 110;

/** Largest number of characters one turn takes: in the digest of a window, and with `--session`. */
const TURN_MAX = 1800;
const SESSION_TURN_MAX = 8000;

/** Characters of one turn that are labels and line breaks, not text. */
const TURN_OVERHEAD = 22;

/** Share of a turn's text that the prompt may take when the reply needs the rest. */
const PROMPT_SHARE = 0.35;

/** A turn's last text counts as a short closing note when the longest text of the turn is more than this many times as long. */
const SHORT_NOTE_RATIO = 2;

/** Commits listed per repository, newest first. */
const COMMITS_PER_REPO = 150;

/** Edited files listed per session. */
const FILES_PER_SESSION = 12;

/** Longest time one git command may take, in milliseconds. */
const GIT_TIMEOUT_MS = 20_000;

/** Tools whose input names a file that the session edited. */
const EDIT_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

/**
 * A file in the scratchpad Claude Code gives a session: a `scratchpad` directory below a `claude…`
 * directory of the system temp directory. Such a file is a working file, not a result, so it is not
 * listed as edited. Tested on a path with forward slashes.
 */
const SCRATCHPAD = /\/te?mp\/claude[^/]*\/(?:[^/]+\/)*scratchpad\//i;

/** Model id on the rows Claude Code writes itself (a usage-limit or API error notice): they are not replies. */
const SYNTHETIC_MODEL = "<synthetic>";

/** The slash command of this skill. Its turns are left out, so that one report does not feed the next. */
const OWN_COMMAND = "/kpi";

/** Printed in place of a prompt that lies before the window, or in the session this one continues. */
const PROMPT_EARLIER = "(asked earlier)";

/** Printed in place of a reply when the turn has no closing text in the window. */
const NO_REPLY = "(no closing text)";

/** Credential shapes that are replaced before any text is printed: the digest may be passed on. */
const SECRET =
  /-----BEGIN[A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END[A-Z ]*PRIVATE KEY-----|$)|\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g;

/** A slash command in a user row: its name, and its arguments. */
const COMMAND_NAME = /<command-name>([^<]*)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;

/**
 * Blocks the harness writes into a user row, around or in place of what the user typed.
 * They are removed; what is left is the prompt. A row that starts with another tag is the user's text.
 */
const HARNESS_BLOCK =
  /<(system-reminder|task-notification|side-sessions-event|local-command-stdout|local-command-stderr|local-command-caveat|bash-input|bash-stdout|bash-stderr)>[\s\S]*?<\/\1>/g;

/** Start of the notice the harness writes into a user row when the user stops a turn. */
const INTERRUPT_NOTICE = "[Request interrupted";

/** The time window of a digest. */
interface TimeWindow {
  since: Date;
  until: Date;
}

/** One block of a transcript message's content. */
interface ContentBlock {
  type?: string;
  text?: string;
  name?: string;
  input?: { file_path?: unknown; notebook_path?: unknown };
}

/** Content of a transcript message. */
type Content = string | ContentBlock[] | undefined;

/** One line of a Claude Code session transcript: only the fields this script reads. The format is not documented. */
interface TranscriptRow {
  type?: string;
  uuid?: string;
  timestamp?: string;
  cwd?: string;
  gitBranch?: string;
  isSidechain?: boolean;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  message?: { model?: string; content?: Content };
}

/** One exchange inside the window: what the user asked, and the text of the assistant's turn. */
interface Turn {
  /** UTC ISO time of the prompt, or of the reply when the prompt is not in this session's part of the window. */
  at: string;
  /** Empty when the prompt lies before the window, or in the session this one continues. */
  prompt: string;
  /** The last text of the turn; empty when the turn has no text in the window. */
  reply: string;
  /** The longest text of the turn: the result, when the last text is only a short closing note. */
  longest: string;
}

/** A git repository that a session worked in. */
interface Repository {
  /** Name of the main repository; a linked worktree carries the same name. */
  name: string;
  /** Root of the main worktree; of the worktree at `where` when the repository has no main one. */
  root: string;
  /** Directory the git commands run in: one that exists and lies in the repository. */
  where: string;
  /** One line per commit: local commit time, short hash, subject. Newest first, COMMITS_PER_REPO at most. */
  commits: string[];
  /** Number of the user's commits in the window; null until they are read. */
  total: number | null;
}

/** How turn text is cut to fit the output budget. */
interface Clip {
  /** Characters one turn may take. */
  perTurn: number;
  /** Turns shown per session: its first one and its latest ones. Infinity shows every turn. */
  turnsPerSession: number;
  /** True when a turn is cut or left out. */
  cuts: boolean;
}

/** A transcript file with the time it was created. */
interface TranscriptFile {
  file: string;
  created: number;
}

/**
 * Parses `--name value` pairs. Throws on a name the script does not accept or a missing value.
 */
function parseOptions(argv: string[], accepted: string[]): Map<string, string> {
  const options = new Map<string, string>();
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index];
    const value = argv[index + 1];
    const key = name.startsWith("--") ? name.slice(2) : "";
    if (!accepted.includes(key)) throw new Error(`unknown option: ${name}`);
    if (!value) throw new Error(`missing value for ${name}`);
    options.set(key, value);
  }
  return options;
}

/** Claude Code's configuration directory. */
function configDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** Two-digit form of a date or time field. */
function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** A time as local `YYYY-MM-DD HH:MM`. */
function localStamp(time: Date): string {
  const day = `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
  return `${day} ${pad(time.getHours())}:${pad(time.getMinutes())}`;
}

/** A time as local ISO 8601 with its UTC offset: `2026-12-06T14:05:00+08:00`. */
function localIso(time: Date): string {
  const minutes = -time.getTimezoneOffset();
  const size = Math.abs(minutes);
  const offset = `${minutes < 0 ? "-" : "+"}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
  return `${localStamp(time).replace(" ", "T")}:${pad(time.getSeconds())}${offset}`;
}

/**
 * Reads a `--since` or `--until` value. A bare date is local midnight: the start of that day,
 * or its end when `endOfDay` is set. Anything else is an ISO time. Throws on a value that is
 * not a time, and on a date the calendar does not have.
 */
function timeOf(name: string, value: string, endOfDay: boolean): Date {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!date) {
    const time = new Date(value);
    if (Number.isNaN(time.getTime())) throw new Error(`--${name} is not a date or a time: ${value}`);
    return time;
  }
  const [year, month, day] = [Number(date[1]), Number(date[2]), Number(date[3])];
  const start = new Date(year, month - 1, day);
  // The Date constructor turns 02-30 into 03-02: such a date is refused.
  if (start.getFullYear() !== year || start.getMonth() !== month - 1 || start.getDate() !== day) {
    throw new Error(`--${name} is not a date of the calendar: ${value}`);
  }
  return endOfDay ? new Date(year, month - 1, day + 1) : start;
}

/** Resolves the window: it ends at `--until` or now, and starts at `--since` or `--days` before its end. */
function windowOf(options: Map<string, string>): TimeWindow {
  const end = options.get("until");
  const until = end === undefined ? new Date() : timeOf("until", end, true);
  const days = options.get("days");
  const start = options.get("since");
  if (days !== undefined && start !== undefined) throw new Error("give --days or --since, not both");
  const count = Number(days ?? DEFAULT_DAYS);
  if (!Number.isInteger(count) || count < 1 || count > MAX_DAYS) {
    throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}: ${days}`);
  }
  const since = start === undefined ? new Date(until.getTime() - count * DAY_MS) : timeOf("since", start, false);
  if (since >= until) throw new Error(`the window is empty: it starts ${localIso(since)} and ends ${localIso(until)}`);
  return { since, until };
}

/** A path with forward slashes. Git prints them on Windows too, so that paths compare as text. */
function slashed(path: string): string {
  return path.replace(/\\/g, "/");
}

/** Tells whether `path` is `directory` or lies under it. Both have forward slashes. */
function isUnder(path: string, directory: string): boolean {
  return path === directory || path.startsWith(`${directory}/`);
}

/** A path with the home directory written as `~`, so that the digest does not carry the user name. */
function tildePath(path: string): string {
  const full = slashed(path);
  const home = slashed(homedir());
  return isUnder(full, home) ? `~${full.slice(home.length)}` : full;
}

/** Text as one line with credentials replaced. */
function squeeze(text: string): string {
  return text.replace(SECRET, "<REDACTED>").replace(/\s+/g, " ").trim();
}

/** Cuts text to `cap` characters and marks the cut. */
function clip(text: string, cap: number): string {
  return text.length <= cap ? text : `${text.slice(0, Math.max(0, cap - 1))}…`;
}

/** Cuts text to `cap` characters, keeping its start and its end: a reply gives the result first and what stays open last. */
function clipEnds(text: string, cap: number): string {
  if (text.length <= cap) return text;
  const tail = Math.floor(cap / 3);
  return `${text.slice(0, Math.max(0, cap - tail - 3))} … ${text.slice(text.length - tail)}`;
}

/** Joins the text blocks of a transcript message's content, one per line. */
function textOf(content: Content): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const texts: string[] = [];
  for (const block of content) {
    if (block?.type === "text" && typeof block.text === "string") texts.push(block.text);
  }
  return texts.join("\n");
}

/** Tells whether a message's content carries a tool result: such a user row is not a prompt. */
function hasToolResult(content: Content): boolean {
  if (!Array.isArray(content)) return false;
  for (const block of content) {
    if (block?.type === "tool_result") return true;
  }
  return false;
}

/**
 * The prompt a user row holds: the typed text without the blocks the harness added, or a slash
 * command as `/name arguments`. Null for a row the user did not type: a tool result, a
 * compaction summary, a task notification, command output, an interrupt notice.
 */
function promptOf(row: TranscriptRow): string | null {
  const content = row.message?.content;
  if (row.isMeta || row.isCompactSummary || hasToolResult(content)) return null;
  const typed = textOf(content).replace(HARNESS_BLOCK, "").trim();
  if (typed.startsWith("<command-")) {
    const name = COMMAND_NAME.exec(typed);
    return name ? `${name[1]} ${COMMAND_ARGS.exec(typed)?.[1] ?? ""}`.trim() : null;
  }
  return typed === "" || typed.startsWith(INTERRUPT_NOTICE) ? null : typed;
}

/**
 * The reply text of a turn: its last text. When that is only a short closing note (a status line
 * after the last tool call, a word after a background task ends), the longest text of the turn
 * comes first, so that the note does not hide the result.
 */
function replyOf(turn: Turn): string {
  if (turn.reply.length * SHORT_NOTE_RATIO >= turn.longest.length) return turn.reply;
  return `${turn.longest} … ${turn.reply}`;
}

/** What one session did inside the window. */
class Session {
  /** Session id: the transcript's file name without `.jsonl`. */
  readonly id: string;

  /** Turns inside the window, oldest first. */
  readonly turns: Turn[] = [];

  /** Working directories, branches and edited files seen in the window, in order of first use. */
  #cwds = new Set<string>();
  #branches = new Set<string>();
  #files = new Set<string>();

  /** UTC ISO times of the first and the last row in the window; empty when no row was added. */
  #first = "";
  #last = "";

  /** True while the open turn is a run of this skill: its text and its edits are left out. */
  #muted = false;

  constructor(id: string) {
    this.id = id;
  }

  /** Adds one user or assistant row of the main thread that lies inside the window. */
  add(row: TranscriptRow): void {
    const at = this.#touch(row);
    if (row.gitBranch) this.#branches.add(row.gitBranch);
    if (row.type === "user") this.#addPrompt(at, row);
    else if (row.message?.model !== SYNTHETIC_MODEL) this.#addReply(at, row.message?.content);
  }

  /** Adds an assistant row of one of the session's subagents that lies inside the window: its time, working directory and edits count, its text does not. */
  addSubagentRow(row: TranscriptRow): void {
    this.#touch(row);
    this.#addEdits(row.message?.content);
  }

  /** Widens the session's time span to the row's time, records its working directory, and returns the time. */
  #touch(row: TranscriptRow): string {
    const at = row.timestamp ?? "";
    if (!this.#first || at < this.#first) this.#first = at;
    if (at > this.#last) this.#last = at;
    if (row.cwd) this.#cwds.add(row.cwd);
    return at;
  }

  /** Opens a turn when the row holds a prompt. A run of this skill opens none and mutes what follows. */
  #addPrompt(at: string, row: TranscriptRow): void {
    const prompt = promptOf(row);
    if (prompt === null) return;
    this.#muted = prompt === OWN_COMMAND || prompt.startsWith(`${OWN_COMMAND} `);
    if (!this.#muted) this.turns.push({ at, prompt: squeeze(prompt), reply: "", longest: "" });
  }

  /** Records the files an assistant row edits, and its text as the latest reply of the open turn. Nothing of a muted turn counts. */
  #addReply(at: string, content: Content): void {
    if (this.#muted) return;
    this.#addEdits(content);
    const text = squeeze(textOf(content));
    if (!text) return;
    if (this.turns.length === 0) this.turns.push({ at, prompt: "", reply: "", longest: "" });
    const turn = this.turns[this.turns.length - 1];
    turn.reply = text;
    if (text.length > turn.longest.length) turn.longest = text;
  }

  /** Records the files that the edit tool calls of an assistant row name, except scratchpad files. */
  #addEdits(content: Content): void {
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (block?.type !== "tool_use" || !EDIT_TOOLS.includes(block.name ?? "")) continue;
      const file = block.input?.file_path ?? block.input?.notebook_path;
      if (typeof file === "string" && file && !SCRATCHPAD.test(slashed(file))) this.#files.add(file);
    }
  }

  /** True when the window holds no turn and no edit of this session. */
  get empty(): boolean {
    return this.turns.length === 0 && this.#files.size === 0;
  }

  /** UTC ISO time of the first row in the window. */
  get first(): string {
    return this.#first;
  }

  /** The first working directory seen in the window; empty when no row carried one. */
  get cwd(): string {
    return [...this.#cwds][0] ?? "";
  }

  /** Tells whether a working directory or an edited file contains `text` (lower case). */
  matches(text: string): boolean {
    for (const path of [...this.#cwds, ...this.#files]) {
      if (path.toLowerCase().includes(text)) return true;
    }
    return false;
  }

  /** Directories that may lie in a git repository: the working directories and those of the edited files. */
  directories(): string[] {
    const directories = new Set(this.#cwds);
    for (const file of this.#files) directories.add(dirname(file));
    return [...directories];
  }

  /** The session's lines above its turns: identity and time span under the name `project`, then the edited files. */
  head(project: string): string[] {
    const cwd = slashed(this.cwd);
    const span = `${localStamp(new Date(this.#first))} .. ${localStamp(new Date(this.#last))}`;
    const branches = [...this.#branches].join(", ") || "-";
    const lines = [
      `[${this.id.slice(0, 8)}] ${project} · ${tildePath(cwd)} · branch ${branches} · ${span} · ${this.turns.length} turns`,
    ];
    if (this.#files.size === 0) return lines;
    const files: string[] = [];
    for (const file of [...this.#files].slice(0, FILES_PER_SESSION)) {
      // A file under the working directory is named from there: the line stays short.
      const full = slashed(file);
      files.push(cwd && full.startsWith(`${cwd}/`) ? full.slice(cwd.length + 1) : tildePath(full));
    }
    const rest = this.#files.size - files.length;
    lines.push(`edited: ${files.join(", ")}${rest > 0 ? ` (+${rest} more)` : ""}`);
    return lines;
  }
}

/** The lines of a transcript, read as a stream: a transcript can be hundreds of megabytes. */
function linesOf(file: string): AsyncIterable<string> {
  return createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
}

/** Parses a transcript line. Null for a line that does not parse (the line being written right now). */
function parseRow(line: string): TranscriptRow | null {
  try {
    return JSON.parse(line) as TranscriptRow | null;
  } catch {
    return null;
  }
}

/** Tells whether a row lies inside the window. Transcript times are UTC ISO, so they compare as text. */
function inWindow(row: TranscriptRow | null, since: string, until: string): row is TranscriptRow {
  return typeof row?.timestamp === "string" && row.timestamp >= since && row.timestamp <= until;
}

/**
 * Lists the transcripts of the subagents a session started that changed since the window start:
 * `<session>/subagents/agent-*.jsonl`, sorted by name, since a directory listing has no fixed order
 * and the order decides which edited files and directories a session names first.
 */
function subagentTranscripts(transcript: string, since: Date): string[] {
  const directory = join(transcript.replace(/\.jsonl$/, ""), "subagents");
  if (!existsSync(directory)) return [];
  const files: string[] = [];
  for (const name of readdirSync(directory).sort()) {
    if (!name.startsWith("agent-") || !name.endsWith(".jsonl")) continue;
    const file = join(directory, name);
    if ((statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= since.getTime()) files.push(file);
  }
  return files;
}

/**
 * Reads one transcript and keeps the main thread's turns and edits that lie in the window.
 * A forked or resumed session starts with a copy of the earlier rows: a row whose `uuid` is in
 * `seen` was counted with another session and is left out.
 */
async function readSession(file: string, window: TimeWindow, seen: Set<string>): Promise<Session> {
  const session = new Session(basename(file, ".jsonl"));
  const since = window.since.toISOString();
  const until = window.until.toISOString();
  for await (const line of linesOf(file)) {
    // Most lines are other row kinds, some of them megabytes long: skip them without parsing.
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"')) continue;
    const row = parseRow(line);
    if (!inWindow(row, since, until) || row.isSidechain || (row.type !== "user" && row.type !== "assistant")) continue;
    if (row.uuid && seen.has(row.uuid)) continue;
    if (row.uuid) seen.add(row.uuid);
    session.add(row);
  }
  return session;
}

/** Adds to a session what its subagents edited inside the window. Their text is not read: the main thread reports their result. */
async function readSubagents(file: string, window: TimeWindow, session: Session): Promise<void> {
  const since = window.since.toISOString();
  const until = window.until.toISOString();
  for (const agent of subagentTranscripts(file, window.since)) {
    for await (const line of linesOf(agent)) {
      if (!line.includes('"tool_use"')) continue;
      const row = parseRow(line);
      if (inWindow(row, since, until) && row.type === "assistant") session.addSubagentRow(row);
    }
  }
}

/** Orders transcript files by creation, oldest first; files created at the same time by path, since a directory listing has no fixed order. */
function byCreation(a: TranscriptFile, b: TranscriptFile): number {
  if (a.created !== b.created) return a.created - b.created;
  return a.file < b.file ? -1 : 1;
}

/**
 * Lists the transcripts `<config>/projects/<project>/<session>.jsonl` changed since the window
 * start, oldest first by creation, so that rows a later session copied stay with the session
 * that wrote them. A file that vanishes meanwhile is skipped.
 */
function listTranscripts(since: Date): string[] {
  const projects = join(configDir(), "projects");
  if (!existsSync(projects)) return [];
  const files: TranscriptFile[] = [];
  for (const project of readdirSync(projects, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const directory = join(projects, project.name);
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(".jsonl")) continue;
      const file = join(directory, name);
      const stat = statSync(file, { throwIfNoEntry: false });
      // Some file systems record no creation time: the last change stands in for it.
      if (stat && stat.mtimeMs >= since.getTime()) files.push({ file, created: stat.birthtimeMs || stat.mtimeMs });
    }
  }
  files.sort(byCreation);
  const paths: string[] = [];
  for (const entry of files) paths.push(entry.file);
  return paths;
}

/** Orders sessions by their first row in the window. */
function byStart(a: Session, b: Session): number {
  if (a.first === b.first) return 0;
  return a.first < b.first ? -1 : 1;
}

/**
 * Reads the sessions that have turns or edits in the window and pass `--session` and `--project`,
 * oldest first. Every transcript of the window is read even with `--session`, so that copied
 * rows are left out the same way as in the digest of the whole window; subagent transcripts are
 * read only for the sessions that pass `--session`.
 */
async function readSessions(window: TimeWindow, options: Map<string, string>): Promise<Session[]> {
  const project = options.get("project")?.toLowerCase();
  const only = options.get("session");
  const sessions: Session[] = [];
  const seen = new Set<string>();
  for (const file of listTranscripts(window.since)) {
    const session = await readSession(file, window, seen);
    if (only && !session.id.startsWith(only)) continue;
    await readSubagents(file, window, session);
    if (session.empty || (project && !session.matches(project))) continue;
    sessions.push(session);
  }
  return sessions.sort(byStart);
}

/** Runs a read-only git command in a directory. Null when git fails: no repository there, no such revision, no git. */
function git(directory: string, args: string[]): string | null {
  try {
    const options = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: GIT_TIMEOUT_MS, windowsHide: true } as const;
    return execFileSync("git", ["-C", directory, ...args], options).trim();
  } catch {
    return null;
  }
}

/** The nearest directory that exists: the path itself or an ancestor. A removed worktree thus still leads to its repository. */
function existingDirectory(path: string): string {
  let directory = path;
  while (!existsSync(directory) && dirname(directory) !== directory) directory = dirname(directory);
  return directory;
}

/**
 * Tells whether a directory from `path` up to, but not including, the worktree root `root` holds
 * a `.git` entry: a nested clone, a submodule or a linked worktree starts there, so `path` may
 * belong to another repository than the root's. Both paths have forward slashes.
 */
function startsRepository(path: string, root: string): boolean {
  let directory = path;
  while (directory.length > root.length) {
    if (existsSync(`${directory}/.git`)) return true;
    directory = directory.slice(0, directory.lastIndexOf("/"));
  }
  return false;
}

/** Finds the repositories that directories lie in, and reads the user's commits inside the window. */
class GitHistory {
  /** ISO times the commits lie between. */
  #since: string;
  #until: string;

  /** Repositories by their common git directory, which linked worktrees share. */
  #byCommon = new Map<string, Repository>();

  /** Answers so far, by directory; null for a directory in no repository. */
  #byDirectory = new Map<string, Repository | null>();

  /** Worktree roots found so far (forward slashes): a directory under one needs no git call, unless a repository of its own starts in between. */
  #roots: { path: string; repository: Repository }[] = [];

  /** Repositories left out, with the reason. */
  readonly notes: string[] = [];

  constructor(window: TimeWindow) {
    this.#since = window.since.toISOString();
    this.#until = window.until.toISOString();
  }

  /** The repository that holds `directory`; null when it lies in none. */
  repositoryOf(directory: string): Repository | null {
    const known = this.#byDirectory.get(directory);
    if (known !== undefined) return known;
    const repository = this.#underRoot(slashed(directory)) ?? this.#locate(existingDirectory(directory));
    this.#byDirectory.set(directory, repository);
    return repository;
  }

  /** The repository of a worktree root that `path` lies under; null when no root found so far holds it. */
  #underRoot(path: string): Repository | null {
    for (const root of this.#roots) {
      if (isUnder(path, root.path) && !startsRepository(path, root.path)) return root.repository;
    }
    return null;
  }

  /** Asks git which repository holds the existing directory `where`. */
  #locate(where: string): Repository | null {
    const located = git(where, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--show-toplevel"]);
    const [common, top] = located?.split(/\r?\n/) ?? [];
    if (!common || !top) return null;
    let repository = this.#byCommon.get(common);
    if (!repository) {
      // `<root>/.git` is the common directory of an ordinary repository; anything else is a bare repository or a submodule.
      const ordinary = basename(common) === ".git";
      const root = ordinary ? dirname(common) : top;
      const name = ordinary ? basename(root) : basename(common).replace(/\.git$/, "");
      repository = { name, root, where, commits: [], total: null };
      this.#byCommon.set(common, repository);
    }
    this.#roots.push({ path: slashed(top), repository });
    return repository;
  }

  /** Revision arguments that select the user's commits inside the window: on the local and remote-tracking branches, and on HEAD when `head` is set. */
  #selection(email: string, head: boolean): string[] {
    return [
      "--branches",
      "--remotes",
      ...(head ? ["HEAD"] : []),
      "--fixed-strings",
      "--regexp-ignore-case",
      // In angle brackets, as the author line holds it: the bare address would also match a longer one that ends with it.
      `--author=<${email}>`,
      `--since=${this.#since}`,
      `--until=${this.#until}`,
      "--no-merges",
    ];
  }

  /** Reads the user's commits of a repository inside the window, once. The author is the repository's own `user.email`. */
  readCommits(repository: Repository): void {
    if (repository.total !== null) return;
    repository.total = 0;
    const email = git(repository.where, ["config", "user.email"]);
    if (!email) {
      this.notes.push(`${tildePath(repository.root)}: no user.email, so its commits cannot be told from other people's and are left out`);
      return;
    }
    // git filters by commit time, so the commit time is printed.
    const format = [`--max-count=${COMMITS_PER_REPO + 1}`, "--date=format-local:%Y-%m-%d %H:%M", "--pretty=format:%cd %h %s"];
    let selection = this.#selection(email, true);
    let log = git(repository.where, ["log", ...selection, ...format]);
    if (log === null) {
      // HEAD names no commit on a branch that has none yet: the log fails, and the branches alone are read.
      selection = this.#selection(email, false);
      log = git(repository.where, ["log", ...selection, ...format]);
    }
    if (log === null) {
      // A log over the branches alone prints nothing when there is no commit, so a failure here (a timeout, a damaged repository) is not "no commits".
      this.notes.push(`${tildePath(repository.root)}: git log failed or timed out, so its commits are missing from this digest`);
      return;
    }
    const commits = log ? log.split(/\r?\n/) : [];
    repository.commits = commits.slice(0, COMMITS_PER_REPO);
    repository.total = commits.length;
    if (commits.length > COMMITS_PER_REPO) {
      const counted = Number(git(repository.where, ["rev-list", "--count", ...selection]));
      if (counted > 0) repository.total = counted;
      else this.notes.push(`${tildePath(repository.root)}: its commits could not be counted; it has at least ${commits.length}`);
    }
  }

  /** Repositories that hold commits of the user in the window. */
  get repositories(): Repository[] {
    const repositories: Repository[] = [];
    for (const repository of this.#byCommon.values()) {
      if (repository.commits.length > 0) repositories.push(repository);
    }
    return repositories;
  }
}

/**
 * The most recently changed transcript of each project under `<config>/projects`, whatever its age.
 * They are sorted by path: a directory listing has no fixed order, and the order decides where a
 * repository stands in the commit lists and which of its checkouts stands for it.
 */
function latestTranscripts(): string[] {
  const projects = join(configDir(), "projects");
  if (!existsSync(projects)) return [];
  const files: string[] = [];
  for (const project of readdirSync(projects, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const directory = join(projects, project.name);
    let latest = "";
    let changed = 0;
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(".jsonl")) continue;
      const time = statSync(join(directory, name), { throwIfNoEntry: false })?.mtimeMs ?? 0;
      if (time > changed) {
        latest = join(directory, name);
        changed = time;
      }
    }
    if (latest) files.push(latest);
  }
  return files.sort();
}

/** The working directory of a transcript: the first `cwd` one of its rows carries. Null when no row has one. */
async function cwdOf(file: string): Promise<string | null> {
  const input = createReadStream(file, { encoding: "utf8" });
  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      const cwd = line.includes('"cwd":"') ? parseRow(line)?.cwd : undefined;
      if (cwd) return cwd;
    }
    return null;
  } finally {
    // The rest of the file is not needed.
    input.destroy();
  }
}

/**
 * Reads the user's commits of every repository the transcripts know: those the sessions of the
 * window worked in, and the working directory of each project's latest transcript, so that
 * commits made outside Claude Code in a repository used before are found too. With `--project`,
 * only the directories whose path contains the text count.
 */
async function readHistory(history: GitHistory, sessions: Session[], project: string | undefined): Promise<void> {
  const directories: string[] = [];
  for (const session of sessions) directories.push(...session.directories());
  for (const file of latestTranscripts()) {
    const cwd = await cwdOf(file);
    if (cwd) directories.push(cwd);
  }
  for (const directory of directories) {
    if (project && !directory.toLowerCase().includes(project)) continue;
    const repository = history.repositoryOf(directory);
    if (repository) history.readCommits(repository);
  }
}

/** The turns of a session that are printed: all of them, or the first one and the latest `limit - 1`. */
function shownTurns(turns: Turn[], limit: number): Turn[] {
  if (turns.length <= limit) return turns;
  return [turns[0], ...turns.slice(turns.length - (limit - 1))];
}

/** Sizes in characters of the turns that are printed when a session shows `limit` turns at most. */
function sizesOf(sessions: Session[], limit: number): number[] {
  const sizes: number[] = [];
  for (const session of sessions) {
    for (const turn of shownTurns(session.turns, limit)) sizes.push(turn.prompt.length + replyOf(turn).length + TURN_OVERHEAD);
  }
  return sizes;
}

/** Sum of the turn sizes when each is cut to `cap` characters. */
function clippedSum(sizes: number[], cap: number): number {
  let sum = 0;
  for (const size of sizes) sum += Math.min(size, cap);
  return sum;
}

/** The largest cap from TURN_MIN to `turnMax` that keeps the turns within `budget`; TURN_MIN when none does. Short turns leave their unused share to the long ones. */
function capOf(sizes: number[], budget: number, turnMax: number): number {
  let low = TURN_MIN;
  let high = turnMax;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (clippedSum(sizes, middle) <= budget) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Size of the longest turn; 0 when there is none. */
function longestOf(sizes: number[]): number {
  let longest = 0;
  for (const size of sizes) longest = Math.max(longest, size);
  return longest;
}

/** Decides how to cut the turns so that their text fits `budget` characters. */
function clipOf(sessions: Session[], budget: number, turnMax: number): Clip {
  const all = sizesOf(sessions, Number.POSITIVE_INFINITY);
  const perTurn = capOf(all, budget, turnMax);
  if (clippedSum(all, perTurn) <= budget) {
    return { perTurn, turnsPerSession: Number.POSITIVE_INFINITY, cuts: longestOf(all) > perTurn };
  }
  // Too many turns even at the smallest cap: each session keeps its first turn and its latest ones,
  // and the cap is set again for the turns that are left.
  const turnsPerSession = Math.max(2, Math.floor(budget / (TURN_MIN * Math.max(1, sessions.length))));
  return { perTurn: capOf(sizesOf(sessions, turnsPerSession), budget, turnMax), turnsPerSession, cuts: true };
}

/** The two lines of one turn, cut to `cap` characters together. */
function turnLines(turn: Turn, cap: number): string[] {
  const room = cap - TURN_OVERHEAD;
  const reply = replyOf(turn) || NO_REPLY;
  const promptRoom = Math.max(Math.floor(room * PROMPT_SHARE), room - reply.length);
  const prompt = clip(turn.prompt || PROMPT_EARLIER, promptRoom);
  return [`[${localStamp(new Date(turn.at)).slice(5)}] Q: ${prompt}`, `A: ${clipEnds(reply, room - prompt.length)}`];
}

/** The commit section: one block per repository. */
function commitLines(repositories: Repository[]): string[] {
  const lines: string[] = [];
  for (const repository of repositories) {
    const total = repository.total ?? 0;
    const listed = total > repository.commits.length ? `, the latest ${repository.commits.length} listed` : "";
    lines.push(`[${repository.name}] ${tildePath(repository.root)} · ${total} commits${listed}`, ...repository.commits);
  }
  return lines;
}

/** The `clip:` line: how the turns were cut and how to see more. */
function clipLine(cut: Clip): string {
  if (!cut.cuts) return "clip: no turn is cut.";
  const dropped = Number.isFinite(cut.turnsPerSession)
    ? `; a session with more than ${cut.turnsPerSession} turns shows its first one and its latest ${cut.turnsPerSession - 1}`
    : "";
  return `clip: a turn longer than ${cut.perTurn} characters is cut${dropped}. For more detail: --session <id>, --project <text>, or a shorter window.`;
}

/** Number of characters of the lines, with their line breaks. */
function lengthOf(lines: string[]): number {
  let length = 0;
  for (const line of lines) length += line.length + 1;
  return length;
}

/** Renders the digest as lines: header, commits, then each session with its turns. `single` is the `--session` form. */
function render(window: TimeWindow, sessions: Session[], history: GitHistory, single: boolean): string[] {
  const commits = commitLines(history.repositories);
  const heads: string[][] = [];
  let turns = 0;
  let commitCount = 0;
  for (const repository of history.repositories) commitCount += repository.total ?? 0;
  // Characters that are not turn text: the lists, plus an estimate for the header and the lines around each session.
  let fixed = lengthOf(commits) + lengthOf(history.notes) + 500;
  for (const session of sessions) {
    // A session is named after its repository, so that worktrees and subdirectories of one repository share a name.
    const head = session.head(history.repositoryOf(session.cwd)?.name ?? (basename(session.cwd) || "?"));
    heads.push(head);
    fixed += lengthOf(head) + 40;
    turns += session.turns.length;
  }
  const cut = clipOf(sessions, Math.max(TURNS_FLOOR, DIGEST_BUDGET - fixed), single ? SESSION_TURN_MAX : TURN_MAX);
  const lines = [
    `window: ${localIso(window.since)} .. ${localIso(window.until)}`,
    `sessions: ${sessions.length} · turns: ${turns} · repositories with commits: ${history.repositories.length} · commits: ${commitCount}`,
    clipLine(cut),
    "",
  ];
  if (single) {
    lines.push("== commits: left out with --session; the digest without it lists them");
  } else {
    lines.push(
      "== commits (of the repositories the session transcripts know; author: each repository's own user.email; local and remote-tracking branches and HEAD; merges left out)",
      ...(commits.length > 0 ? commits : ["(none)"]),
      ...history.notes,
    );
  }
  lines.push(
    "",
    `== sessions (Q: what the user asked, ${PROMPT_EARLIER} when the prompt lies before the window or in the session this one continues; A: the text that closed the assistant's turn, after the turn's longest text and " … " when it is only a short note; runs of ${OWN_COMMAND} are left out)`,
  );
  if (sessions.length === 0) lines.push("(none)");
  for (const [index, session] of sessions.entries()) {
    const shown = shownTurns(session.turns, cut.turnsPerSession);
    lines.push(...heads[index]);
    if (shown.length > 0) lines.push(...turnLines(shown[0], cut.perTurn));
    if (shown.length < session.turns.length) lines.push(`(${session.turns.length - shown.length} turns not shown)`);
    for (const turn of shown.slice(1)) lines.push(...turnLines(turn, cut.perTurn));
    lines.push("");
  }
  return lines;
}

/** Splits the digest into pages of at most PAGE_BUDGET characters, cutting only between lines. */
function pagesOf(lines: string[]): string[][] {
  const pages: string[][] = [[]];
  let length = 0;
  for (const line of lines) {
    if (length + line.length + 1 > PAGE_BUDGET && length > 0) {
      pages.push([]);
      length = 0;
    }
    pages[pages.length - 1].push(line);
    length += line.length + 1;
  }
  return pages;
}

/** Reads `--page`: a page number from 1 to `count`. Throws on anything else. */
function pageOf(value: string | undefined, count: number): number {
  const page = Number(value ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > count) throw new Error(`--page must be from 1 to ${count}: ${value}`);
  return page;
}

/** Entry point: reads the sessions, then the git history of the directories they used, and prints one page of the digest. */
async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2), OPTIONS);
  const window = windowOf(options);
  const sessions = await readSessions(window, options);
  const history = new GitHistory(window);
  const single = options.has("session");
  if (!single) await readHistory(history, sessions, options.get("project")?.toLowerCase());
  const pages = pagesOf(render(window, sessions, history, single));
  const page = pageOf(options.get("page"), pages.length);
  console.log(`kpi-digest 1 · page ${page} of ${pages.length}`);
  console.log(pages[page - 1].join("\n"));
  if (page < pages.length) {
    console.log(`next page: run the same command with --until ${window.until.toISOString()} --page ${page + 1}`);
  }
}

/** Reports a failure on stderr and sets exit code 1. */
function fail(error: unknown): void {
  console.error(`kpi-digest: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

main().catch(fail);
