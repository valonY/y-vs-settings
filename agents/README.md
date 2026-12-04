# Agent configuration

Shared rules and skills for Codex and Claude Code. `~` below means the user
home directory (`%USERPROFILE%` on Windows).

| Repo path | Copy to | Notes |
|---|---|---|
| `AGENTS.md` | `~/.codex/AGENTS.md` | All rules, read by Codex directly |
| `skills/conventional-commits` | `~/.codex/skills/` and `~/.claude/skills/` | Commit message skill |

`AGENTS.md` also expects RTK, caveman and graphify. They are installed on the
target machine with their own installers, so this repo does not carry them.
