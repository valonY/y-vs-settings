# macOS Shells & Offline CLI Reference

Read once on **macOS** (`zsh` / `bash`) before briefing. Inject §2's offline rows for the ecosystems this repository uses and §3's hygiene block into the brief of each worker that runs a shell (`SKILL.md §4` Worker Rule 2), and expand `raw git` from `SKILL.md` verbatim.

## 1. macOS Raw Git Wrapper & Environment

Prefix env vars **before** `rtk proxy` (never `rtk proxy GIT_ASKPASS= git ...`) around `SKILL.md`'s `<raw_git>` (omit credential overrides and env prefixes only on a user-approved `git push` needing SSO/Keychain):

```bash
GIT_ASKPASS= GIT_TERMINAL_PROMPT=0 <raw_git> ...
```

*(Blocks `osxkeychain` popups, Apple Git `< 2.46` terminal prompts, credential prompts during partial-clone fetches, and VS Code `GIT_ASKPASS` overrides.)*

- macOS default APFS volumes are **case-insensitive** (`Foo.ts` and `foo.ts` collide) and UTF-8 native (`core.precomposeunicode = true` default).
- Temp files go under `SKILL.md`'s `<tmpbase>`, never `$TMPDIR` or `/tmp`: `tmp='<tmpbase>'; tmp="${tmp%/}"`. Allocate them with `mktemp "${tmp}/swarm-<tag>.XXXXXX"` and delete them before finishing.

## 2. Offline / Restricted-Network CLI Flags (macOS)

Prefer built-in `Read`, `Edit`, `Write`, `Glob` and `Grep`. Never install packages (`brew`, `npm install`, `pip install`), run `git fetch`/`git submodule update`, or access external URLs. Return `[blocked]` immediately if a local dependency is missing.

| Ecosystem | Offline / local invocation |
|---|---|
| Node / npm | `npm run <script>`, `./node_modules/.bin/<tool>`, `npx --no -- <cmd>` |
| pnpm / Bun | `pnpm exec <cmd>`, `bun --no-install run <script>` (never bare `bunx`, which fetches) |
| Python | `./.venv/bin/<tool>`, `uv run --offline --no-sync ...` |
| Rust | `cargo --offline ...` |
| Java | `./mvnw -o` / `./gradlew --offline --no-daemon` (if wrapper dist cached; else `mvn -o` / `gradle --offline --no-daemon`) |
| .NET | `dotnet build --no-restore -nr:false`, `dotnet test --no-restore -nr:false` (.NET 7+: `--disable-build-servers`) |
| Go (1.21+) | `GOPROXY=off GOTOOLCHAIN=local GOSUMDB=off go test ...` |

## 3. Injectable macOS Hygiene Block

- Always use §1's expanded raw `git` wrapper (`GIT_ASKPASS= GIT_TERMINAL_PROMPT=0 [rtk proxy] git ...`).
- Single-quote (`'...'`, escaping `'` as `'\''`) every literal path, ref, branch, `'--'`, and range (`'<base>..HEAD'`) so `$`/backticks (e.g. `users.$id.tsx`) never expand; use `"$var"` only for variable expansion; write each `git` pathspec as `':(literal)<path>'` so `[id]`/glob characters stay literal.
- macOS ships **BSD userland** (`cp`, `sed`, `find`, `stat`): avoid GNU-only flags (`cp --parents`, GNU `sed -i` without `''`, GNU `find -printf`); prefer built-in `Edit`/`Write` over `sed -i`.
- Run commands inside a worktree without moving `cwd`: `(cd '<wt>' && <cmd>)`.
- Ignore and never copy Finder `.DS_Store` / `._*` files into owned scope or landing.
- Leave zero background daemons, file watchers or dev servers running (use Gradle `--no-daemon`, .NET `-nr:false` / `--disable-build-servers`).
