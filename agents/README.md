# Agent configuration

Rules, skills and settings for Claude Code. `~` below means the user home
directory; on Windows `~/.claude` is `%USERPROFILE%\.claude`.

| Repo path | Put it at | Notes |
|---|---|---|
| `AGENTS.md` | `~/.claude/AGENTS.md` | Always-loaded core. It names the skill to load for each procedure and keeps the essential rules itself, so they hold when a skill does not load |
| (create on the target) | `~/.claude/CLAUDE.md` | Two lines: `@AGENTS.md` and `@RTK.md` (the second only where RTK is installed). Claude Code does not load a user-level `AGENTS.md` by itself |
| `rules/*.md` | `~/.claude/rules/` | Code rules: style, limits and gates. Their `paths` frontmatter loads them only when a matching source file is read or edited |
| `skills/*` | `~/.claude/skills/` | On-demand procedures: `code-change` (test-first and engineering), `handoff` (delegation and context moves), `conventional-commits` (writes the usage ledger after committing), `review-full` (code review; user-invoked only, subagent fan-out, writes the usage ledger; also holds the ledger script and the RSI script and round page that the other skills share), `swarm` (parallel agents; user-invoked only, quota heavy, writes the usage ledger with an estimate), `grilling` (interview about a plan or design; user-invoked only, read-only), `kpi` (report of the last n days of work, from the session transcripts and git history; user-invoked only, read-only), `gdd` (goal-driven development: a goal, a closed list of observable done-conditions with a proof for each, and an evidence ledger at close; loads itself for any work item beyond one obvious edit, writes a `.gdd.md` file only when the work must persist, writes the usage ledger at every close and before handing an unfinished item to another session), `skill-patch` (measures a skill with the eval set in its `evals/` folder: isolated headless runs of the main-branch baseline and the working-tree candidate, deterministic checks, a blind judge, and a gate against fake gains; user-invoked only, quota heavy), `ux-craft` (designing, building, polishing and reviewing user interfaces: visual hierarchy, surfaces, motion, ARIA and WCAG 2.2, with a read-only static audit and, when `ego-browser` is installed, a browser runtime check; writes the usage ledger at each close). `gdd`, `review-full`, `conventional-commits` and `ux-craft` have `evals/` folders. `gdd`, `review-full`, `conventional-commits`, `swarm`, `skill-patch` and `ux-craft` each keep a queue of their own defects for RSI rounds in `~/.claude/skills/<skill>/.config/rsi/`, which a redeploy must keep |
| `settings.permissions.json` | merge into `~/.claude/settings.json` | Technical enforcement for the Safety rules; its `allow` rules let seven scripts run without a prompt: the usage-ledger script's `record` command, the `kpi` digest script, the `gdd` script `gdd.ts`, the shared RSI script `rsi.ts`, the `skill-patch` script `evals.ts` for `run --plan`, and the `ux-craft` scripts `ux-audit.ts` and `ux-runtime-eval.ts` |
| `check-deployment.ts` | (stays in this repository) | Run it on the target machine after deploying: `bun agents/check-deployment.ts`. See Deployment check below |

## Notes

- **Usage ledger.** Every `/review-full` and `/swarm` run, every
  `conventional-commits` Write run that creates commits, every `gdd`
  close or hand-off to another session, every `skill-patch` gate, snapshot or
  init, every `ux-craft` Build, Polish or Review close, and every RSI round, silently appends one line to
  `~/.claude/usage-ledger.jsonl`:
  time, event, cost (token counts per model, read from the session transcript
  and its subagents), timing and signature (signer `user@host` plus a SHA-256
  chain hash). Timing gives the run's start and end, elapsed, blocked and
  active seconds, and each block with its time and kind: `user-wait` (turn
  ended, waiting for the next message the user sends; a turn that a background
  task, a subagent hand-back or the host starts is no wait), `ask-user`, `permission-prompt`,
  `denied`, `interrupt`, `usage-limit`. Blocked time is the union of the
  blocks. Blocks come from the session transcript, and from its subagents'
  transcripts only questions, permission prompts and refusals; a
  `permission-prompt` block runs from the call to its result, so it includes
  the approved call's own run time. Rows a forked session copied from its
  parent, its subagents' transcripts included, carry the parent's session id
  and are not read. A
  run that passes `--estimate <minutes>` (`gdd` from its contract, `swarm`
  from its ledger) also
  gets `estimate_minutes` and `estimated_end`; compare the estimate with the
  active time. A commit line lists each commit as `<type>/<scope>=<sha7>` and counts
  the session since its previous ledger line, so summing a session's lines
  never counts a message twice; join on the SHA with `git log` to audit a
  change. Several commits of one run share one line. Rewriting those commits
  later (amend, rebase) changes their SHAs. The count stops before the message
  that runs the script, so that message is usually not counted. The file is local and is not part of
  this repo. Check the chain with
  `bun "$HOME/.claude/skills/review-full/scripts/usage-ledger.ts" verify`
  (`node` 24 or later works too). The script knows no prices: to get a dollar figure,
  create `~/.claude/usage-ledger.prices.json` (UTF-8) as
  `{"<model id>": {"input": n, "output": n, "cache_read": n, "cache_write": n}}`
  in USD per million tokens. The hash chain shows an edited line and a line
  removed from the start or the middle. It does not show lines removed from
  the end, a deleted file, or a rewrite of the whole file.
- **RTK.** `CLAUDE.md` imports `@RTK.md`. A relative import resolves from the
  file that contains it, so it expects `~/.claude/RTK.md`, which `rtk init -g`
  creates. Keep only one `@RTK.md` line: if `rtk init` already added it, do not
  add a second.
- **caveman, RTK, graphify.** Each is installed on the target machine with its
  own installer and activates through its own hook or skill. `AGENTS.md` does
  not repeat their usage rules. If caveman does not activate by itself at
  session start, add a line to `~/.claude/CLAUDE.md` that tells Claude to
  invoke `/caveman` at the start of every session.
- **Permissions.** `deny` blocks `--no-verify` on git commands. `ask` prompts
  before a force push, `git reset --hard` and a recursive delete. The
  `PowerShell(...)` rules mirror the `Bash(...)` rules because a Bash rule does
  not cover the PowerShell tool. Pattern rules are best effort, not a security
  boundary; the Safety rules in `AGENTS.md` still apply. The `deny` rule also
  blocks a commit whose inline message text contains `--no-verify`; pass such
  a message with `git commit -F <file>`. The `allow` rules let seven scripts
  run without a prompt: the usage-ledger script's `record` command, the
  `kpi` digest script, which only reads, the `gdd` script `gdd.ts`, which
  only reads, `rsi.ts` in `review-full`, which writes only the two files
  of the RSI queue of the deployed skill that `--skill` names, the
  `skill-patch` script `evals.ts` for `run --plan`, which only counts the
  sessions a run would start and prints its spending cap, and the `ux-craft`
  scripts `ux-audit.ts` and `ux-runtime-eval.ts`, which only read. The other
  `evals.ts` commands still prompt: `run` and `judge` spend model quota,
  `init` and `snapshot` write into the repository, and `check` and `gate`
  execute the eval set's own `graders/checks.ts`, which can run any command.
  They match only a `bun`, `bun.cmd` (Windows PowerShell when Bun is installed
  via npm) or `node` command on the deployed path; `gdd.ts`, `rsi.ts`,
  `evals.ts` and the `ux-craft` scripts have no `node` rule. The Bash tool (Git Bash on Windows) is the default shell. The
  `Bash(...)` rules write the path as `~/.claude/skills/<skill>/scripts/<script>`:
  Claude Code replaces `$HOME`
  in a command with the home path before it matches a rule, so a rule that
  spells `$HOME` never matches. The `PowerShell(...)` rules write
  `"$HOME/.claude/..."`, because Windows PowerShell passes `~` to a program
  unexpanded.
- **Deployment check.** After deploying, run `bun agents/check-deployment.ts`
  from this repository on the target machine. It compares the deployed files
  and the permission rules with the repository, runs the usage-ledger script,
  and runs the shell recipes of `conventional-commits` and `swarm` in every
  shell the machine has (bash or Git Bash, Windows PowerShell 5.1,
  PowerShell 7). When the `claude` CLI is on PATH it also starts short
  headless sessions to see whether the ledger command runs without a prompt:
  `--no-claude` skips them, and `--review-full` adds one headless
  `/review-full medium` run. The script writes inside a new directory under
  the system temp directory and its log beside that directory; the
  `/review-full` run, like any review, appends its line to the usage ledger.
  The last line of its output is the path of the full log.
