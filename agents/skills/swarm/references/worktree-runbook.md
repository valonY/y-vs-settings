# Worktree (`branch`) Pre-flight, Takeover, Landing & Teardown Runbook

Required whenever evaluating, taking over, landing, or tearing down `branch` (`isolation: "worktree"`) workers. All `git` commands below use `SKILL.md`'s expanded raw `git` wrapper from the active OS reference (`windows-shells.md §1` or `macos-shells.md §1`). Follow only the active OS clauses (**Windows** vs. **macOS**), and ensure coordinator `cwd` is `<repo_root>` (never inside a worktree) throughout Sections 1–3.

**Windows PowerShell stateless & CP936 note:**
- Each Claude Code `PowerShell` tool call starts a fresh process: local variables like `$abs_patch`, `$s`, `$d` do **not** persist across calls (non-exported `Bash` variables do not either).
- With redirected PS 5.1 and non-ASCII/Chinese paths, follow `windows-shells.md §1`:
  - `diff --name-only`, `diff --raw`, `log --oneline`: `"--output=$abs_file"` under an ASCII `<tmpbase>`, then `Read`, then delete.
  - `rev-parse --show-toplevel`, `rev-parse --git-path`, `status`, `ls-files`, `worktree list`: `Bash`, or `[Diagnostics.Process]` UTF-8 capture (`WorkingDirectory = $PWD.ProviderPath`, verify `$proc.ExitCode -eq 0`, never echo to CP936 stdout).
- If `<tmpbase>` (e.g. a CJK user name) or changed paths are non-ASCII and `Bash` is absent, run Phase A validation and Phase B apply in **one** PowerShell script call (any Phase A failure throws before Phase B runs).

## 0. `branch` Pre-flight & Worktree Takeover

### `branch` Pre-flight — all four must hold (otherwise use `share`)

1. **Valid repo & clean dependency surface:** valid Git repo (`>= 1` commit), zero unmerged paths or in-progress git ops (`SKILL.md §3`), and `<repo_root>` dirty/untracked files neither overlap owned files **nor** contain uncommitted shared interfaces/configs/utilities that workers import, build or test against.
2. **Base SHA & no offline fetch trap:**
   - **0-remote local repo** (`git -C '<repo_root>' remote` is empty): allowed directly (Claude Code falls back to local `HEAD` with zero fetch).
   - **Repo with remotes:** unless `worktree.baseRef` is confirmed `"head"`, assume Claude Code may branch the worktree from `origin/<default>` and run its own `git fetch` first (the default and the fetch trigger vary by build and are not verified here). That risks offline timeouts, SSO popups, or `origin/<default>` advancing past `base_sha`. Enterprise `managed-settings.json` can also override `baseRef` (caught by each author's pre-edit `rev-parse HEAD` check). Never `Read` `~/.claude/settings.json`, `<repo_root>/.claude/settings.local.json`, or `<repo_root>/.claude/settings.json` (`AGENTS.md` Safety). Probe project files with zero-content `Grep` (`output_mode: "files_with_matches"`, passing **anchored `<repo_root>/.claude/...` paths**; raw regex below — escape `\` once in JSON tool args):
     - *Step A (local overrides committed):* check `Grep(path: "<repo_root>/.claude/settings.local.json", pattern: '"baseRef"\s*:\s*"head"', output_mode: "files_with_matches")` and verify `pattern: '"baseRef"\s*:\s*"fresh"'` does **not** match -> `"head"` confirmed. Else if `pattern: '"baseRef"'` matches -> local override is non-`"head"`/ambiguous -> use `share`.
     - *Step B (only if Step A found no `"baseRef"` or file absent):* check `Grep(path: "<repo_root>/.claude/settings.json", pattern: '"baseRef"\s*:\s*"head"', output_mode: "files_with_matches")` and verify `pattern: '"baseRef"\s*:\s*"fresh"'` does **not** match -> `"head"` confirmed.
   - **Global `~/.claude/settings.json`:** never probed silently (outside workspace / may hold secrets). If Step A/B did not confirm `"head"`, prefer `share` — unless the user confirms global `"baseRef": "head"` is set.
3. **Offline dependencies covered:** worktrees contain tracked files only (`node_modules/`, `.venv/`, `target/`, `.env`, certs and uninitialized submodules are absent). If `Done-when` or verification floor requires absent gitignored deps/submodules offline (uncovered by `.worktreeinclude` small configs + offline caches), use `share`. Never symlink/junction `node_modules` into a worktree.
4. **Worktree health (Windows):** `.claude/worktrees/agent-<id>/` adds ~45+ chars toward `MAX_PATH` (260). On any worktree creation/guard error (git-detection bug, drive-letter casing `C:\` vs `c:\`, `Filename too long`, lock error), do not edit global `git config` unasked: switch to `share` and note why.

### Taking over an existing `branch` worktree `'<wt>'` (rework or model switch)

1. Verify `'<wt>'` still exists via `git -C '<repo_root>' worktree list --porcelain` (matching paths slash-normalized and case-insensitively on Windows; Claude Code auto-removes a worktree when a `branch` subagent exits with zero edits). If auto-removed, spawn a fresh `isolation: "worktree"` (or `share`) worker.
2. If `'<wt>'` exists with partial/rework edits: never spawn a second empty worktree and never land unverified edits into `<repo_root>`. Launch a `general-purpose` worker cleared per `SKILL.md §2`, **omitting `isolation`** (adding `model: "<fallback>"` if switching) with four mandatory rules:
   - `Scope` lists explicit `'<wt>/<rel>'` paths and forbids bare repo-relative edits.
   - Every `git` call passes `-C '<wt>'` (including the pre-edit `rev-parse HEAD` check).
   - Every build/test runs inside `'<wt>'` (per active OS reference).
   - Search inside `'<wt>'` via `Read` on explicit `'<wt>/<rel>'`, `git -C '<wt>' grep --untracked`, and `git -C '<wt>' ls-files --others --exclude-standard` (bare `Grep`/`Glob` searches `<repo_root>`).
3. Update that Roster row's `Agent ID` and `Model`.

## 1. Two-Phase Lossless Landing (all accepted worktrees together)

Never use `git merge <branch>` for uncommitted edits and never synthesize `<base>` with `git merge-base`.

### Phase A — Full read-only dry-run across ALL accepted worktrees (touch nothing in `<repo_root>`)

Run steps 1–3 for **every** accepted `'<wt>'` before running Phase B for **any** of them:

1. **Main-checkout & worktree base/scope audit:**
   - Verify `<repo_root>` has not moved or entered a git op: `git -C '<repo_root>' rev-parse HEAD` equals `<base_sha>`, and `SKILL.md §3` Pre-flight step 2 (unmerged index + in-progress merge/rebase/cherry-pick/revert check) still passes cleanly. If not, **stop** and report.
   - Verify `git -C '<wt>' rev-parse HEAD` equals `<base_sha>`. If not, require `git -C '<wt>' merge-base --is-ancestor '<base_sha>' HEAD` and audit `git -C '<wt>' log --oneline '<base_sha>..HEAD'`; stop if `<base_sha>` is not an ancestor or any commit is unrelated upstream history.
   - Audit `git -C '<wt>' status --porcelain=v1 -uall`, and when `HEAD` is not `<base_sha>` also `git -C '<wt>' -c diff.relative=false diff --no-renames --no-color --name-only '<base_sha>'` (committed files do not show in `status`); reject out-of-scope edits, touched secret paths (`SKILL.md §5`), or spurious whole-file line-ending churn back to the author.

2. **Export & dry-run tracked diff:**
   - Pre-allocate a unique temp patch file under `SKILL.md`'s `<tmpbase>` (`$abs_patch` across all shells — record the literal path if Phase B runs in a later call, or keep Phase A+B in one PS script when `<tmpbase>` is non-ASCII):
     - Windows PS (`FullLanguage` and CLM): `$abs_patch = Join-Path '<tmpbase>' ("swarm-$PID-" + (Get-Random) + '.patch'); New-Item -ItemType File -Path $abs_patch -ErrorAction Stop | Out-Null`
     - Windows Git Bash / macOS: `tmp='<tmpbase>'; abs_patch="$(mktemp "${tmp%/}/swarm-<worker>.XXXXXX")"`
   - Export tracked changes (staged, unstaged and audited commits since `<base_sha>`) with whole-token `"--output=..."`:
     ```text
     git -C '<wt>' -c diff.noprefix=false -c diff.relative=false -c diff.mnemonicPrefix=false -c diff.submodule=short diff --binary --no-color --no-ext-diff --no-textconv '<base_sha>' "--output=$abs_patch"
     ```
   - If patch is non-empty:
     - **Symlink & gitlink gate (`120000` / `160000`):** run `git -C '<wt>' -c diff.relative=false diff --raw --no-renames --no-color '<base_sha>'` (catches created, deleted, type-changed, **and retargeted** symlinks). If any line matches `^:120000 |^:[0-7]{6} 120000 ` or `^:160000 |^:[0-7]{6} 160000 `, **abort Phase A** (do not proceed to Phase B), inspect the symlink/submodule target, and require explicit user confirmation before applying (note Windows degradation when `core.symlinks=false`).
     - Dry-run apply in `<repo_root>`: `git -C '<repo_root>' apply --whitespace=nowarn --check "$abs_patch"` (keep `core.autocrlf` consistent; never force `-c core.autocrlf=false`).

3. **Dry-run all owned untracked files & full collision checks:**
   - List via `git -C '<wt>' ls-files --others --exclude-standard`. Ignore OS clutter (`SKILL.md §5`) and out-of-scope temp files.
   - **If owned untracked files exist**, validate **every** in-scope `<rel>` (rejecting leading `/`, `..` segments, trailing `/` embedded nested repos, and any `.git` path segment case-insensitively, including Windows NTFS trailing-dot/space `.git.` / `.git `):
     - *Windows (PowerShell or Git Bash):* the session's single chosen shell (`Bash` preferred per `SKILL.md` for CP936 safety) runs the fail-closed PowerShell check below from `<repo_root>`. **Both** Windows shells rely on `powershell.exe` `FullLanguage` for NTFS reparse-point checks — under WDAC/AppLocker `ConstrainedLanguageMode`, or if enterprise EDR/ASR blocks `-EncodedCommand` / `iconv` is missing without an exposed `PowerShell` tool, Phase A fails closed and hands landing + teardown to the user.
       - *Shared core block* (inputs `$w`, `$r`, `$rel`; preserves drive roots like `subst W:\` where `Length -le 3`; never uses `Test-Path`, which fails open on dangling junctions in PS 5.1):
         ```powershell
         $ErrorActionPreference = 'Stop'
         if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'CLM' }
         if ([string]::IsNullOrEmpty($rel) -or $rel.EndsWith('/') -or $rel.EndsWith('\')) { throw "Invalid rel: $rel" }
         if (($rel -split '[/\\]' | ForEach-Object { $_.TrimEnd('. ') }) -contains '.git') { throw "Blocked .git segment: $rel" }
         $wN = [IO.Path]::GetFullPath($w); if ($wN.Length -gt 3) { $wN = $wN.TrimEnd('\') }
         $wP = if ($wN.EndsWith('\')) { $wN } else { $wN + '\' }
         $rN = [IO.Path]::GetFullPath($r); if ($rN.Length -gt 3) { $rN = $rN.TrimEnd('\') }
         $rP = if ($rN.EndsWith('\')) { $rN } else { $rN + '\' }
         $s = [IO.Path]::GetFullPath((Join-Path $wP $rel))
         $d = [IO.Path]::GetFullPath((Join-Path $rP $rel))
         if (-not $s.StartsWith($wP, [StringComparison]::OrdinalIgnoreCase)) { throw 'Outside wt' }
         if (-not $d.StartsWith($rP, [StringComparison]::OrdinalIgnoreCase)) { throw 'Outside root' }
         $sa = [IO.File]::GetAttributes($s)
         if (($sa -band ([IO.FileAttributes]::Directory -bor [IO.FileAttributes]::ReparsePoint)) -ne 0) { throw "Invalid src: $s" }
         $p = [IO.Path]::GetDirectoryName($s)
         while (-not [string]::IsNullOrEmpty($p) -and $p.Length -gt $wN.Length) {
           if (([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "ReparsePoint: $p" }
           $p = [IO.Path]::GetDirectoryName($p)
         }
         $exists = $true
         try { [void][IO.File]::GetAttributes($d) } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] { $exists = $false }
         if ($exists) { throw "Exists: $d" }
         $p = [IO.Path]::GetDirectoryName($d)
         while (-not [string]::IsNullOrEmpty($p) -and $p.Length -gt $rN.Length) {
           $pe = $true
           try { $a = [IO.File]::GetAttributes($p) } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException] { $pe = $false }
           if ($pe) {
             if (($a -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "ReparsePoint: $p" }
             if (($a -band [IO.FileAttributes]::Directory) -eq 0) { throw "Not dir: $p" }
           }
           $p = [IO.Path]::GetDirectoryName($p)
         }
         Write-Output 'OK'
         ```
       - *PowerShell tool:* check `if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'CLM' }` first, then set `$w = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($wt)` and `$r = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($repoRoot)`, and run the core block (require `OK` and zero errors). Because `PowerShell` tool calls are stateless, either recompute `$s`/`$d` in Phase B or run Phase A+B in one script call.
       - *Git Bash* (UTF-16LE Base64 `-EncodedCommand` from single-quoted heredoc — zero nested-quote collisions or MSYS2 path mangling; require exit `0` and `OK`):
         ```bash
         b64="$(iconv -f UTF-8 -t UTF-16LE <<'PS' | base64 | tr -d '\r\n'
         try {
           $w = $env:WT; $r = $env:ROOT; $rel = $env:REL
           # paste Phase A core block verbatim
         } catch { Write-Error $_ -ErrorAction Continue; exit 1 }
         PS
         )"
         WT="$(cygpath -wa -- "$wt")" ROOT="$(cygpath -wa -- "$repo_root")" REL="$rel" powershell.exe -NoProfile -EncodedCommand "$b64"
         ```
     - *macOS:* keep `$src`/`$dst` forward-slash; strip trailing `/` before link tests; reject leading `/`, trailing `/`, `..` segments, and case-insensitive `.git` segments in `<rel>`; verify `[ -f "$src" ] && [ ! -L "$src" ]`, `[ ! -L "$d" ]` on each parent inside `<wt>`, `[ ! -e "$dst" ] && [ ! -L "$dst" ]`, and for each parent `$p` inside `<repo_root>` (`if [ -e "$p" ] || [ -L "$p" ]`), require `[ -d "$p" ] && [ ! -L "$p" ]`.
   - **Cross-worktree, rename & live main-checkout dirty-file collision check:**
     - Collect all tracked target paths per worktree with `--no-renames` (emits both deleted pre-image and added post-image; use `"--output=$abs_file"` + `Read` + delete under CP936 PS 5.1):
       ```text
       git -C '<wt>' -c diff.relative=false diff --no-renames --no-color --name-only '<base_sha>'
       ```
     - Re-check live `git -C '<repo_root>' status --porcelain=v1 -uall`: if **any** tracked target path across any worktree is now dirty or staged in `<repo_root>` (case-insensitive match — e.g. user or IDE edited it while workers ran), **abort Phase A** and report to the user.
     - Combine all tracked and untracked paths across **all** accepted worktrees; verify all target paths are case-insensitively disjoint with zero file-vs-directory prefix collisions.

4. **Abort cleanly on any Phase A failure:** delete every exported `"$abs_patch"` and **stop** with `<repo_root>` untouched (apply `/handoff` conflict rule: facts over authority; resolve only if purely mechanical inside the request, else present both diffs to the user).

### Phase B — Apply (only after Phase A passes for ALL accepted worktrees)

For each accepted `'<wt>'` (passing recorded literal `"$abs_patch"` if run in a separate tool call):
1. If patch is non-empty, run `git -C '<repo_root>' apply --whitespace=nowarn "$abs_patch"`.
2. **Always** delete `"$abs_patch"` afterwards whether empty or non-empty.
3. Copy each verified untracked file, creating missing parent dirs literally (OS no-overwrite):
   - *Windows PS (`FullLanguage` — recompute normalized `$s`/`$d` from `$wt`, `$repoRoot`, `$rel` using Phase A's normalization if running in a new tool call):*
     ```powershell
     $ErrorActionPreference = 'Stop'
     [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($d)) | Out-Null
     [IO.File]::Copy($s, $d, $false)
     ```
   - *Windows Git Bash / macOS (forward-slash `$src`/`$dst`; `-n` is kept for BSD `cp` compatibility while the preceding `[ ! -e "$dst" ] && [ ! -L "$dst" ]` guard prevents GNU coreutils 9.2–9.4 non-zero skip behavior and macOS BSD `cp` ignoring `-P` without `-R`):*
     ```bash
     [ -f "$src" ] && [ ! -L "$src" ] && [ ! -e "$dst" ] && [ ! -L "$dst" ] && mkdir -p -- "$(dirname -- "$dst")" && cp -n -- "$src" "$dst"
     ```
4. Mark the worktree `landed` in the Roster and record its landed snapshot for teardown verification: the output of `git -C '<wt>' status --porcelain=v1 -uall`, of `git -C '<wt>' rev-parse HEAD`, and of `git -C '<wt>' hash-object '--' '<rel>' ...` over every landed path still on disk (one content hash per file). Fix post-landing seam failures in `share` inside `<repo_root>` — never re-apply from a `landed` worktree.
5. **Partial Phase B error recovery:** if an OS lock, AV or I/O error interrupts Phase B mid-landing, stop immediately (do not proceed to teardown), delete remaining unapplied temp `.patch` files, and report exact patches applied, files copied and remaining files so the user can inspect or revert cleanly.

## 2. Fail-Closed Link / Reparse-Point Pre-Scan (before `git worktree remove --force`)

Before asking to remove `'<wt>'` (with `cwd` in `<repo_root>`), prove zero dangerous directory junctions/untracked symlinks **without traversing targets** (abort on any match, error, CLM, EDR block, `PathTooLongException`, access denial or missing path):

- **Windows (PowerShell or Git Bash):** checks for **directory reparse points** (`Directory + ReparsePoint` — catches every NTFS junction and directory symlink without blocking tracked `mode 120000` file symlinks or regular-file OneDrive placeholders; note OneDrive cloud *folders* carry `Directory + ReparsePoint` and intentionally fail closed to the user).
  - *Shared core block* (input `$w`):
    ```powershell
    $ErrorActionPreference = 'Stop'
    if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'CLM' }
    $wtN = [IO.Path]::GetFullPath($w)
    if ($wtN.Length -gt 3) { $wtN = $wtN.TrimEnd('\') }
    if (-not [IO.Directory]::Exists($wtN)) { throw "Missing: $wtN" }
    $dirReparse = [IO.FileAttributes]::Directory -bor [IO.FileAttributes]::ReparsePoint
    $q = New-Object Collections.Generic.Queue[string]; $q.Enqueue($wtN); $n = 0
    while ($q.Count -gt 0) {
      $p = $q.Dequeue(); $a = [IO.File]::GetAttributes($p)
      if (($a -band $dirReparse) -eq $dirReparse) { throw "DirReparsePoint: $p" }
      $n++
      if (($a -band [IO.FileAttributes]::Directory) -ne 0) {
        foreach ($e in [IO.Directory]::EnumerateFileSystemEntries($p)) { $q.Enqueue($e) }
      }
    }
    if ($n -lt 1) { throw 'Empty' }
    Write-Output "OK ($n)"
    ```
  - *PowerShell tool:* check `if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'CLM' }` first, then set `$w = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($wt)` and run the core block (require `OK (<N>)` and zero errors).
  - *Git Bash* (UTF-16LE Base64 `-EncodedCommand` from single-quoted heredoc — require exit `0` and `OK (`; if enterprise EDR blocks `-EncodedCommand` or `iconv` is missing, fail closed and hand `<wt>` to the user or use the exposed `PowerShell` tool):
    ```bash
    b64="$(iconv -f UTF-8 -t UTF-16LE <<'PS' | base64 | tr -d '\r\n'
    try {
      $w = $env:WT
      # paste Section 2 core block verbatim
    } catch { Write-Error $_ -ErrorAction Continue; exit 1 }
    PS
    )"
    WT="$(cygpath -wa -- "$wt")" powershell.exe -NoProfile -EncodedCommand "$b64"
    ```
- **macOS:** no scan. POSIX `git worktree remove --force` uses `lstat`+`unlink` and never traverses symlink targets.
- If any disallowed link/reparse point is found, scan exits non-zero, Windows output lacks `OK (<N>)`, or `powershell.exe`/`FullLanguage` is unavailable on Windows: **stop** and hand `<wt>` to the user for manual unlinking/removal. Never run `git worktree remove --force` on an unscanned or flagged worktree.

## 3. Safe Teardown Sequence

Operate **only** on Roster rows in state **`landed`** (verified landed and seam-checked) or **explicitly rejected by the user**. **Skip and leave intact** all `stopped`, `blocked`, `pending`, in-flight, and non-Roster worktrees and branches (never delete a worktree as a pause). Ensure shell `cwd` is `<repo_root>`, never inside a worktree.

1. Run `git -C '<repo_root>' worktree list --porcelain` and match **only** eligible (`landed` or user-rejected) Roster worktrees (on Windows, normalize `/` vs `\` and compare case-insensitively so `C:/...` matches `c:\...`).
   - **`prunable` entry** (its directory is gone, so nothing is left to scan or remove): leave it and its branch out of the batch and report both to the user; `git worktree prune` clears the metadata.
   - **Auto-removed worktree orphan-branch check:** for any eligible (`landed` or user-rejected) Roster worktree absent from porcelain output (auto-removed by Claude Code), probe its recorded swarm branch via `git -C '<repo_root>' show-ref --verify --quiet 'refs/heads/<name>'` (skipping any ref starting with `-`). If the orphan branch still exists, keep it for Step 3's batched `branch -D` confirmation; otherwise mark the row `removed`.
2. For each remaining eligible (`landed` or user-rejected) Roster worktree:
   - **Verify zero unlanded changes:** because landing copies without cleaning `'<wt>'`, every `landed` worktree remains dirty with its landed edits. Run the three commands of its landed snapshot (Section 1 Phase B step 4) again and require the same output: `status` and `HEAD` show a new path or commit, and only the hashes show a landed file that was edited again (its `status` line stays the same). A worktree that differs stays intact and out of the batch; report it with the paths that differ. For user-rejected pieces, list what is discarded.
   - Inspect porcelain `locked` status and swarm-created `branch refs/heads/<name>` lines (strip `refs/heads/`; skip `detached HEAD`, non-swarm branches, and any ref starting with `-`).
   - Run the Section 2 fail-closed link/reparse-point pre-scan.
3. Ask the user **once** for the clean batch (`AGENTS.md` Safety confirmation), stating:
   - **every exact quoted command** to execute (single-quoted literals):
     1. `git -C '<repo_root>' worktree unlock '<path>'` (only for `locked` entries),
     2. `git -C '<repo_root>' worktree remove --force '<path>'` (in Git 2.36+, single `--force` removes both unclean and submodule worktrees once unlocked),
     3. `git -C '<repo_root>' branch -D '<name>'` (for each eligible swarm-created non-detached branch, including any eligible orphan branch found in Step 1),
   - blast radius: permanently destroys all uncommitted edits inside those worktrees **and** all unmerged commits on those branches,
   - any unknowns (OS file locks, Git `< 2.36` submodule removal limits, rejected partial edits being discarded).
   Stop and wait for confirmation. One answer covers exactly the commands listed, each once (`AGENTS.md`: a confirmation covers the exact action stated). A command not in the list, a wider path, or a retry after a failure needs a new confirmation.
4. After confirmation:
   - Right before each removal, repeat Step 2's snapshot comparison for that `landed` worktree; one that changed while the question was open is skipped, kept intact and reported.
   - Run the exact confirmed `worktree unlock` (if locked) and `worktree remove --force` commands. Re-run `git -C '<repo_root>' worktree list --porcelain`.
   - Run each confirmed `git -C '<repo_root>' branch -D '<name>'` **only** after verifying its worktree is gone from porcelain output (slash-normalized, case-insensitive on Windows; skip any failed removal). Mark confirmed entries `removed`.
5. **Surviving locked or unremovable directory (Windows or macOS):** if `git worktree remove --force` fails (IDE/`tsserver`, Defender, Spotlight, open terminal, or Git `< 2.36` with initialized submodules), **stop and report its exact path to the user**. **Never** run `rm -rf`, `Remove-Item -Recurse` or `rd /s` on a surviving worktree directory.
