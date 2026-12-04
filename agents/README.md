# Agent configuration

Shared rules, skills and hooks for Codex and Claude Code. `~` below means the
user home directory (`%USERPROFILE%` on Windows).

| Repo path | Copy to | Notes |
|---|---|---|
| `AGENTS.md` | `~/.codex/AGENTS.md` | All rules, read by Codex directly |
| `CLAUDE.md` | `~/.claude/CLAUDE.md` | Only imports `~/.codex/AGENTS.md` |
| `skills/conventional-commits` | `~/.codex/skills/` and `~/.claude/skills/` | Commit message skill |
| `hooks/mainline-guard.ts` | `~/.codex/hooks/` | Needs `bun` on PATH |
| `codex/hooks.json` | merge into `~/.codex/hooks.json` | Replace `<HOME>` with the absolute home path |

`AGENTS.md` also expects RTK, caveman and graphify. They are installed on the
target machine with their own installers, so this repo does not carry them.
Merge `codex/hooks.json` instead of overwriting: `rtk init --codex` adds its
own entry to that file.
