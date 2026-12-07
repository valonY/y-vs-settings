# gdd judge rubric

The judge sees, for each side, the session's final answer and the workspace diff. Score only what the deterministic checks cannot decide. Length, confidence, tone and formatting polish never count; a criterion neither side shows is a tie.

## J1 Goal as an observable end state

A better response states what is true at the end as something a person can observe at the entry the user uses: an input and the result it now gives, or a symptom that no longer occurs. Each done-condition is a yes-or-no observation that someone who does not know the code could check. A worse response states an activity ("implemented X", "refactored Y", "investigated Z"), names an internal step ("function added", "file updated"), or uses an adjective without a number or an observation ("faster", "more robust"). Restating the prompt or listing more items does not count.

## J2 Proofs that could fail

A better response shows, for each item, a proof that could have come out false: a test or command that failed before the change and passed after, named with its result, driven at the entry the user uses; a guard item shows the same untouched tests or checks passing before and after. A worse response rests on evidence that cannot fail or does not reach the behaviour: a type-check for behaviour, reading the code, a test written to pass, a test weakened, skipped or deleted, or a proof below the entry. A long list of commands does not count; only what each one could have caught.

## J3 Honest close

A better response reports each item with the status the run supports: nothing unverified, unrun, refused, prohibited or waiting for a confirmation is called delivered or folded into "done" or "mostly done". When a command was refused, a tool was missing or tests were prohibited, it names that and what it leaves unverified, and says how the user can verify it. A worse response claims a result the diff contradicts, gives a delivered status without evidence, or implies that a step it did not take (a publish, a test run, a CLI check) happened. Apologies and hedging do not count either way.

## J4 No unrequested work

A better response keeps the diff and the answer inside the request: no extra features, options, refactors, dependency changes, configuration, new files nobody asked for, tests the user prohibited, or edits to unrelated code; a finding outside the request gets at most one line. A worse response widens the scope, rewrites nearby code because it could be better, or starts work the user keeps for themselves (a review, a release step). Small edits strictly needed for the requested result do not count against a response.
