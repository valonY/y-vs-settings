# Windows Shells & Offline CLI Reference

Read once on **Windows** before briefing. Even when `claude` launches from `cmd.exe`, Claude Code executes shell commands via `Bash` (Git Bash) or `PowerShell` (CMD rules below apply to `cmd /c`, `.cmd`, and `.bat`). If both `PowerShell` and `Bash` are exposed, pick **one** shell for the session (**prefer `Bash`** — UTF-8 native and immune to PS 5.1 CP936), inject only that shell's block below, into the brief of each worker that runs a shell (`SKILL.md §4` Worker Rule 2), and forbid workers from calling the other shell tool. Always expand `raw git` from `SKILL.md` verbatim.

## 1. Windows Raw Git Wrapper & PowerShell 5.1 Encoding

Wrap `SKILL.md`'s `<raw_git>` (prefix `rtk proxy ` before `git` when RTK is active) so VS Code `GIT_ASKPASS` and Git `< 2.46` terminal prompts never block headless calls:

- **PowerShell:** PowerShell `$env:*` is process-global (not scoped by `& { ... }`), `finally` resets `$?` to `$true`, and each Claude Code `PowerShell` tool call runs in a fresh process (local variables do not persist across calls). Always save/restore `$env:` in `try/finally`, run `<raw_git>` inside `& { $ErrorActionPreference = 'Continue'; ... }`, capture `$rc` without polluting stdout, and propagate non-zero exit codes:
  ```powershell
  $global:LASTEXITCODE = $null; $rc = 1
  $a = $env:GIT_ASKPASS; $p = $env:GIT_TERMINAL_PROMPT
  try {
    $env:GIT_ASKPASS = ''; $env:GIT_TERMINAL_PROMPT = '0'
    & { $ErrorActionPreference = 'Continue'; <raw_git> ... }
    $rc = if ($null -eq $LASTEXITCODE) { 1 } else { $LASTEXITCODE }
  } finally { $env:GIT_ASKPASS = $a; $env:GIT_TERMINAL_PROMPT = $p }
  if ($rc -ne 0) { exit $rc } # standalone call; in multi-step scripts check $rc instead of exit
  ```
- **Git Bash:** put env prefixes **before** `rtk proxy` (never `rtk proxy GIT_ASKPASS= git ...`):
  ```bash
  GIT_ASKPASS= GIT_TERMINAL_PROMPT=0 <raw_git> ...
  ```

- **Redirected PowerShell 5.1 & Chinese / non-ASCII paths (OEM CP936/GBK):**
  - Never set `[Console]::OutputEncoding` unconditionally (throws `The handle is invalid` on redirected stdout).
  - Under `FullLanguage` only, `$OutputEncoding` controls **stdin** sent to native exes (not git stdout):
    ```powershell
    if ($ExecutionContext.SessionState.LanguageMode -eq 'FullLanguage') {
      if (-not [Console]::IsOutputRedirected) { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) }
      $OutputEncoding = [Text.UTF8Encoding]::new($false)
    }
    ```
  - **Non-ASCII `<tmpbase>` (`SKILL.md`; e.g. a CJK user name in `C:\Users\张伟\...`):** printing `$absFile`/`$abs_patch` to redirected PS 5.1 stdout corrupts the path under CP936. Without `Bash`, keep temp-file creation, consumption, and deletion inside **one** PowerShell script call (never print a CJK temp path to stdout for reuse in a later tool call).
  - When redirected PS 5.1 decodes non-ASCII `git` stdout under CP936/GBK (`rev-parse --show-toplevel`, `rev-parse --git-path`, `status`, `ls-files`, `worktree list`):
    1. Prefer `Bash` if exposed (UTF-8 native).
    2. For `git diff` / `git log`: write via `"--output=$absFile"` under an ASCII `<tmpbase>`, inspect with built-in `Read`, and delete `$absFile`.
    3. For `rev-parse` / `status` / `ls-files` / `worktree list` in `FullLanguage` PS 5.1: capture via `[Diagnostics.Process]` with `WorkingDirectory = $PWD.ProviderPath`, `UseShellExecute = $false`, `RedirectStandardOutput = $true`, `StandardOutputEncoding = [Text.UTF8Encoding]::new($false)`, `.Arguments` string (PS 5.1 has no `.ArgumentList`; quote paths with spaces and escape any trailing `\` before `"`), and child env `$psi.EnvironmentVariables.Remove('GIT_ASKPASS'); $psi.EnvironmentVariables['GIT_TERMINAL_PROMPT'] = '0'`. Read stdout to EOF before `WaitForExit()` (do not synchronously redirect stderr), then **verify `if ($proc.ExitCode -ne 0) { throw "git failed (exit $($proc.ExitCode))" }`** (`[Diagnostics.Process]` does not update `$LASTEXITCODE`). **Never** `Write-Output` captured non-ASCII text back to CP936 stdout — consume it in-script, or (on an ASCII `<tmpbase>`) write `[IO.File]::WriteAllText($absFile, $stdout, [Text.UTF8Encoding]::new($false))`, `Read` it, and delete `$absFile`.
    4. Under `ConstrainedLanguageMode` (WDAC/AppLocker) without `Bash`, stop and flag potential CP936 path mojibake to the user.

## 2. Offline / Restricted-Network CLI Flags

Prefer built-in `Read`, `Edit`, `Write`, `Glob` and `Grep`. Never install packages, run `git fetch`/`git submodule update`, or access external URLs. Return `[blocked]` immediately if a local dependency is missing.

*(PowerShell uses `.cmd`/`.bat`/`.exe` to avoid `.ps1` ExecutionPolicy `Restricted`/`AllSigned` blocks; Git Bash uses `.cmd`/`.bat` for Java wrappers if CRLF breaks `sh`. Gradle `--no-daemon` and .NET `-nr:false` / `--disable-build-servers` prevent lingering background build daemons from locking Windows files.)*

| Ecosystem | PowerShell (PS 5.1 / 7) | Git Bash |
|---|---|---|
| Node / npm | `npm.cmd run <script>`, `.\node_modules\.bin\<tool>.cmd`, `npx.cmd --no '--' <cmd>` | `npm run <script>`, `./node_modules/.bin/<tool>`, `npx --no -- <cmd>` |
| pnpm / Bun | `pnpm.cmd exec <cmd>`, `bun.exe --no-install run <script>` (or `bun.cmd` when installed via npm; never bare `bunx`) | `pnpm exec <cmd>`, `bun --no-install run <script>` (never bare `bunx`) |
| Python | `.\.venv\Scripts\<tool>`, `uv run --offline --no-sync ...` | `./.venv/Scripts/<tool>`, `uv run --offline --no-sync ...` |
| Rust | `cargo --offline ...` | `cargo --offline ...` |
| Java | `.\mvnw.cmd -o` / `.\gradlew.bat --offline --no-daemon` (if cached; else `mvn.cmd -o` / `gradle.bat --offline --no-daemon`) | `./mvnw -o` / `./gradlew --offline --no-daemon` (or `.cmd`/`.bat` on CRLF; else `mvn -o` / `gradle --offline --no-daemon`) |
| .NET | `dotnet build --no-restore -nr:false`, `dotnet test --no-restore -nr:false` (.NET 7+: `--disable-build-servers`) | `dotnet build --no-restore -nr:false`, `dotnet test --no-restore -nr:false` (.NET 7+: `--disable-build-servers`) |
| Go (1.21+) | Use §1's `try/finally` + `$ErrorActionPreference = 'Continue'` + `$rc` propagation to set/restore `$env:GOPROXY='off'`, `$env:GOTOOLCHAIN='local'`, `$env:GOSUMDB='off'` around `go test ...` | `GOPROXY=off GOTOOLCHAIN=local GOSUMDB=off go test ...` |

*Via `cmd /c` / CMD:* drop single quotes around `--` (`npx.cmd --no -- <cmd>`) and quote assignments (`set "GOPROXY=off" && set "GOTOOLCHAIN=local" && set "GOSUMDB=off" && go test ...` — spaces before `&&` corrupt `GOTOOLCHAIN`).

## 3. Injectable Per-Shell Hygiene Blocks (inject active shell only)

### If active shell is `PowerShell` (PS 5.1 safe)

- Use **only** `PowerShell` (never call `Bash`). Use §1's expanded PowerShell raw `git` wrapper (never prefix `GIT_TERMINAL_PROMPT=0 git`, and never mutate `$env:` without `try/finally` restore + `$rc` propagation).
- Never set `[Console]::OutputEncoding` unconditionally; follow §1's `FullLanguage` + CP936 rule for non-ASCII `git` output and a non-ASCII `<tmpbase>`.
- Never pipe diffs (`git diff | git apply`) or use `>`/`Out-File` for patches/UTF-8 (PS 5.1 writes UTF-16 LE BOM — use `git diff "--output=$absFile"` or built-in `Write`).
- Never use `&&` or `||` (unsupported in PS 5.1). **Separate native exes from cmdlets:**
  - *Native exes* (`git`, `cargo`, `npm.cmd`, `dotnet`): in redirected PS 5.1, benign stderr sets `$? = $false` and throws under `$ErrorActionPreference = 'Stop'`. Run inside `& { $ErrorActionPreference = 'Continue'; <native-cmd> }` after `$global:LASTEXITCODE = $null`, and check **only** `$LASTEXITCODE -eq 0` (`$null` catches command-not-found).
  - *PowerShell cmdlets* (`Push-Location`, `Copy-Item`, `New-Item`): use `-ErrorAction Stop` or check `$?` alone.
- Single-quote (`'...'`, escaping `'` as `''`) literal paths, refs, branches, `'--'`, and ranges (`'<base>..HEAD'`). Write each `git` pathspec as `':(literal)<path>'` so `[id]`/glob characters stay literal (it combines with `':(exclude,literal)<path>'`). Use `-LiteralPath` for `$`/`` ` ``/`[...]` paths (`Copy-Item`/`Move-Item -Destination` expands `[...]` in PS 5.1 — under `FullLanguage` use `[IO.File]::Copy($src, $dst, $false)` after resolving full paths via `$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath`, since `.NET [IO.*]` ignores `$PWD`; under CLM use built-in `Write`). Use `$null`.
- Put temp files under `SKILL.md`'s `<tmpbase>` (never `$env:TEMP` or `/tmp/...`). Quote `"--output=$absFile"` as one token.
- Run a native command inside a worktree without leaving `cwd` stuck, crashing on benign stderr, or masking failure:
  ```powershell
  $global:LASTEXITCODE = $null
  Push-Location -LiteralPath '<wt>' -ErrorAction Stop
  try {
    & { $ErrorActionPreference = 'Continue'; <native-cmd> }
    if ($LASTEXITCODE -ne 0) { throw "Command failed (exit $LASTEXITCODE)" }
  } finally { Pop-Location }
  ```
  *(For a PowerShell cmdlet inside `<wt>`, run `<cmdlet> -ErrorAction Stop` inside `try` without checking `$LASTEXITCODE`.)*
- **Untracked link check** (each `??` leaf and its parent dirs; CLM-safe): require `-not ((Get-Item -Force -LiteralPath '<p>' -ErrorAction Stop).Attributes -match 'ReparsePoint')`; a throw fails closed.
- Leave zero background daemons, watchers or dev servers running (use Gradle `--no-daemon`, .NET `-nr:false` / `--disable-build-servers`).

### If active shell is `Bash` (Git Bash)

- Use **only** `Bash` (never call `PowerShell`). Use §1's expanded Git Bash raw `git` wrapper (`GIT_ASKPASS= GIT_TERMINAL_PROMPT=0 [rtk proxy] git ...`).
- Never invoke `pwsh`/`powershell` from inside `Bash` in a worktree (worktree guard).
- Single-quote (`'...'`, escaping `'` as `'\''`) every literal path, ref, branch, `'--'` and range (`'<base>..HEAD'`) so `$`/backticks do not expand; use `"$var"` only for variable expansion; write each `git` pathspec as `':(literal)<path>'` so `[id]`/glob characters stay literal; keep paths forward-slash (`git rev-parse --show-toplevel` / `cygpath -m`).
- Use `/dev/null` (`NUL` **only** inside `cmd /c`, never in Git Bash where `> NUL` creates a reserved `nul` file).
- Prefix Windows slash-flags with `MSYS_NO_PATHCONV=1`. Put temp files under `SKILL.md`'s `<tmpbase>`, already passed through `cygpath -m` (never pass `/tmp/...` to built-in `Read` or to `git` under `MSYS_NO_PATHCONV=1`).
- Run commands inside a worktree without moving `cwd`: `(cd '<wt>' && <cmd>)`.
- **Untracked link check** (each `??` leaf and its parent dirs; MSYS `test -L` alone misses NTFS junctions): run `P="$(cygpath -wa -- "$p")" powershell.exe -NoProfile -Command '$ErrorActionPreference="Stop"; if ((Get-Item -Force -LiteralPath $env:P -ErrorAction Stop).Attributes -match "ReparsePoint") { exit 2 }'` and require exit `0`; any other exit, or a missing `powershell.exe`, fails closed. This read-only check is the one exception to "never invoke `powershell`".
- Leave zero background daemons, watchers or dev servers running (use Gradle `--no-daemon`, .NET `-nr:false` / `--disable-build-servers`).
