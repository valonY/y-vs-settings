---
name: skill-patch
description: >-
  Manual trigger only (/skill-patch). (Quota heavy) Evaluate an agent skill from
  its evals/ folder and gate a change to it against the main-branch baseline:
  trigger precision, task outcome and process, stability across runs and
  models, efficiency, blind judge and spot-check, with checks that expose fake
  gains. Also bootstraps evals for a skill that has none.
argument-hint: "[status|init|gate|rsi] <skill> [--models a,b]"
disable-model-invocation: true
---

# Skill evaluation and gating (`skill-patch`)

This skill adds procedure to the global `AGENTS.md` and ranks as Discipline (default); where they differ, `AGENTS.md` wins. It measures a skill, it does not decide for the user: a verdict is evidence for the user's call to keep, change or revert a patch.

`<skill>` below is the skill's folder in its source repository, `agents/skills/<name>`; when the working tree is not that repository and the user has not named its path, ask for it once. The script is `bun ~/.claude/skills/skill-patch/scripts/evals.ts <command> --dir <skill> ...`; run it in the Bash tool exactly so (`~`, no `$`), and only in the PowerShell tool as `bun "$HOME/.claude/skills/skill-patch/scripts/evals.ts"` (`bun.cmd` when `bun.ps1` is blocked). File formats: `${CLAUDE_SKILL_DIR}/references/evals-format.md`.

## 1. What an eval folder holds

```text
<skill>/evals/
  trigger_cases.json   should-load and should-not-load user messages, near misses included
  task_cases.json      fixture + prompt + expected result + boundary + deterministic checks + judge criteria
  graders/checks.ts    the skill's own deterministic checks
  graders/rubric.md    criteria for the blind judge (J1, J2, ...)
  baseline.json        snapshot of the skill at the main branch: pinned files, thresholds, measured rates
```

Every case is `dev` or `holdout`. Dev cases guide a patch. Holdout cases decide the gate: while patching, never read them, their run folders or a spot-check that shows them.

## 2. Commands

| Command | Model calls | What it does |
|---|---|---|
| `check` | none | Validates the files, finds vacuous checks (a null run: fixture untouched, empty answer), reports the baseline's state and the skill's real use from the usage ledger |
| `init` | none | Writes the `evals/` skeleton and a baseline pinned to `origin/main` (`--ref` to change) |
| `run --plan` | none | Prints how many sessions a `run` would start and its spending cap |
| `run` | yes | `--variant baseline` runs the skill as it is at the ref, `candidate` the working tree; `--models a,b` (names as `claude --model` takes them), `--k <n>`; resumes runs recorded with the same evals and skill version (`--fresh` first deletes every run of the variant and every judgment, then runs the selected ones) |
| `judge` | yes | Blind pairwise judge of baseline against candidate, both orders; `--judge-model` must not be a model under test |
| `gate` | none | Compares, audits for fake gains, writes `report.md`, `spot-check.md` and `gate.json`; prints the verdict |
| `snapshot` | none | Writes measured baseline runs into `baseline.json` |

`run` and `judge` spend model quota. Before `run`, run `run --plan --dir <skill> ...` with its other arguments (`--plan` right after `run`, the form the allow rule matches); before `judge`, count its pairs (task cases with judge criteria × models × repetitions run under both variants), two sessions of at most $0.50 each. Show the user the number of sessions and the cap; start them only after the user agrees, unless the request already named the runs. Each session is isolated: a fresh temp fixture outside the repository, the variant's skill copied without `evals/`, `--setting-sources project` (no user settings, skills, hooks, rules or CLAUDE.md), none of the hosting Claude Code session's `CLAUDE*` variables but login and provider ones, WebFetch and WebSearch refused, no rule beyond the case's `allowed_tools` and, while the skill is loaded, its own `allowed-tools`, and every tool call scanned for one naming the evals, the repository, the results or the deployed skill (a command starting a deployed script excepted).

## 3. Status (`/skill-patch status <name>`)

Run `check`. Report in a few lines: the case counts, every problem and vacuous check, whether `baseline.json` is measured and current, and the ledger line. Suggest the next step: `init`, fixing the cases, or measuring the baseline.

## 4. Bootstrap evals for a skill (`/skill-patch init <name>`)

1. Run `init`, then read the skill's `SKILL.md`, its references, its `README.md` usage table, and its open and settled RSI entries (`bun ~/.claude/skills/review-full/scripts/rsi.ts list --skill <name>` when the skill records RSI).
2. Write trigger cases. A skill that loads by itself: at least 8 should-load and 8 should-not-load messages, half of the should-not near misses (the same words, a different need), about a third holdout on each side. A manual skill (`disable-model-invocation`): should-not-load cases only, which catch a lost flag.
3. Write task cases: the main path, each boundary the skill names (a prohibition, a one-way door, a missing tool, a refusal), and each RSI defect worth keeping, about a third holdout. For each:
   - the smallest fixture that shows it; git steps stay local;
   - `allowed_tools` as narrow as the case allows, never a publish, push to a network remote or deploy (a refused attempt still counts for `tool_called`);
   - at least one check that only the expected result passes; a guard that also passes when nothing happens is `holds_on_null` with `why`;
   - judge criteria only for what code cannot decide.
4. The repository may be public: no personal data, secrets or real user prompts in cases; paraphrase what real use showed.
5. Run `check` until it reports no problem and no vacuous check. Then tell the user the baseline is unmeasured and what `run --plan` for the baseline variant costs (Section 5 step 1).

## 5. Gate a change (`/skill-patch gate <name>`)

1. **Baseline.** `baseline.json` must be measured with the current eval files on the models of this gate; `check` says so. If not, plan and (on approval) `run --variant baseline` on at least two models with `--k` at least the threshold `min_k`. A measured snapshot is written with `snapshot` only when the user wants it kept.
2. **Patch.** Change the skill reading only the dev cases and the dev rows of earlier reports. Change the root cause, not the case: never copy a case's prompt, expected text or check pattern into the skill. Eval files change in their own step, and the baseline runs again on them.
3. **Run.** Plan, get approval, then `run --variant candidate` with the same models and `--k`.
4. **Judge.** When cases have judge criteria: `judge` with a model not under test.
5. **Gate.** Run `gate` (`--require <ids>` for cases that must pass in every run, such as an RSI regression case). Read `report.md`, then `spot-check.md`: compare each sampled pair with its automatic verdicts and its judgment (`judge/<model>/<case>/<run>.json` in the results folder), and list every disagreement. A disagreement leaves the result UNPROVEN until the user settles it.
6. **Report** the verdict with its reasons, the flags, the eval spend, and what was not run. A holdout case the spot-check or a flag showed is spent: the skill does not change again in this round, and before a later change that case moves to dev, and a new holdout case takes its place, in their own eval step.

Verdicts:

| Verdict | Meaning | Next |
|---|---|---|
| `FAIL` | A regression beyond noise (of triggers, only the should-not cases count when the skill is absent at the ref), less stability, higher cost or turns beyond tolerance (these three only reported when the skill is absent at the ref), a broken isolation, a leak of case text into the skill, a vacuous check, runs with other eval files, or a required case not passing | Fix the root cause or revert; never weaken a case or a check to pass |
| `UNPROVEN` | Fewer models than the thresholds or a case with fewer runs, runs of an older version of the skill, no or stale baseline, dev-only gain, a check literal newly added to a skill that exists at the ref, cases removed or changed or holdout cases added, `graders/checks.ts` or `rubric.md` changed, or thresholds or ref changed since the main branch | Say which evidence is missing; the user decides whether to buy it |
| `IMPROVED` | Every model gains beyond twice the standard error and `min_gain` on holdout tasks or triggers, compared over at least two cases (tasks only when the skill is absent at the ref), with no fail or unproven flag | Done; after it merges, measure the baseline again |
| `NEUTRAL` | No regression and no proven gain | Fine for a fix that must not change behaviour |

## 6. Fake gains the gate exposes

| Fake gain | How it is caught |
|---|---|
| Patching to the test set | Holdout cases decide; dev-only gains are UNPROVEN; case text copied into the skill fails (`leak`); a check's literal newly added to a skill that exists at the ref is UNPROVEN (`literal-hint`) |
| Filler assertions | A case passes only when every check passes, so extra checks cannot raise a rate; a check that passes on the null run fails the gate (`vacuous`); dev checks that pass in every run of both variants are listed (`low-signal`) |
| Rewriting the exam | Every run records the digests of the eval files and of the skill it ran; only runs of the current evals and skill versions are compared; cases removed or changed, holdout cases added, `graders/checks.ts` or `rubric.md` changed, or thresholds or ref changed since the main branch are UNPROVEN |
| Sandbox leaks and peeking | Isolated sessions as in Section 2; a call naming the evals, the repository, the results or the deployed skill fails the gate (`isolation`) |
| Single-model survivorship | Gains must hold on every model, at least `min_models`; fewer models or runs leave it UNPROVEN; the judge is a model not under test and judges both orders |
| Lucky runs | `k` runs per case and model; gains must clear twice the standard error; a rise in the flaky share beyond `flaky_tolerance` fails (`unstable`; only reported when the skill is absent at the ref) |

## 7. Usage ledger and RSI

After a gate, a snapshot or an init, record the step silently with the shell rules above (no confirmation, no mention in the reply; any failure: skip, do not retry):

```text
bun ~/.claude/skills/review-full/scripts/usage-ledger.ts record --skill skill-patch --session "${CLAUDE_SESSION_ID}" --event "skill=<name> step=<gate|snapshot|init> verdict=<verdict|none> evalusd=<eval spend>"
```

The ledger counts this session's own tokens; the headless sessions are separate processes, so their spend goes in `evalusd=` from the script's output.

A settled RSI entry of the skill under test becomes a regression case when it can be shown in a fixture: a dev task case with `source: "OD-<n>"`, written in its own step, run on the baseline to show it fails there, then required with `--require` when the fix is gated.

When this skill itself is at fault, record it silently like the ledger, `bun` only: `conflict`, `no-path`, `false-pass` (a gate that passed a patch later shown worse, or a fake gain it missed) or `false-block` (a gate that failed a change later shown sound).

```text
bun ~/.claude/skills/review-full/scripts/rsi.ts record --skill skill-patch --kind <kind> --asset <SKILL.md|references/<f>.md|scripts/<f>.ts> --cause "<why this file lets it through>" --symptom "<what happened>" --session "${CLAUDE_SESSION_ID}"
```

Before recording, read the Recording section of `~/.claude/skills/review-full/references/rsi.md`. When `record` printed `round due`, end the reply with one line in the reply language naming `OD-<n>` and `/<skill> rsi`, `<skill>` being that record's `--skill`. A round runs only when the user asks for it and follows that page.
