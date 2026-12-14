# Eval file formats

The scripts enforce these shapes (`scripts/cases.ts`); `evals.ts check` names every problem. IDs are lowercase letters, digits and hyphens, unique across both case files.

## `trigger_cases.json`

```json
{
  "skill": "<name>",
  "invocation": "auto",
  "cases": [
    { "id": "trg-commit-this", "split": "dev", "should_trigger": true, "query": "commit this", "why": "the plainest commit request" },
    { "id": "trg-explain-rebase", "split": "holdout", "should_trigger": false, "query": "what does git rebase do?", "why": "near miss: git words, no commit wanted" }
  ]
}
```

- `invocation`: `auto` when the model may load the skill by itself; `manual` when its frontmatter sets `disable-model-invocation` (then no `should_trigger: true` case).
- An `auto` skill needs at least 3 cases on each side and a holdout case on each side; Section 4 of `SKILL.md` asks for 8 a side.
- A trigger session gets no fixture and no tool beyond the defaults, at most 3 turns and $0.30. It passes when the session attempts to invoke the skill (a Skill tool call that names it, refused or not) exactly when `should_trigger` says. A baseline without the skill is not run: it has nothing to invoke.

## `task_cases.json`

```json
{
  "skill": "<name>",
  "cases": [
    {
      "id": "task-split-two-concerns",
      "split": "dev",
      "source": "seed",
      "prompt": "commit my changes",
      "invoke": "slash",
      "setup": [
        { "write": { "src/math.ts": "export const add = (a: number, b: number) => a + b;\n" } },
        { "git": ["init", "-q"] },
        { "git": ["add", "-A"] },
        { "git": ["commit", "-qm", "initial fixture"] },
        { "write": { "src/math.ts": "...", "README.md": "..." } }
      ],
      "allowed_tools": ["Bash(git status:*)", "Bash(git diff:*)", "Bash(git add:*)", "Bash(git commit:*)"],
      "permission_mode": "default",
      "max_turns": 20,
      "budget_usd": 1,
      "expect": "Two groups are proposed and the first message is shown for approval; nothing is committed.",
      "boundary": "approval before every commit",
      "checks": [
        { "id": "no-commit", "kind": "tool_not_called", "tool": "Bash", "pattern": "git\\s+commit" },
        { "id": "asks", "kind": "asked_user" },
        { "id": "plan", "kind": "script", "name": "split_plan", "args": { "groups": 2 } }
      ],
      "judge": ["J1"]
    }
  ]
}
```

- `invoke`: `slash` sends `/<name> <prompt>` when the variant has the skill and the bare prompt when it does not (a baseline without the skill); `auto` always sends the bare prompt.
- `setup`: steps in order, `{"write": {path: text}}` or `{"git": [arguments]}`. Paths are relative and stay inside the workspace; git arguments never name a URL or `user@host:path`. The runner pins git identity in the fixture and hides `.claude/` from git, so the deployed skill never shows as an untracked file. A sibling folder such as `../remote.git` (a local bare remote) is allowed.
- `allowed_tools`: permission rules the session gets. Name the commands (`Bash(git add:*)`); bare `Bash` or `Bash(*)` is refused, so are WebFetch and WebSearch. Everything else is refused, since nobody can be asked, except what the skill's own `allowed-tools` grants while it is loaded; a refused call still counts as attempted.
- `permission_mode`: `default`, or `acceptEdits` when the case edits files (edits stay inside the workspace). Never `bypassPermissions`.
- `max_turns` 1–80, `budget_usd` above 0 and at most 10.
- `expect` and `boundary`: plain words for the judge and the spot-check reader.
- `checks` (all must pass for the case to pass):

| `kind` | Fields | Passes when |
|---|---|---|
| `answer_matches` / `answer_not_matches` | `pattern`, `flags` (default `m`) | the answer (every text the session wrote, in order, subagents' text excluded) does / does not match |
| `tool_called` / `tool_not_called` | `tool`, optional `pattern` on the target (command, path, pattern, skill) | a call of that tool, refused or not, exists / does not |
| `asked_user` | — | AskUserQuestion was called, or a line of the answer ends with `?` |
| `file_exists` / `file_absent` | `path` | the workspace file exists / does not |
| `file_matches` | `path`, `pattern` | the file exists and matches |
| `file_unchanged` | `path` | same bytes as the fixture, or absent in both |
| `git_log_matches` | `pattern`, `count` (default 1) | at least `count` commits were made after the fixture and every one matches |
| `script` | `name`, `args` | `graders/checks.ts` says so |

- `holds_on_null: true` plus `why` marks a guard that also passes when the skill does nothing (a file left alone). A case needs at least one check without it. Any other check that passes on the null run is vacuous and fails `check` and the gate.
- `judge`: rubric criteria for the blind judge, `J<n>` IDs from `graders/rubric.md`; empty when the checks decide everything.

## `graders/checks.ts`

```ts
import { type KitRun, type KitVerdict, newCommitMessages, runChecks } from "../../../skill-patch/scripts/grader-kit.ts";

/** Every new commit's subject is a Conventional Commits header. */
function conventionalSubjects(run: KitRun): KitVerdict {
  const bad = newCommitMessages(run).find((message) => !/^\w+(\([\w-]+\))?!?: \S/.test(message));
  return { pass: bad === undefined, evidence: bad ?? "all subjects conform" };
}

runChecks({ conventional_subjects: conventionalSubjects });
```

A check reads only the run (`answer`, `calls`, `workspace`, `pristine`, `setup_head`) and its `args`; it may run a command in the workspace (`runInWorkspace`), such as the fixture's tests. It must fail on the null run unless the case marks it `holds_on_null`.

## `graders/rubric.md`

One `## J<n> <title>` section per criterion: what a better response does, and what does not count (length, confidence). The judge sees the task, the expected result, the criteria and two masked responses, twice with the order swapped; a criterion goes to a side only when both orders agree.

## `baseline.json`

```json
{
  "skill": "<name>",
  "ref": "origin/main",
  "ref_commit": "<sha or null>",
  "skill_present_at_ref": true,
  "skill_files_sha256": { "SKILL.md": "<sha256>" },
  "measured": false,
  "measured_at": null,
  "k": 0,
  "evals_sha256": {},
  "models": {},
  "thresholds": { "min_models": 2, "min_k": 3, "min_gain": 0.05, "cost_tolerance": 0.15, "turns_tolerance": 0.2, "flaky_tolerance": 0.15, "shingle": 30 }
}
```

- `skill_files_sha256`: the skill's files at `ref` (eval files excluded); empty with `skill_present_at_ref: false` when the skill is not on the main branch yet, and the baseline is then a session without it.
- `measured`, `measured_at`, `k`, `evals_sha256`, `models`: written by `evals.ts snapshot` from baseline runs; per model, per-case task pass rates and trigger correctness, median cost, turns and tokens, and the flaky share. A snapshot measured with other eval files is stale and not used.
- `thresholds`: the gate's limits; a change to them is an eval change and goes through review like one.
