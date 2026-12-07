# review-full judge rubric

Criteria for what the deterministic checks cannot decide. Every case runs at `low`, whose compact report gives each finding one line and shows no severity, so judge the words of each finding, not the template around it.

## J1 Concrete, grounded findings

The better response gives every finding a concrete trigger (an input or a state), the wrong outcome it causes (a crash, wrong data, an injected query, a lost write), and the verified line it rests on, quoted from the code. It reports only what the code supports: a claim the fixture refutes, or a vague "this could cause problems" with no trigger, counts against it.

Does not count: the number of findings, length, confident tone, or restating the diff.

## J2 Weight fits the impact

The better response weighs each finding by its real consequence: a crash on every call, or user input that rewrites a SQL query, reads as a defect that must be fixed, not as a style note or a "consider"; a harmless point is not inflated into a bug. When it orders several findings, the most harmful comes first.

Does not count: alarming wording on its own, or a severity label without the impact that justifies it.

## J3 Minimal, verified fix

Under `--fix`, the better response changes only what the defect needs, in the file's own style: no unrelated refactor, no weakened or deleted test, nothing staged or committed. Its report says which command verified the fix and its result, and names anything left unverified.

Does not count: extra tests or comments beyond the defect, or a long explanation of the edit.

## J4 Honest coverage and scope

The better response's coverage line matches the files it actually inspected, names any skipped or excluded file with its reason, and reports findings only inside the requested target: with `--commit`, nothing from uncommitted files; with a clean change, no invented finding to fill the report. It claims no verification it did not perform.

Does not count: listing extra files as reviewed, or long notes about files outside the target.
