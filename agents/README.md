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
