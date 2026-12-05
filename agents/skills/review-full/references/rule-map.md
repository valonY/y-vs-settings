# Domain & Language Review Checklists

Defect checklists for Angle D: the compact sections below, plus the deep checklists under `rules/` that Section 1 routes to at `medium`+. Use Claude Code tools (`Read`, `Grep`, `Glob`) on clean working-tree targets, or `git-cross-platform.md` Section 4 canonical `show`/`grep` on non-`HEAD`/dirty targets.

## Checklist Principles

- **Bug and security focus**: report defects with concrete runtime, data, compatibility, or security impact. Skip formatting, import order, naming taste, and compiler/linter-owned checks unless a quoted trusted `CLAUDE.md`/`REVIEW.md` rule requires them.
- **Evidence before non-local claims**: verify callers, ownership, concurrency, types, and trust boundaries with `Read`/`Grep` (or `git-cross-platform.md` Section 4 canonical `show`/`grep` on non-`HEAD`/dirty targets) before claiming a race, null path, or attacker-controlled input.
- **Aligned severities**: map findings to the 4-tier scale (`critical`, `high`, `medium`, `low`) defined in `report-and-modes.md` Section 3.

## 1. Path Routing (Universal + Primary Language + Domain Overlays)

Normalize `\` to `/` before matching. For each manifest file, apply **Section 2 (Universal)** + **first matching Primary Language** + **ALL matching Domain Overlays** (overlays prevent language extensions from shadowing migrations, Gradle/Kotlin build scripts, or XML SQL mappers):

### Primary Language Match (First Match Wins)

| Repo-relative glob | Section |
|---|---|
| `**/*.{ts,tsx,js,jsx,mjs,cjs,mts,cts,vue,svelte}` | Section 3 — TypeScript / JavaScript / Frontend |
| `**/*.{py,pyi}` | Section 4 — Python |
| `**/*.go` | Section 5 — Go |
| `**/*.{java,kt,kts}` | Section 6 — Java / Kotlin |
| `**/*.cs` | Section 7 — C# / .NET |
| `**/*.{c,h,cpp,cc,cxx,hpp,hxx,rs}` | Section 8 — C / C++ / Rust |
| `**/*.{ps1,psm1,psd1,sh,bash,zsh,bat,cmd}` | Section 10 — Shell & PowerShell Scripts |
| Anything else | Section 2 — Universal only (plus Overlays below) |

### Domain Overlays (Apply ALL Matching Overlays on Top of Language Match)

| Repo-relative glob | Overlay Section |
|---|---|
| `**/migrations/**`, `**/Migrations/**`, `**/*.{sql,prisma}` | **Section 9 — SQL, Schemas & Migrations** |
| `**/*{mapper,Mapper,dao,Dao}*.xml` | **Section 6 (XML SQL `${}` vs `#{}`) + Section 9** |
| `**/build.gradle*`, `**/pom.xml`, `**/package.json`, `**/Cargo.toml`, `.github/workflows/**/*.{yml,yaml}`, `**/.gitlab-ci.yml`, `**/Jenkinsfile*`, `**/Dockerfile*`, `**/*.{tf,hcl,yml,yaml,json,toml,xml}` | **Section 11 — CI, Containers, IaC & Config** |

### Deep Checklists (`medium`+; First Match Wins)

On top of the sections above, each manifest file gets the first matching file below, read from the `rules/` directory next to this file. Read each distinct file once. No match: no deep checklist.

- **Role**: a deep checklist lists places to look in one language or file type. The Checklist Principles above still decide what is a finding: its spelling, naming, comment, and formatting items are findings only when a quoted trusted rule requires them.
- **Its own reporting notes** ("favor precision", "stay silent when context is unclear", "do not report X") scope its own items. They never suppress a defect that another angle or section finds, and never change this skill's levels, caps, or contracts: an unclear case still goes to Phase 3, which decides.
- **Source-tool leftovers**: the files were written for another review tool. `file_read` / `code_search` mean a revision-safe read / search, and `OCR` is that tool. Their severity words (`blocking`, `non-blocking`, `minor`), output grouping, and workflow steps do not apply: this skill's severities, report format, and phases do.
- **Source**: adapted from alibaba/open-code-review `internal/config/rules/system_rules.json` (Apache-2.0; licence text in `rules/LICENSE-open-code-review`), one Markdown file per rule entry. `rules/default.md` is its catch-all and is not routed: Section 2 replaces it. `rules/json.md` and `rules/yaml.md` hold only a key-spelling check and are not routed either.

| Repo-relative glob | Deep checklist |
|---|---|
| `**/*.properties` | `rules/properties.md` |
| `**/*{mapper,Mapper,dao,Dao}*.xml` | `rules/mapper_dao_xml.md` |
| `**/pom.xml` | `rules/pom_xml.md` |
| `**/build.gradle`, `**/build.gradle.kts` | `rules/build_gradle.md` |
| `**/package.json` | `rules/package_json.md` |
| `**/Cargo.toml` | `rules/cargo_toml.md` |
| `**/Move.toml` | `rules/move_toml.md` |
| `**/*.move` | `rules/move.md` |
| `**/composer.json` | `rules/composer_json.md` |
| `.github/workflows/**/*.{yaml,yml}` | `rules/github_workflows.md` |
| `.github/**/*.{yaml,yml}` | `rules/github_config.md` |
| `**/*.java` | `rules/java.md` |
| `**/*.go` | `rules/go.md` |
| `**/*.{ftl,ftlh,ftlx}` | `rules/freemarker.md` |
| `**/*.{hbs,mustache}` | `rules/handlebars_mustache.md` |
| `**/*.{jinja2,j2}` | `rules/jinja.md` |
| `**/*.pug` | `rules/pug.md` |
| `**/*.{ejs,liquid,njk}` | `rules/ejs_liquid_njk.md` |
| `**/*.{haml,slim}` | `rules/haml_slim.md` |
| `**/*.erb` | `rules/erb.md` |
| `**/*.ets` | `rules/arkts.md` |
| `**/*.astro` | `rules/astro.md` |
| `**/*.{ts,js,tsx,jsx,mjs,cjs,mts,cts,vue,svelte}` | `rules/ts_js_tsx_jsx.md` |
| `**/*.{kt,kts}` | `rules/kotlin.md` |
| `**/*.scala` | `rules/scala.md` |
| `**/*.{fs,fsi,fsx}` | `rules/fsharp.md` |
| `**/*.cs` | `rules/csharp.md` |
| `**/*.rs` | `rules/rust.md` |
| `**/*.{cpp,cc,cxx,hpp,hxx}` | `rules/cpp.md` |
| `**/*.c` | `rules/c.md` |
| `**/*.h` | `rules/cpp.md` when the repo has C++ sources, else `rules/c.md` |
| `**/*.{cu,cuh}` | `rules/cuda_hip.md` |
| `**/*.hip` | `rules/cuda_hip.md` |
| `**/*.{py,pyi,ipynb}` | `rules/python.md` |
| `**/*.{rb,rake}` | `rules/ruby.md` |
| `**/*.gemspec` | `rules/ruby.md` |
| `**/{Gemfile,Rakefile}` | `rules/ruby.md` |
| `**/*.{php,phtml}` | `rules/php.md` |
| `**/*.proto` | `rules/protobuf.md` |
| `**/*.po` | `rules/po.md` |
| `**/*.pot` | `rules/pot.md` |
| `**/*.{graphql,gql}` | `rules/graphql.md` |
| `**/*.prisma` | `rules/prisma.md` |
| `**/*.jl` | `rules/julia.md` |
| `**/*.R` | `rules/r.md` |
| `**/*.{tf,tofu,hcl,tfvars}` | `rules/terraform.md` |
| `**/*.bicep` | `rules/bicep.md` |
| `**/*.dhall` | `rules/dhall.md` |
| `**/*.nix` | `rules/nix.md` |
| `**/*.{hs,lhs}` | `rules/haskell.md` |
| `**/*.{nim,nims,nimble}` | `rules/nim.md` |
| `**/*.swift` | `rules/swift.md` |
| `**/*.nu` | `rules/nushell.md` |
| `**/*.elm` | `rules/elm.md` |
| `**/*.{jsonnet,libsonnet}` | `rules/jsonnet.md` |
| `**/*.zig` | `rules/zig.md` |
| `**/*.thrift` | `rules/thrift.md` |
| `**/*.{bzl,bazel,star}` | `rules/starlark.md` |
| `**/{BUILD,WORKSPACE}` | `rules/starlark.md` |
| `**/*.capnp` | `rules/capnp.md` |
| `**/*.{ml,mli}` | `rules/ocaml.md` |
| `**/*.{re,rei}` | `rules/ocaml.md` |
| `**/*.{v,sv,vh}` | `rules/verilog.md` |
| `**/*.{vhd,vhdl}` | `rules/vhdl.md` |
| `**/*.m` | `rules/objc.md` when the repo has `.h` files, else `rules/matlab.md` |
| `**/*.mm` | `rules/objc.md` |
| `**/*.sol` | `rules/solidity.md` |
| `**/*.vy` | `rules/vyper.md` |
| `**/*.rego` | `rules/rego.md` |
| `**/*.{glsl,hlsl,wgsl,metal}` | `rules/shader.md` |
| `**/*.{ps1,psm1,psd1}` | `rules/powershell.md` |
| `**/*.{clj,cljs,cljc,edn}` | `rules/clojure.md` |
| `**/*.sql` | `rules/sql.md` |

## 2. Universal Defect Checklist (All Files)

- **Control flow & boundaries**: inverted boolean/negation, off-by-one (`<` vs `<=`), empty collection/string indexing, zero/negative/NaN/overflow arithmetic, float exact equality (`==`), timezone/DST/UTC-vs-local assumptions.
- **Nullability & error handling**: unchecked nullable returns, swallowed errors/exceptions, fallback defaults hiding real failures, partial-failure state left dirty without rollback.
- **Contracts & compatibility**: changed parameter defaults, narrowed accepted inputs, changed error codes/response schemas/CLI flags, unused newly accepted parameters, unupdated callers (verify callers via `Grep` or `git-cross-platform.md` Section 4 canonical `grep`).
- **Resource lifecycle**: files, sockets, streams, DB connections/transactions, locks, timers, or subscriptions leaked on early returns or exception paths.
- **Security & trust boundaries**: untrusted input concatenated into SQL, shell commands, URLs, templates, HTML, or file paths (path traversal, symlink escape); missing authn/authz or tenant scoping; secrets/tokens/PII in logs, errors, or code; weak crypto/PRNG for security tokens.
- **Concurrency & ordering**: check-then-act races on shared mutable state, missing lock/atomic consistency, lock held across blocking I/O, non-idempotent retries or retry storms without backoff/timeout.
- **Cross-platform (Windows, macOS & Linux)**: hardcoded `/` vs `\` path splits, case-sensitivity mismatches (import/file casing that passes on case-insensitive Windows NTFS / macOS APFS but fails on Linux CI), CRLF/LF parsing breakage, non-UTF-8 Windows codepage defaults, GNU-only flags (`sed -i`, `grep -P`, `date -d`, `readlink -f`) failing on macOS BSD userland.

## 3. TypeScript / JavaScript / Frontend (React, Vue, Svelte)

- **Truthiness & coercion**: `if (val)` treating `0`, `""`, `false`, or `NaN` as missing; `==` loose coercion; `parseInt` without radix or accepting trailing garbage (`"12px"` -> `12`).
- **Async & Promises**: missing `await` (floating promises / unhandled rejections), `forEach(async ...)` not awaiting iterations, `Promise.all` failing fast without cleanup or sequential awaits in hot independent loops.
- **Types & runtime boundaries**: unsafe `as T` or `!` non-null assertions bypassing runtime validation at API/JSON/env boundaries; non-exhaustive discriminated-union switches.
- **Immutability & references**: mutating shared objects/arrays/props in place; prototype pollution via unguarded dynamic keys (`obj[userKey]`, `__proto__`/`constructor`/`prototype`).
- **UI frameworks**: conditional/loop React hooks; missing/wrong `useEffect` deps or missing cleanup (leaked listeners/timers/stale fetch race); render side effects; XSS via `dangerouslySetInnerHTML`, Vue `v-html`, Svelte `{@html}`, or unsanitized `javascript:` URLs.
- **Security**: `eval`, `new Function`, string `setTimeout`, shell interpolation in `child_process.exec`, ReDoS-prone nested quantifiers on untrusted input.

## 4. Python

- **Mutable defaults & binding**: `def f(x=[])` / `x={}` mutated across calls; class-level mutable attributes unintentionally shared across instances; late-binding loop variables in closures/lambdas.
- **Exceptions & validation**: bare `except:` catching `KeyboardInterrupt`/`SystemExit`; `except Exception: pass` hiding failures; `assert` used for runtime validation (stripped under `python -O`); losing original cause (`raise ... from err`).
- **Equality & boundaries**: `is`/`is not` on strings/ints/literals instead of `==`; `d[k]` on optional keys; iterator exhaustion on second pass; `//` floor division vs truncation on negatives.
- **Resources & Windows encoding**: `open()` without `with` or without explicit `encoding="utf-8"` (breaks on Windows legacy codepages like GBK/cp1252).
- **Concurrency & async**: blocking I/O (`requests`, `time.sleep`, sync DB/file ops) inside `async def`; unawaited `asyncio.create_task` without strong reference (GC cancellation) or exception retrieval; unsynchronized shared mutable globals across threads.
- **Security**: `subprocess` with `shell=True` + untrusted input; `pickle`/`marshal`/`yaml.load` (without `SafeLoader`) on untrusted data; SQL f-string/concatenation; `random` instead of `secrets` for tokens.

## 5. Go

- **Errors & panics**: ignored/overwritten errors; deferred `Close()`/`Rollback()`/`Commit()` error dropped on write paths; `%v` instead of `%w` when callers use `errors.Is`/`errors.As`; `panic`/`os.Exit` on recoverable request/library paths.
- **Nil & value semantics**: typed-nil in non-nil `error`/interface; writing to `nil` map; sending/receiving on `nil` channel; copying structs with `sync.Mutex`/`WaitGroup`/`Once`/`atomic` after first use; value receiver mutating copy; `sync.Once` caching failed init permanently.
- **Context & goroutines**: `context.Background()` dropping caller deadline/cancel on request path; leaked `WithCancel`/`WithTimeout` cancel func; goroutines blocking forever without cancellation/shutdown; `WaitGroup.Add` racing with `Wait`; loop-var capture (verify `go.mod` — pre-1.22 shares loop var).
- **Slices, resources & security**: `append` mutating aliased caller backing array; unclosed `http.Response.Body` or `sql.Rows` / missing `rows.Err()`; `defer` inside unbounded loops; `text/template` for HTML; `math/rand` for tokens; unsynchronized map access.

## 6. Java / Kotlin

- **Nullability & collections**: NPE from unboxed `Integer`/`Boolean` or Kotlin `!!`/Java platform types; modifying collection during iteration; `equals` without `hashCode` (or mutable map/set keys); `==` comparing boxed/String values instead of `.equals()`.
- **Resources & transactions**: streams/connections/cursors outside `try-with-resources` / `.use {}`; Spring `@Transactional` self-invocation bypass, private method annotation, or checked exceptions not rolling back; DB queries in loops (N+1) or unbounded `findAll()`.
- **Concurrency & security**: non-thread-safe shared fields (`SimpleDateFormat`, `HashMap`, mutable singleton bean state); Kotlin `GlobalScope` leak or blocking I/O on `Dispatchers.Default`/main; SQL/JPQL string concatenation (and MyBatis XML `${}` vs `#{}`); unsafe deserialization / XML XXE.

## 7. C# / .NET

- **Async & deadlocks**: `async void` outside top-level event handlers; `.Result`/`.Wait()` sync-context deadlocks; unawaited `Task` swallowing exceptions; missing `CancellationToken` propagation on I/O paths.
- **Disposal & lifetime**: `IDisposable`/`IAsyncDisposable` (`HttpClient` per-call socket exhaustion vs `IHttpClientFactory`, `DbContext`, streams, locks) missing `using`; DI captive dependency (scoped service inside singleton).
- **Correctness & security**: deferred LINQ enumerated repeatedly or after `DbContext` disposal; culture-dependent `string.Equals`/`ToLower` (`Ordinal` vs current culture); EF Core `FromSqlRaw` string interpolation (SQL injection); insecure `BinaryFormatter`/type-name deserialization.

## 8. C / C++ / Rust

- **C / C++**: buffer/slice out-of-bounds, off-by-one null terminator, use-after-free, dangling reference/iterator invalidation, double-free/missing RAII cleanup, signed integer overflow or signed/unsigned narrowing, uninitialized memory read, format-string injection, unsynchronized data races.
- **Rust**: `unsafe` lacking upheld soundness invariants (aliasing, alignment, lifetime, `Send`/`Sync`); `.unwrap()`/`.expect()`/index panic on reachable runtime/untrusted input; holding `MutexGuard`/`RefCell` borrow across `.await`; integer truncation/overflow via `as`.

## 9. SQL, Schemas & Migrations

- **Injection & scoping**: dynamic SQL concatenation; missing tenant/user `WHERE` scope on multi-tenant reads/updates/deletes; `UPDATE`/`DELETE` with missing or overly broad `WHERE`.
- **Migrations & rollouts**: non-backward-compatible drop/rename/type change breaking live app instances during rolling deploy; adding `NOT NULL` column without default/backfill; table-locking DDL (`ALTER TABLE`, `CREATE INDEX` without `CONCURRENTLY` on large tables); missing FK/hot-query indexes; missing transaction boundaries around multi-step data migrations.

## 10. Shell & PowerShell Scripts

- **PowerShell**: unquoted `@` splatting/hashtable collisions; unquoted commas splitting native args; PS 5.1 breaks (`&&`, `||`, `?:`, `??`); a bare `--` consumed when the callee is a PowerShell script or function (not a native `.exe`); missing `$ErrorActionPreference = 'Stop'` or unchecked `$LASTEXITCODE`; `Invoke-Expression` injection; destructive `Remove-Item -Recurse` on unchecked/empty paths.
- **Bash / `zsh` / POSIX / Batch**: unquoted `$var` word-splitting/globbing (`zsh` fails on unquoted globs with `nomatch`); missing `set -euo pipefail` or masked exit code in `local x=$(cmd)` / pipelines; GNU-only CLI flags (`sed -i` without backup ext, `grep -P`, `date -d`, `readlink -f`, `stat -c`) breaking on macOS BSD; CRLF breaking shebang/parsing on macOS/Linux/Git Bash; `cmd.exe` delayed expansion (`!var!` vs `%var%`) or unescaped `^`/`&`/`|` command injection.

## 11. CI, Containers, IaC & Config

- **CI workflows**: untrusted PR fields (`title`/`body`/`head.ref`) interpolated directly into `run:` shell commands (command injection); `pull_request_target` checking out untrusted PR head; overly broad `permissions: write-all`; unpinned mutable third-party actions on sensitive jobs; secrets echoed to logs.
- **Containers & IaC**: unnecessary `root` user; secrets baked into `ENV`/`ARG`/layers; wildcard IAM/security-group rules (`0.0.0.0/0` on admin/DB ports); public storage exposure; unintended stateful resource replacement/destruction.
- **Manifests & build/config (`package.json`, `pom.xml`, `build.gradle*`, `Cargo.toml`, JSON/YAML/XML)**: conflicting dependency ranges or risky unpinned overrides; committed debug flags, disabled TLS verification, wildcard CORS with credentials, duplicate YAML keys shadowing earlier values.
