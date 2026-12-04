# Agent configuration

Shared rules, skills and hooks for Codex and Claude Code. `~` below means the
user home directory (`%USERPROFILE%` on Windows).

| Repo path | Copy to | Notes |
|---|---|---|
| `AGENTS.md` | `~/.codex/AGENTS.md` | All rules, read by Codex directly |
| `CLAUDE.md` | `~/.claude/CLAUDE.md` | Only imports `~/.codex/AGENTS.md` |
| `RTK.md` | `~/.codex/RTK.md` | Imported by `AGENTS.md`; needs the `rtk` binary |
| `skills/*` | `~/.codex/skills/` and `~/.claude/skills/` | Text skills; caveman skills are for Codex |
| `hooks/mainline-guard.ts` | `~/.codex/hooks/` | Needs `bun` on PATH |
| `codex/hooks.json` | `~/.codex/hooks.json` | Replace `<HOME>` with the absolute home path |
| `claude/settings.snippet.json` | merge into `~/.claude/settings.json` | RTK hook and caveman plugin |

## Not in this repo

- `rtk` is a compiled binary. Install it on the target machine, then run
  `rtk init` (Claude Code) and `rtk init --codex` (Codex). `rtk init --codex`
  rewrites `~/.codex/RTK.md`.
- Claude Code loads caveman as a plugin. The settings snippet registers the
  `JuliusBrussee/caveman` marketplace and enables `caveman@caveman`.
- `caveman-compress` runs Python scripts.
