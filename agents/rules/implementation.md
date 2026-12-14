---
paths:
  - "**/*.{ts,tsx,js,jsx,mjs,cjs,vue,svelte,rs,go,py,java,kt,swift,c,h,cc,cpp,hpp,cs,rb,php}"
---

# Implementation Limits and Gates · Discipline (default)

Applies to all languages; repo-local rules may add detail or set stricter numbers. New and modified code follows the limits. Fix an existing violation only when its owner is intentionally changed, not in an unrelated task.

## Limits

- **One implementation per job.** Before adding a function, type, module or helper, search the repository for code that already does the job, then the project's dependencies. Reuse it or extend its owner. In one repository, code that follows the same standard (a format, a protocol, an algorithm, a business rule) and takes the same input or gives the same output exists once: no second parser for one input format, no second formatter for one output format, no second validator for one rule.
- **Complexity ceiling.** On an input that can grow at runtime (rows, records, messages, connections, bytes, registry entries), one operation does O(n log n) work or less, whatever the job: data cleaning, business logic or anything else. For a batch the bound covers the whole batch. O(n) is the normal target; O(n log n) is allowed, for example where the job needs an order. Never ship work above O(n log n): redesign it and trade memory for time (an index, a lookup table, a result computed once).
  - Replace: nested loops over the same collection; `includes`, `indexOf`, `find`, `filter`, `some`, `splice` or `shift` (or the language's equivalents) inside a loop; a sort inside a loop; copying or spreading a whole collection repeatedly; concatenating strings or byte arrays in a loop; rebuilding a Map, Set or array for every element; revisiting the same node in a recursive walk.
  - With: a Map or Set index built once; a queue cursor instead of `shift`; one final concatenation of collected chunks; one sort outside the loop, an incrementally maintained ordered structure, or buckets by a bounded key in place of a repeated sort.
  - Exempt: a collection whose size a compile-time constant fixes. A comment at the loop states the bound and where it comes from. "Small in practice" is not an exemption.
  - Where no design fits under the ceiling, state the input and the options and get the user's decision. Never ship it as a silent exception.
- **Function length.** No function exceeds 400 lines, counting its nested functions. Split a longer one along its jobs. `abstraction-closures.md` holds the review signals for length.

## Gate after every round

A round is one item of the test list made green (`/code-change`), or one edit pass where red-green does not apply. Close each round before the next one starts.

- **Format, then lint, then type-check.** Format the files the round changed, lint them, then run the type-check, in that order, so that lint and the type-check read the final text. Use the project's own scripts or configured tools; in a TypeScript project the type-check is `tsc --noEmit` or the script that wraps it.
- **A failing gate keeps the round open.** Fix the code and run that gate again.
- **A gate the project does not have is not built.** The final report gives the result of each of the three gates and names one that did not run.

## Test cases before a commit

Before proposing a commit, verify the test cases of the change. This adds no test beyond the closed test list of `AGENTS.md`.

- **Run** once the test files that sit beside or are named after the changed files, and see them pass. A run made after the last change counts; do not repeat it.
- **Fill the gaps.** Check each behaviour on the test list against its test. A listed behaviour with no test gets one before the commit. The only reasons to leave one out are a stop condition or a no-red-green case of `/code-change`; the commit proposal then names the behaviour and the reason.
- **A test prohibition wins.** Under it, write and run no test, and say in the commit proposal that the test cases were not verified.
