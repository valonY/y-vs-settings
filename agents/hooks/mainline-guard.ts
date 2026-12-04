import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

type HookEvent = {
  hook_event_name?: string;
  session_id?: unknown;
  turn_id?: unknown;
  prompt?: unknown;
  tool_name?: unknown;
  tool_input?: unknown;
};

type TurnState = { turn: string; allow: boolean };

// Session and prompt hooks repeat this rule; the tool hook enforces only test actions it recognizes.
const MAINLINE_RULE = '强制主线：只完成用户授权结果及其直接必要前提。主任务未完成禁止旁支功能、重构、测试开发和测试平台。测试服务业务，不能变成交付主线。禁止改名为 probe/smoke/audit、委派或修改 Hook 绕过。无授权旁支只记录并继续主任务。';

// The hook recognizes conventional test paths and commands, not arbitrary program behavior.
const TEST_PATH = /(?:^|[\\/])(?:tests?|__tests__|fixtures?|benchmarks?)[\\/]|(?:\.(?:test|spec)\.[^\\/]+$)|(?:^|[\\/])test_[^\\/]+$/i;
const SHELL_TOOL = /^(?:Bash|exec_command|shell|shell_command)$/;
const EDIT_TOOL = /^(?:apply_patch|Edit|Write)$/;
const TEST_COMMANDS = [
  // Direct test runners.
  /(?:^|[;&|\n]\s*|\s)(?:vitest|jest|pytest|playwright|mocha|nyc|c8)(?=\s|$)/,
  // Package and language tool test commands.
  /\b(?:bun|npm|pnpm|yarn|cargo|go|deno)\s+(?:[^;&|\n]*?\s)?(?:test(?::[\w-]+)?|bench|coverage)(?=\s|$)/,
  // Python and Node test entry points.
  /\b(?:python[\d.]*\s+-m\s+(?:unittest|pytest)|node\s+--test)\b/,
];

/** Read the event supplied by Codex on standard input. */
async function readEvent(): Promise<HookEvent> {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  return JSON.parse(raw) as HookEvent;
}

/** Accept only host-provided identifiers that can bind consent to one turn. */
function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** Keep state separate per session without exposing the session ID in its filename. */
function statePath(sessionId: string): string {
  const key = createHash('sha256').update(sessionId).digest('hex');
  return join(homedir(), '.codex', 'hooks', 'mainline-state', `${key}.json`);
}

/** Record only an explicit first-line opt-in for the current host turn. */
function saveTestPermission(event: HookEvent): void {
  if (!isId(event.session_id) || !isId(event.turn_id)) return;
  const lines = String(event.prompt ?? '').trim().split(/\r?\n/);
  const state: TurnState = {
    turn: event.turn_id,
    allow: lines[0] === '本轮允许必要测试' && !lines.includes('本轮禁止测试'),
  };
  const path = statePath(event.session_id);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
  renameSync(temporary, path);
}

/** Missing, unreadable, or older state never grants test permission. */
function hasTestPermission(event: HookEvent): boolean {
  if (!isId(event.session_id) || !isId(event.turn_id)) return false;
  try {
    const state = JSON.parse(readFileSync(statePath(event.session_id), 'utf8')) as Partial<TurnState>;
    return state.turn === event.turn_id && state.allow === true;
  } catch {
    return false;
  }
}

/** Match only the supported command and edit forms; arbitrary programs remain outside this hook's reach. */
function isTestAction(event: HookEvent): boolean {
  const input = event.tool_input;
  const fields = input !== null && typeof input === 'object' ? input as Record<string, unknown> : {};
  const command = typeof input === 'string' ? input : String(fields.command ?? fields.cmd ?? fields.patch ?? '');
  const tool = String(event.tool_name ?? '');

  if (SHELL_TOOL.test(tool)) return TEST_COMMANDS.some(pattern => pattern.test(command));
  if (!EDIT_TOOL.test(tool)) return false;

  const paths = [...command.matchAll(/^\*\*\* (?:Add|Update|Delete|Move to) (?:File: )?(.+)$/gm)]
    .map(match => match[1]);
  if (typeof fields.file_path === 'string') paths.push(fields.file_path);
  return paths.some(path => TEST_PATH.test(path));
}

/** Give the agent the mainline rule at session and prompt boundaries. */
function emitContext(eventName: string | undefined): void {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, additionalContext: MAINLINE_RULE } }));
}

/** Deny a recognized test action with the established user-facing reason. */
function denyTestAction(): void {
  console.log(JSON.stringify({ hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: 'MAINLINE_TEST_SCOPE_DENIED：当前轮没有用户明确测试授权。保留成果并继续业务主线，不换工具或改写命令绕过。仅用户可用独立一行“本轮允许必要测试”开启本轮必要测试；仍禁止旁支测试平台。',
  } }));
}

/** Route each Codex hook event under the existing test permission policy. */
async function main(): Promise<void> {
  const event = await readEvent();
  if (event.hook_event_name === 'UserPromptSubmit') {
    saveTestPermission(event);
    emitContext(event.hook_event_name);
    return;
  }
  if (event.hook_event_name !== 'PreToolUse') {
    emitContext(event.hook_event_name);
    return;
  }
  // TEMPORARILY DISABLED 2026-10-02 at the user's request: subagents cannot inherit the
  // parent turn's "本轮允许必要测试" grant, so test-action denial is paused for the long
  // unattended rpc M1/M2 run. Restore by reverting to mainline-guard.ts.bak-20261002.
  // if (isTestAction(event) && !hasTestPermission(event)) denyTestAction();
  // else console.log('{}');
  void isTestAction;
  void hasTestPermission;
  void denyTestAction;
  console.log('{}');
}

main().catch(() => {
  console.error('MAINLINE_GUARD_INPUT_ERROR: cannot evaluate hook input; do not bypass the guard.');
  process.exitCode = 2;
});
