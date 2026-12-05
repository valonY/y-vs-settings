# Partial-Hunk Staging, Scoped Pathspecs & Cross-OS Recipes

Loaded **before Step 1, Audit, or Repair on Windows** (`PowerShell`, `Git Bash`), or on demand on macOS/Linux for hunk splitting, temp files, or out-of-scope staged pathspec commits.

On Windows, if both `Bash` (Git Bash) and `PowerShell` tools are exposed, **prefer `Bash`** (UTF-8 native; avoids PowerShell 5.1 OEM CP936/GBK stdout mojibake and `ConstrainedLanguageMode` `.NET` blocks).

## 1. Temp Files, Windows Symlinks & Rebase Checks, PowerShell

- **PowerShell native `git` stderr rule** (applies to **every** mutating or stderr-emitting `git` call on PowerShell 5.1/7 — `push`, `commit`, `rebase`, `apply`, `add`, `restore`, `rm`, `reset`): benign progress/hook stderr throws a terminating `NativeCommandError` under `$ErrorActionPreference = 'Stop'`. Reset `$global:LASTEXITCODE = $null`, run inside `& { $ErrorActionPreference = 'Continue'; git ... }`, and judge success solely by `$LASTEXITCODE` (treating `$null` as failure).
- **Temp base `<tmpbase>`**: `AGENTS.md` counts writes outside the working tree as one-way, except the host's scratch directory.
  - Use the host's scratch directory when the host gives one (Claude Code does).
  - Otherwise use the repository's git dir: `git -C '<top>' --no-pager -c core.quotepath=false rev-parse --absolute-git-dir`. Git ignores stray files there.
  - On Git Bash, pass the path through `cygpath -m`: Win32 host file tools cannot open MSYS2 virtual paths such as `/tmp/...`.
- **Pre-allocated temp files** (Call 1 prints `<tmpfile>` for the host file-write tool):
  - **POSIX / Git Bash**: `base='<tmpbase>'; tmp="$(mktemp "${base%/}/cc.XXXXXX")"; printf '%s\n' "$tmp"`
  - **Windows PowerShell** (`FullLanguage` and `ConstrainedLanguageMode`): `$tmp = Join-Path '<tmpbase>' ("cc-$PID-" + (Get-Random) + ".tmp"); New-Item -ItemType File -Path $tmp -ErrorAction Stop | Out-Null; $tmp`
  - Under redirected PS 5.1, a non-ASCII `<tmpbase>` (e.g. a CJK user name) printed through stdout is corrupted by CP936. Prefer `Bash`, use one `FullLanguage` call, or flag the mojibake to the user.
- **Windows untracked (`??`) symlink / junction check** (macOS/Linux: see `SKILL.md` Step 1; strip trailing `/` or `\` before testing, anchor at `<top>`, test leaf and every parent dir under `<top>`, fail closed on error):
  - **Windows Git Bash** (do not rely on MSYS `test -L` alone for NTFS junctions):
    `P="$(cygpath -wa -- '<top>/<p>')" powershell.exe -NoProfile -Command '$ErrorActionPreference="Stop"; if ((Get-Item -Force -LiteralPath $env:P -ErrorAction Stop).Attributes -match "ReparsePoint") { exit 2 }'` (require exit `0`; fail closed on any non-zero exit or missing `powershell.exe`).
  - **Windows PowerShell** (CLM-safe; never use blocked `[System.IO.FileAttributes]`):
    `-not ((Get-Item -Force -LiteralPath '<top>/<p>' -ErrorAction Stop).Attributes -match 'ReparsePoint')` (`$true` = safe; `$false` or throw = skip/do not open).
- **Windows PowerShell in-progress rebase-dir check** (POSIX/Git Bash: see `SKILL.md` Step 1), on paths resolved via `git -C '<top>' --no-pager -c core.quotepath=false rev-parse --git-path <dir>`: `Test-Path -LiteralPath '<path>' -PathType Container`
- **Redirected PowerShell 5.1 non-ASCII stdout (OEM CP936/GBK)**:
  - Never set `[Console]::OutputEncoding` unconditionally (throws `The handle is invalid` on redirected stdout).
  - **`git diff`, `git log`, `git show`**: when `<tmpbase>` is ASCII-only, write via `'--output=<absFile>'` in `<tmpbase>`, inspect via the host's file-read tool, and delete `<absFile>` afterward. If `<tmpbase>` has non-ASCII characters, prefer `Bash` or consume inside one PS call without printing the temp path.
  - **Subcommands without `--output=`** (`rev-parse`, `config`, `branch --show-current`, `status --porcelain=v1`, `ls-files -u`, `for-each-ref`, `remote`, `reflog`, `check-attr`) without `Bash`:
    - *`FullLanguage` capture*: run via `[Diagnostics.Process]` with `UseShellExecute = $false`, `WorkingDirectory = $PWD.ProviderPath`, `RedirectStandardOutput = $true`, `StandardOutputEncoding = [System.Text.UTF8Encoding]::new($false)`, and Win32 `"..."`-quoted `.Arguments` (PS 5.1 lacks `.ArgumentList`; escape trailing `\` before `"`). Never redirect stderr synchronously before `WaitForExit()` (deadlock — read stdout to EOF first), and check `$proc.ExitCode` after `WaitForExit()` (never sets `$LASTEXITCODE`).
    - *Consuming `$stdout`*: **never** `Write-Output $stdout` (re-corrupts via CP936). Consume in-script, or — when `<tmpbase>` is ASCII-only — save via `[System.IO.File]::WriteAllText($absFile, $stdout, [System.Text.UTF8Encoding]::new($false))`, read with the host's file-read tool, and delete `$absFile`.
    - *`ConstrainedLanguageMode` or non-ASCII `<tmpbase>`*: stop and flag potential CP936 mojibake to the user.

## 2. Partial Tracked Text Files (Hunk Staging)

Stage binary files, symlinks (`120000`), and submodules (`160000`) whole. Run one tracked text file at a time using current hunk indices (e.g. `1` and `3`). When RTK is active, prefix **both** `git` commands in the pipeline with `rtk proxy `.

### Whole-hunk selection on POSIX (macOS BSD `awk`, Linux, Git Bash)

```bash
git -C '<top>' --no-pager -c core.quotepath=false -c diff.noprefix=false -c diff.mnemonicPrefix=false -c diff.relative=false diff --no-ext-diff --no-textconv --no-color '--' ':(literal)<repo-path>' | awk 'BEGIN{h=0} /^@@ /{h++} h==0 || h==1 || h==3' | git -C '<top>' apply --cached --recount --whitespace=nowarn -
```

### Windows PowerShell (no native `awk`) or splitting inside one hunk (any OS)

Capture the canonical diff directly with whole-arg `'--output=<tmpfile>'` (PowerShell variable: `"--output=$tmp"`) into a pre-allocated temp file (Section 1; never PowerShell `>` or `Out-File`, which emit UTF-16LE BOM + CRLF):

```text
git -C '<top>' --no-pager -c core.quotepath=false -c diff.noprefix=false -c diff.mnemonicPrefix=false -c diff.relative=false diff --no-ext-diff --no-textconv --no-color '--output=<tmpfile>' '--' ':(literal)<repo-path>'
```

Edit `<tmpfile>` as UTF-8 without BOM while preserving each line's existing line ending (diffs for CRLF-in-index files are mixed-EOL: LF metadata headers plus CRLF hunk lines — because host whole-file `Write` tools can normalize EOL and strip `\r`, edit CRLF-in-index patches via EOL-preserving partial edits or byte-exact script writes such as POSIX `printf`/`awk` or `FullLanguage` PowerShell `[System.IO.File]::WriteAllText` with explicit `` `n ``/`` `r`n ``; under CLM without `Bash`, stage CRLF-in-index files whole):

- Keep the file header (`diff --git` through `+++ b/...`) and desired `@@` hunks.
- Inside a single hunk: drop excluded `+` lines, turn excluded `-` lines into leading-space context lines (` `, never delete a `-` line), and preserve single-space blank context lines (` `).
- Apply and delete `<tmpfile>` regardless of exit status (`trap` on POSIX; PowerShell `try/finally` per Section 1):

```text
git -C '<top>' apply --cached --recount --whitespace=nowarn '<tmpfile>'
```

## 3. Splitting a Brand-New Untracked Text File

Do not use `git add -N`: the file still comes out as one hunk, and older Git versions reject the resulting patch with `already exists in index`.

Pre-allocate a temp file (Section 1) and write a UTF-8 without BOM patch where:
- **Metadata lines (`diff --git` through `@@ -0,0 +1,1 @@`) ALWAYS use LF.**
- **`+` content lines match the index's expected EOL** (`git apply --cached` bypasses `core.autocrlf` clean filters): check `git -C '<top>' --no-pager config --get core.autocrlf` and `git -C '<top>' --no-pager -c core.quotepath=false check-attr text eol '--' '<repo-path>'` (never pass `:(literal)` to `check-attr`, which always treats paths literally). Git normalizes the index to **LF** whenever `eol` is `lf` or `crlf`, `text` is set/`auto`, or `core.autocrlf` is `true`/`input`. Use **CRLF** in `+` lines **only** when the working-tree file actually has CRLF AND (`text` is `unset` (`-text`), OR both `text` and `eol` are `unspecified` with `core.autocrlf` `false`/unset) — write mixed-EOL patches byte-accurately per Section 2 (or stage whole under CLM without `Bash`).

```text
diff --git a/<repo-path> b/<repo-path>
new file mode 100644
--- /dev/null
+++ b/<repo-path>
@@ -0,0 +1,1 @@
+<group 1 line 1>
+<group 1 line 2>
```

(Use `new file mode 100755` for executable files.) Apply with `git -C '<top>' apply --cached --recount --whitespace=nowarn '<tmpfile>'` and delete `<tmpfile>` regardless of exit status. The file stays `AM` before commit (and ` M` cleanly after Group 1 commits) without index cleanup if remaining lines are skipped.

## 4. Windows PowerShell Commits

Never pipe commit messages on PowerShell (`$OutputEncoding` defaults to US-ASCII in PS 5.1) and never use `Set-Content -Encoding UTF8` (writes UTF-8 BOM `\uFEFF`, breaking `commitlint`). Follow Section 1's PowerShell native-`git` stderr rule inside `try/finally` and propagate `$LASTEXITCODE`.

- **Under `ConstrainedLanguageMode` (blocks `.NET`), OR column-0 `'@` (PS here-string delimiter is fixed), OR `--no-verify` message text**: pre-allocate `<tmpfile>` per Section 1, write UTF-8 no-BOM LF via the **host's file-write tool**, then commit in a separate shell call:

```powershell
$global:LASTEXITCODE = $null
$rc = 1
try {
  & { $ErrorActionPreference = 'Continue'; git -C '<top>' commit --cleanup=whitespace -F '<tmpfile>' }
  $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }
} finally {
  Remove-Item -LiteralPath '<tmpfile>' -ErrorAction SilentlyContinue
}
if ($rc -ne 0) { exit $rc }
```

- **Otherwise in `FullLanguage` PowerShell**:

```powershell
$msg = @'
<approved commit message verbatim>
'@ -replace "`r`n","`n"
$tmp = Join-Path '<tmpbase>' ("cc-$PID-" + (Get-Random) + ".tmp")
$global:LASTEXITCODE = $null
$rc = 1
try {
  [System.IO.File]::WriteAllText($tmp, $msg, [System.Text.UTF8Encoding]::new($false))
  & { $ErrorActionPreference = 'Continue'; git -C '<top>' commit --cleanup=whitespace -F $tmp }
  $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }
} finally {
  Remove-Item -LiteralPath $tmp -ErrorAction SilentlyContinue
}
if ($rc -ne 0) { exit $rc }
```


## 5. Scoped Pathspec Commits (Preserving Out-of-Scope Staged Files)

Use when the user named specific files/paths (for Write Mode or Repair Mode's Amend with edits) AND unrelated files are already staged in the index:

1. **Ask** whether to:
   - Unstage out-of-scope entries (applying `SKILL.md` Step 1's irreversible index-loss gate to them first), OR
   - Commit (or amend) the scoped files whole via pathspecs while leaving out-of-scope staged entries untouched in the index.
2. **Constraints on pathspec commits**:
   - Disallowed during `MERGE_HEAD`, `CHERRY_PICK_HEAD`, or `REVERT_HEAD`.
   - Pass only **filtered non-secret file paths** (never directory pathspecs that could sweep in tracked secrets). For any staged rename (`R  old -> new`) touching a scoped file, include **both** `old` and `new` so the rename is not split.
   - Cannot hunk-split; commits whole files using implicit `--only` (overwriting each `<scoped-file>`'s index entry with its working-tree copy).
   - Apply `SKILL.md` Step 1's irreversible index-loss gate if any `<scoped-file>` itself has non-space in both `porcelain=v1` XY columns (`AM`, `MM`, `AD`, `AT`, etc.) before proceeding.
3. **Stage, verify, and commit**:
   - After any index-loss gate, stage **all** scoped files first (`git -C '<top>' add '--' ':(literal)<scoped-file>' ...`) so staged state matches what `--only` commits on both normal and unborn `HEAD`.
   - Verify only the scoped files (instead of matching the full index):
     `git -C '<top>' --no-pager -c core.quotepath=false diff --cached --no-color --stat --summary '--' ':(literal)<scoped-file>' ...`
   - Append `'--' ':(literal)<scoped-file>' ...` to the `git commit [--amend] --cleanup=whitespace -F ...` command in `SKILL.md` Step 5 / Section 4 above.
