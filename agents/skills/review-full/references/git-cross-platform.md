# Cross-Platform Git, OS & Scope Reference

All commands work identically across **Windows** (PowerShell 5.1, PowerShell 7+, Git Bash), **macOS** (`zsh` default, `bash`, BSD userland), and **Linux** (`bash`, `sh`).

## 1. Shell Portability, Monorepo CWD & OS Rules

1. **One plain `git` command per shell call.** Never chain with `&&`, `||`, `;`, or pipes (`|`), and never use shell variables (`B=$(...)`, `$B = ...`). Read stdout directly and pass resolved SHAs as literal arguments in subsequent calls.
2. **Canonical Git prefix** (required on every Git command so every call matches `allowed-tools` on both `Bash` and `PowerShell` and prevents paging/octal-escaping across Windows, macOS, and Linux):
   - General Git commands: `git --no-pager -c core.quotepath=false <subcommand> ...`
   - Diff commands: `git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative ...` (`--no-relative` overrides global `diff.relative=true` so paths always stay repo-root relative).
3. **Cross-shell quoting traps (PS 5.1/7, Git Bash, macOS `zsh`/`bash`)**:
   - Double-quote `"@{upstream}"` (unquoted `@{` is a PowerShell hashtable parse error; `zsh` treats unquoted globs/metachars strictly).
   - Double-quote `"--"` before paths (harmless in every shell; PowerShell consumes a bare `--` when the callee is a PowerShell script or function, such as an `npm.ps1` shim).
   - Double-quote `"<base>..<head>"` (avoids PowerShell `..` range parsing on numeric SHA prefixes).
   - Double-quote `"<ref>:<path>"`, comma-separated CLI flags (e.g. `--json "a,b,c"` — unquoted commas create a PowerShell array!), and URLs/PR IDs (strip leading `#`/`!` first — unquoted `#` starts a PowerShell comment; unquoted `&` in URLs splits commands in PowerShell and `zsh`/`bash`; unquoted `?` fails `zsh` `nomatch`).
   - Never use `^` for parent commits (`zsh` `extendedglob` operator); always use `"<sha>~1"`.
   - **Paths or snippets containing `$`, `` ` ``, or `!`** (e.g., `src/routes/$id.tsx`, `!flag`):
     - **macOS `zsh`/`bash`, Linux `bash`, and Git Bash**: wrap in single quotes `'...'` (escape literal `'` as `'\''`) — suppresses `$`, `` ` ``, `!` history expansion, and `zsh` `nomatch` globbing.
     - **Windows PowerShell 5.1 / 7**: wrap in single quotes `'...'` (double literal `'` as `''`) — suppresses `$` and `` ` ``.
   - Reject any untrusted branch/ref/SHA starting with `-` (prevents Git option injection).
   - **No OS-divergent shell utilities**: never call `grep`, `sed`, `awk`, `head`, `tail`, `find`, `xargs`, `readlink`, `stat`, `mktemp`, `nl`, or `2>/dev/null` (BSD flags on macOS diverge from GNU/Linux and commands are absent on native Windows). Use Claude Code's `Read`, `Grep`, `Glob`, and canonical `git` commands only.
4. **Monorepo / Subdirectory CWD safety**:
   - Start Phase 0 by resolving repo root and CWD prefix:
     ```text
     git --no-pager -c core.quotepath=false rev-parse --show-toplevel
     git --no-pager -c core.quotepath=false rev-parse --show-prefix
     ```
   - All paths emitted by `--raw`, `--numstat`, `ls-files --full-name`, and `grep --full-name` are **repo-root relative**.
   - Always pass literal repo-root paths back to Git (`diff`, `status`, `grep`, `ls-files`) with `:(top,literal)`: `"--" ":(top,literal)<path>"` (`top` anchors to repo root from any subdirectory; `literal` disables globbing so `[id]`/`[...slug]` match literally; use single quotes in `zsh`/Bash/PS if `<path>` has `$`/`` ` ``/`!`). For whole-repo root scope without a subpath, pass `"--" ":(top,literal)"`.
   - When `--show-prefix` is non-empty, pass `<toplevel>/<path>` (normalized to `/`) to `Read`, `Edit`, `Grep`, and `Glob`.
5. **OS filesystem, home-dir & EOL hygiene (Windows + macOS + Linux)**:
   - **Separators**: on Windows, **normalize `\` -> `/` and strip any trailing `/` on ALL user-supplied paths BEFORE passing them to `git`, `Read`, `Glob`, or manifest/glob matching** (prevents Win32 `CommandLineToArgvW` from misparsing trailing `\"` on Tab-completed `src\auth\` and prevents Git Bash from stripping `\`). On macOS/Linux, paths already use `/` (strip trailing `/` only; do not rewrite literal `\` inside a POSIX filename). Pass normalized user relative paths after `"--"` (Git resolves them naturally against CWD).
   - **Case sensitivity**: Windows NTFS and default macOS APFS are **case-insensitive** (while Linux and case-sensitive APFS are case-sensitive). Always preserve Git's canonical path casing from `--raw`; compare user-supplied paths case-insensitively on Windows/macOS when deduplicating.
   - **Unicode normalization**: `-c core.quotepath=false` prevents octal-escaping UTF-8/CJK paths on both Windows and macOS/Linux (macOS Git's default `core.precomposeunicode=true` handles APFS NFD filenames automatically).
   - **User home config**: macOS/Linux user rules live under `~/.claude/` (`/Users/<user>/.claude/`), Windows under `%USERPROFILE%\.claude\`. **Never pass literal `%USERPROFILE%` or unexpanded `~`** to `Read` or `Glob` — rely on user-global `CLAUDE.md` already loaded in the session, and read user-global `rules/` through the resolved absolute path (`report-and-modes.md` Section 1); skip cleanly if absent.
   - **Windows shell**: when both `Bash` (Git Bash) and `PowerShell` are exposed, use `Bash`. Redirected PowerShell 5.1 decodes Git's UTF-8 output with the OEM code page (CP936/GBK) and garbles non-ASCII paths and diff text.
   - **Line endings**: ignore pure CRLF/LF-only noise unless mixed line endings break runtime execution (e.g., CRLF in a POSIX `.sh` script/shebang run on macOS/Linux/Git Bash, or strict protocol parsers).
6. **Output-filter hooks (RTK and similar)**: a hook can rewrite `git ... diff`, `show`, `log`, and `status` into `rtk git ...` and return condensed output.
   - **Signs**: the session's instructions mention RTK; a patch that starts with a stat block instead of `diff --git`; a line such as `... (72 deletions, 28 additions truncated)`, `[full diff: rtk git diff --no-compact]`, or `... (+134 lines) [see remaining: ...]`.
   - **Then**, for the rest of the review, run those four subcommands through the raw passthrough with the same arguments and quoting: `rtk proxy git --no-pager -c core.quotepath=false <subcommand> ...`. Never follow a recovery hint that contains a pipe or `tail`.
   - Output that is still cut is unread: the file ends `skipped: filtered_output`, never `reviewed`.
   - `ls-files`, `rev-parse`, `rev-list`, `merge-base`, and `grep` are not rewritten (RTK on macOS, checked 2026-12).

## 2. Exclusion Lists (Phase 0 `E` — never silent)

- **`secret`** (NEVER `Read` content; record path only, also when a search hits it): `.env`, `.env.*` (except `.env.example`, `.env.sample`, `.env.template`), `*.pem`, `*.key`, `*.pfx`, `*.p12`, `*.jks`, `id_rsa*`, `id_ed25519*`, `.aws/credentials`, `.npmrc`, `.netrc`, `.pypirc`, `*credentials*.{json,yml,yaml,xml,ini,conf,txt,properties}`, `*secret*.{json,yml,yaml,xml,ini,conf,txt,properties}`. (Source code such as `src/auth/credentials.ts` stays reviewable.)
- **`symlink`** (mode `120000` in `--raw` or `ls-files --stage`; common on macOS/Linux and DevMode Windows): NEVER call `Read` on a symlink (prevents symlinks pointing to `.env` or external credentials from bypassing `secret` protection). Inspect only the link target text via `git --no-pager -c core.quotepath=false show "<ref>:<path>"` or the diff hunk. Untracked symlinks cannot be told apart with the commands this skill allows (`ls-files --others` prints no mode bits): the `secret` name globs still apply to the untracked path itself, and that is the whole protection. This is a known limit, not a check to perform.
- **`submodule`** (mode `160000` in `--raw` or `ls-files --stage`): record commit pointer change only; do not traverse outside repo scope.
- **`binary`**: `-` in `--numstat` or non-text binary file.
- **`default_path`**: `node_modules/`, `vendor/`, `dist/`, `build/`, `target/`, `.next/`, `coverage/`, `.git/`, OS metadata junk (`.DS_Store`, `._*`, `Thumbs.db`, `desktop.ini`), `*.pb.go`, `*_generated.*`, `*.min.js`, `*.min.css`, `*.map`, or files with `@generated` / `DO NOT EDIT` headers.
- **`lockfile`**: `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`, `bun.lockb`, `Cargo.lock`, `go.sum`, `poetry.lock`, `uv.lock`, `Gemfile.lock`, `composer.lock`, `packages.lock.json`, `Podfile.lock`, `Package.resolved`.
- **`deleted`** (`D`) and **`pure_rename`** (`R100`): excluded from target line review, but at `medium`+ trigger Angle B/C caller checks (searching callers + optional `git --no-pager -c core.quotepath=false show "<base>:<path>"` for context).
- **`review_config`**: paths skipped by a trusted `REVIEW.md`.
- **`user_exclude`**: paths the user asked to skip.

## 3. Target & Scope Resolution

Always extract file paths, modes (`120000`/`160000`), and statuses (`A`/`M`/`D`/`R100`/`R0xx`) from **`--raw --find-renames`** (tab-separated) — never parse `{old => new}` paths from `--numstat` (use `--numstat` for line counts and binary `-` detection only).

### A. Default Workspace Mode (no `--commit`, no `--from`)

First verify `HEAD` exists:
```text
git --no-pager -c core.quotepath=false rev-parse --verify HEAD
```

- **Case 1: Unborn `HEAD` (0 commits)** — command exits non-zero:
  ```text
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --cached --raw --find-renames
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --cached --numstat --find-renames
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --raw --find-renames
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --numstat --find-renames
  git --no-pager -c core.quotepath=false ls-files --others --exclude-standard --full-name "--" ":(top,literal)"
  ```
  Deduplicate files across staged, unstaged, and untracked sets; read current working-tree content via `Read` (or `git --no-pager -c core.quotepath=false show ":<path>"` if staged-only / deleted from working tree).
- **Case 2: Normal `HEAD`** — capture `H` (`HEAD` SHA) and current branch name:
  ```text
  git --no-pager -c core.quotepath=false rev-parse HEAD
  git --no-pager -c core.quotepath=false rev-parse --abbrev-ref HEAD
  ```
  Resolve base `<B>` in order:
  1. Try `git --no-pager -c core.quotepath=false merge-base HEAD "@{upstream}"`.
     - If it succeeds AND printed SHA `!= H` -> use `<B> = <SHA>` (commits ahead of upstream + uncommitted edits).
     - If it fails OR printed SHA `== H` (no upstream, or feature branch already pushed to `origin/<branch>`) -> continue to Step 2 so pushed feature branches are NOT dropped as 0-diff.
  2. Locate the **first existing default-branch ref** (check existence in order via `git --no-pager -c core.quotepath=false rev-parse --verify "<cand>"`):
     - `"origin/HEAD"` -> `"origin/main"` -> `"origin/master"`
     - Only if all remote refs above are absent AND current branch is neither `main` nor `master`: `"main"` -> `"master"`.
     Once the **first existing** candidate `<default-ref>` is found, run `git --no-pager -c core.quotepath=false merge-base HEAD "<default-ref>"` ONCE:
     - If it succeeds AND SHA `!= H` -> use `<B> = <SHA>`.
     - If it fails (unrelated histories) OR SHA `== H` (you are on or aligned with the repo's default branch) -> **stop Step 2 immediately** and go to Step 3 (do NOT fall through to a legacy `origin/master`/`master` branch, which would drag in years of old commits).
  3. **Local-only / on-default-branch fallback** (no default ref found, or default ref merge-base `== H`): check `git --no-pager -c core.quotepath=false status --porcelain --untracked-files=normal`:
     - If dirty (staged, unstaged, or untracked changes exist) -> `<B> = HEAD` (review uncommitted work without dragging in older commits).
     - If clean -> try `git --no-pager -c core.quotepath=false rev-parse --verify "HEAD~1"`; if it succeeds, `<B> = HEAD~1`; if it fails (root commit), `<B> = 4b825dc642cb6eb9a060e54bf8d69288fbee4904` (Git empty-tree SHA).

  Record resolved `<B>` in the review summary. Inspect **net workspace diff** (compares `<B>` directly to working tree, avoiding false positives on locally reverted lines):
  ```text
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --raw --find-renames "<B>"
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --numstat --find-renames "<B>"
  git --no-pager -c core.quotepath=false ls-files --others --exclude-standard --full-name "--" ":(top,literal)"
  ```
  Commit context (when `<B>` is neither `HEAD` nor the empty-tree SHA):
  ```text
  git --no-pager -c core.quotepath=false log --oneline "<B>..HEAD"
  ```

### B. Range Mode (`--from <from> [--to <to>]`, `--to` defaults to `HEAD`)

1. Reject refs starting with `-`. Resolve `<B>`:
   ```text
   git --no-pager -c core.quotepath=false merge-base "<from>" "<to>"
   ```
   (If unrelated histories, fall back to `<B> = <from>` and note it.)
2. List changed files and commits:
   ```text
   git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --raw --find-renames "<B>..<to>"
   git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --numstat --find-renames "<B>..<to>"
   git --no-pager -c core.quotepath=false log --oneline "<B>..<to>"
   ```

### C. Single Commit Mode (`--commit <sha>`)

1. Reject `<sha>` starting with `-`. Inspect parents:
   ```text
   git --no-pager -c core.quotepath=false rev-list --parents -n 1 "<sha>"
   ```
   - 1 token (root commit): `<base> = 4b825dc642cb6eb9a060e54bf8d69288fbee4904`.
   - 2 tokens (normal commit): `<base> = "<sha>~1"`.
   - 3+ tokens (merge commit): `<base> = "<sha>~1"` (first-parent diff — avoids `git show` `--cc` hiding merged changes) and note `merge commit (first-parent diff)`.
2. List changed files and commit message:
   ```text
   git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --raw --find-renames "<base>" "<sha>"
   git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative --numstat --find-renames "<base>" "<sha>"
   git --no-pager -c core.quotepath=false log -n 1 --format=medium "<sha>"
   ```

### D. Optional PR / MR Mode (`123`, `#123`, `!123`, or URL)

`gh` and `glab` are strictly optional:
- Strip leading `#` or `!` from numeric IDs, and **always double-quote both the ID/URL and the `--json` field list** (PowerShell treats unquoted `,` as an array and unquoted `#` as a comment; PS/`zsh`/`bash` split unquoted `&` or glob `?` in URLs):
  - GitHub (`gh` if installed & authenticated):
    ```text
    gh pr view "<pr-id-or-url>" --json "baseRefName,headRefName,baseRefOid,headRefOid,title,body"
    ```
  - GitLab (`glab` if installed & authenticated):
    ```text
    glab mr view "<mr-id-or-url>"
    ```
- Reject any returned ref starting with `-`. Resolve each side locally with `git --no-pager -c core.quotepath=false rev-parse --verify "<x>^{commit}"`. When the CLI returned an OID, use only that OID: if it does not resolve, the commits are not fetched, so go to the fallback below, never to a branch name (a branch can be stale, and on a fork PR `"origin/<ref>"` is a different branch). Without an OID, try `"origin/<ref>"`, then the local branch name last. Then continue as Range mode (Section B) with `--from <base> --to <head>`.
- **Fallback**: if `gh`/`glab` is unavailable/unauthenticated or fork/unfetched refs are missing locally, report clearly and ask the user to fetch or supply `--from <base> --to <head>` (or commit SHA).

### E. Explicit Paths & Clean-Tree Full-File Mode

- Normalize user paths first (on Windows `\` -> `/`; strip trailing `/` on all OSes; if a literal user path contains `[...]` without `*`/`?`, prefix as `":(literal)<user-path>"`). Replace `"--" ":(top,literal)"` on `ls-files --others` and append `"--" "<user-path1>" "<user-path2>"` to **every** diff command AND `git --no-pager -c core.quotepath=false ls-files --others --exclude-standard --full-name "--" "<user-path1>" "<user-path2>"` so untracked files outside requested paths are NOT mixed in.
- **Clean-tree full-file fallback (Workspace mode ONLY — never in `--commit` or `--from`/`--to`)**: if narrowed diff + untracked is empty AND user explicitly named paths:
  1. Check tracked file modes first via `git --no-pager -c core.quotepath=false ls-files --stage --full-name "--" "<user-path1>" ...` (using normalized paths) to catch `120000` symlinks and `160000` submodules before `Read`.
  2. Take a directory's files from step 1's output, which lists every tracked file under the path (`Glob` would add ignored files and submodule contents). Apply Section 2 exclusions, mark files > 3,000 lines as `skipped: too_large`, read remaining files via `Read`, and label report `full-file (<paths>)`.

## 4. Per-File Diff Reading, Exact Line Grounding & Revision-Safe Search

Target `<spec>` literal syntax per mode (never merge two arguments into one quoted string):
- Workspace mode: `"<B>"` (Unborn HEAD: `--cached` for staged, empty for unstaged)
- Range mode: `"<B>..<to>"`
- Single Commit mode: `"<base>" "<sha>"` (two separate quoted arguments)

Use `--numstat` (`added + deleted`) per modified manifest file (added and untracked files: see the last bullets):

- **Normal diff file (`<= 400` changed lines)**:
  ```text
  git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative -U3 <spec> "--" ":(top,literal)<path>"
  ```
- **Large diff file (`401` to `1,500` changed lines)**:
  1. Fetch hunk headers cleanly without blowing shell stdout:
     ```text
     git --no-pager -c core.quotepath=false diff --no-ext-diff --no-textconv --no-color --no-relative -U0 <spec> "--" ":(top,literal)<path>"
     ```
  2. Read every changed hunk + enclosing function sequentially in 200–300 line chunks via `Read(file_path, offset, limit)` (or `git --no-pager -c core.quotepath=false show "<target_ref>:<path>"` for non-`HEAD`/dirty targets; if Claude Code saves oversized stdout to a file path, read that file in chunks with `Read(offset, limit)`).
- **Renamed with edits (`R0xx`)**: add `--find-renames` to the diff commands above and pass both paths, `"--" ":(top,literal)<old>" ":(top,literal)<new>"`. With the new path alone Git pairs nothing and prints the whole file as added, so every removed line is lost.
- **Oversized file (`> 1,500` changed lines in a modified file, or `> 3,000` lines in a file read in full: added `A`, untracked, full-file)**: record `skipped: too_large (<N> lines)` — never skim and claim `reviewed`.
- **Added (`A`) and untracked files**: read the whole file, up to 3,000 lines. Untracked: never call `git diff` (returns empty); after Section 2 exclusions, inspect directly via `Read`. Added: follow the target-revision rule below (`Read`, or `show "<target_ref>:<path>"`).
- **Target Revision, Exact 1-Based Line Verification & Revision-Safe Cross-File Search**:
  - In Workspace or clean-tree full-file mode: use `Read` (exact 1-based line numbers) and `Grep` (pass `<toplevel>` if `--show-prefix` is non-empty).
  - In **Range mode or Single Commit mode**, whenever resolved `<target_ref>` SHA `!= HEAD` SHA OR `git --no-pager -c core.quotepath=false status --porcelain --untracked-files=normal` is non-empty:
    1. **Single-file content**: read from Git via `git --no-pager -c core.quotepath=false show "<target_ref>:<path>"` (never read a dirty working tree).
    2. **Exact 1-based line lookup** (no pipes, no mental counting; note `git grep` exit code `1` means 0 matches, not a command error):
       ```text
       git --no-pager -c core.quotepath=false grep --full-name -n -F -e "<short-unique-literal-snippet>" "<target_ref>" "--" ":(top,literal)<path>"
       ```
       (Pick a short literal substring free of `$`, `` ` ``, `"`, `\`, and `!`; if multiple lines match, cross-check against the `-U3` hunk range.)
    3. **Whole-repo cross-file caller / symbol search** (Angle C, `D`/`R100` callers, Phase 3 non-local checks — NEVER use disk `Grep` on non-`HEAD` or dirty-tree reviews; exit code `1` means 0 matches):
       ```text
       git --no-pager -c core.quotepath=false grep --full-name -n -F -e "<symbol>" "<target_ref>" "--" ":(top,literal)"
       ```
