# Agent configuration

Rules, skills and settings for Claude Code. `~` below means the user home
directory; on Windows `~/.claude` is `%USERPROFILE%\.claude`.

| Repo path | Put it at | Notes |
|---|---|---|
| `AGENTS.md` | `~/.claude/AGENTS.md` | Rules needed in every session |
| (create on the target) | `~/.claude/CLAUDE.md` | One line: `@AGENTS.md`. Claude Code does not load a user-level `AGENTS.md` by itself |
| `rules/*.md` | `~/.claude/rules/` | Code-style rules. Their `paths` frontmatter loads them only when a matching source file is read or edited |
| `skills/conventional-commits` | `~/.claude/skills/` | Commit message skill |
| `settings.permissions.json` | merge into `~/.claude/settings.json` | Technical enforcement for the Safety rules |

## Notes

- **Usage ledger.** Every `/review-full` run appends one line to
  `~/.claude/usage-ledger.jsonl` (under `CLAUDE_CONFIG_DIR` when that is set):
  time, event, cost (token counts per model, read from the session transcript
  and its subagents) and signature (signer `user@host` plus a SHA-256 chain
  hash). The count stops before the message that runs the script, so that
  message and the final one are missing. The file is local and is not part of
  this repo. Check the chain with
  `bun ~/.claude/skills/review-full/scripts/usage-ledger.ts verify` (`node` 24
  or later works too). The script knows no prices: to get a dollar figure,
  create `~/.claude/usage-ledger.prices.json` (UTF-8) as
  `{"<model id>": {"input": n, "output": n, "cache_read": n, "cache_write": n}}`
  in USD per million tokens. The hash chain shows an edited line and a line
  removed from the start or the middle. It does not show lines removed from
  the end, a deleted file, or a rewrite of the whole file.
- **RTK.** `AGENTS.md` ends with `@RTK.md`. A relative import resolves from the
  file that contains it, so it expects `~/.claude/RTK.md`, which `rtk init -g`
  creates. Keep only one `@RTK.md` import: if `rtk init` also added one to
  `CLAUDE.md`, remove one of the two.
- **caveman, RTK, graphify.** Each is installed on the target machine with its
  own installer and activates through its own hook or skill. `AGENTS.md` does
  not repeat their usage rules. If caveman does not activate by itself at
  session start, restore the Session Startup rule from git history.
- **Mainline hook.** The hook is not in this repo. The text that described its
  test switch was removed from `AGENTS.md`; it belongs to the context the hook
  injects.
- **Permissions.** `deny` blocks `--no-verify` on git commands. `ask` prompts
  before a force push, `git reset --hard` and a recursive delete. The
  `PowerShell(...)` rules mirror the `Bash(...)` rules because a Bash rule does
  not cover the PowerShell tool. Pattern rules are best effort, not a security
  boundary; the Safety rules in `AGENTS.md` still apply. The `deny` rule also
  blocks a commit whose inline message text contains `--no-verify`; pass such
  a message with `git commit -F <file>`.
- **Codex.** Codex reads `~/.codex/AGENTS.md` as plain text, up to 32 KiB. It
  does not process `@` imports and does not read `~/.claude/rules/`.
