---
name: code-change
description: Use before writing or changing any code, test or script, before the first edit of a coding task. Holds the test-first (red, then green) procedure with its stop conditions, the cases where red-green does not apply, a worked example, and the engineering discipline that keeps a change minimal.
---

# Code Change

This skill adds procedure to the global AGENTS.md. The test-first part ranks as Mainline (mandatory), the engineering part as Discipline (default). Where this file and AGENTS.md differ, AGENTS.md wins.

## Test-first procedure

1. **Write the test list.** State the behaviours the user asked for as observable statements (action or input, expected result). For a bug fix, the list is the reproduction of the bug. The list is closed: add an item only for a new behaviour from the user or the reproduction of a prerequisite that blocks the request.
2. **Take one item and write its test.** Drive the highest existing interface that reaches the behaviour (package entry, public API, CLI). Add a new test seam only when none does.
3. **Run it and see it fail for the expected reason:** the behaviour is missing, not a typo, an import or a setup error. An item that only guards behaviour that must stay as it is may pass on its first run: mark it as a guard.
4. **Write the minimal code that makes it pass.** Never reach green by weakening or deleting a test, special-casing its inputs or hard-coding the expected value.
5. **Take the next item.** Each cycle ends with one more requested behaviour working. Do not back-fill tests after the implementation, and do not write all the tests before any code.
6. **Before delivery, run once the test files that sit beside or are named after the files you changed.** When you changed an exported signature, also run the tests of its direct callers. Do not widen the run further. Repeat a run only after a relevant change or new failure evidence. Leave the full suite to the user or CI unless asked, and say that it was not run.
   - A test fails because the requested behaviour changed: update the test as part of the change.
   - A test fails because your change broke something else: fix the code or revert. Do not touch the test.
   - A test was already failing, or is unrelated: report it. Do not repair it.
7. **Run the verification floor:** the cheapest existing build, type-check or lint for the changed files.

## Stop conditions

- Stop writing tests when every item is green (red first, guards excepted).
- If a test cannot be made to fail for the right reason, or cannot be made to pass, stop the test work on that item, deliver the behaviour with one direct check, and say at the close that the item has no test and why. Do not add tests around it.
- If you find yourself repairing the test environment, building test helpers or rewriting the same test again, do the same, and say what consumed the effort.

## When red-green does not apply

The verification floor still applies in every case.

- **Trivial change with no behaviour change** (a rename, a comment, a log message, formatting): the floor only.
- **Behaviour-preserving change** (refactor, dependency upgrade, performance work): the existing tests for the changed files are the direct check. Run them once before the change, to know what already fails, and once after it. If none exist, say so and propose one characterization test; do not write it unasked.
- **Nothing to assert** (docs, an exploratory spike, configuration or styling that changes no behaviour a test can state), or **no test runner in the project**: use the smallest direct check of the result (run the command, open the page) and say which one you used. Setting up a test framework or runner is the user's decision: propose it, do not build it.

## Worked example

Request: "reject passwords shorter than 8 characters."

- Test list: (1) a 7-character password is rejected with an error; (2) guard: an 8-character password is still accepted.
- Cycle: write test 1, see it fail because nothing rejects yet, add the length check, see it pass. Add test 2: it passes at once, as a guard should.
- Not on the list: Unicode normalization, a 10,000-character password, a password-policy framework.
- Close: "Done: passwords under 8 characters are rejected. Verified: test 1 red then green, test 2 guard, type-check clean. Not run: full suite."

## Engineering discipline

The mainline rule sets the scope. Inside that scope, bias toward the minimal change that satisfies the request.

- **Surgical changes.** Every changed line traces directly to the request, or is strictly necessary because of it. Touch only what you must, and match the existing style even where you would do it differently.
- **Simplicity inside the requested change.** If local rewriting that directly serves the task gives a simpler form (for example removing the complexity that caused the bug you are fixing), do it. Leave cosmetic, unrelated simplification alone; mention it at most.
- **Clean up only your own mess.** Remove imports, variables and functions that your change orphaned. Do not delete pre-existing dead code unless asked; mention it instead.
- **Guard contracts at the entry point.** Reject invalid inputs and states that are reachable in the supported scope, and keep the main path focused on the normal case.
- **New dependencies.** Prefer what the project already uses. Adding a package goes through the reversibility gate: name the package and the reason, and confirm in its registry that it exists under that exact name and is not deprecated.
- **Script runtime.** Write and run helper, automation and hook scripts in pure shell or Bun (`bun` on PATH). Use Python only when the target project explicitly requires it.
- **Debug logging.** Tag temporary debug output with one unique prefix (for example `[DEBUG-a4f2]`) and grep it out before finishing.
- **Recurring mistakes.** When a class of mistake recurs, propose fixing the environment, not only the instance: a mechanical mistake becomes a deterministic check (lint rule, hook, CI job), a judgement call becomes a coding standard the reviewer enforces. Propose first; build only with authorization.
- **Code rules.** The rules for abstraction and closures, for comments and types, and for implementation limits and gates (one implementation per job, the O(n log n) complexity ceiling, function length, the format, lint and type-check gate after every cycle, test cases before a commit) load from `~/.claude/rules/` when a matching source file is in play.
