# Type cards

Read the card for the item's type before writing a Standard or Deep contract. A card shapes the goal and the proof; it adds no done-condition except the `guard<n>` items it names, marked `(implied)` when the request does not state them. An item combining two types (for example a bug fix requiring a migration) reads both cards and keeps one ledger.

## ID type word to card mapping

Every done-condition ID starts with one of 10 fixed type words (`feat | fix | refactor | perf | docs | test | chore | spike | ops | guard`).

| ID type word | Card(s) in this file | Notes |
|---|---|---|
| `feat` | `Feature, user story`, `Behaviour change` | New capability or intentional change to existing behaviour |
| `fix` | `Bug` | Defect fix; write reproduction and root cause as sub-bullets under each `fix` item |
| `refactor` | `Refactor, cleanup, dead-code removal` | Structural property with unchanged external behaviour |
| `perf` | `Performance` | End-to-end measurement against a baseline |
| `docs` | `Docs`, `Design or plan document` | Documentation edits or a design/plan document deliverable |
| `test` | `Test-only request` | Tests themselves are the deliverable |
| `chore` | `Chore: dependency upgrade, config, build, CI` | Upgrades, configuration, build, and CI changes |
| `spike` | `Investigation, spike, question` | Read-only research, experiment, or diagnosis |
| `ops` | `Migration, release, data change` | Migrations, releases, and data mutations |
| `guard` | *(Cross-card regression protection)* | No standalone card; added alongside `Behaviour change`, `Refactor`, `Chore` (an upgrade), `Performance`, `Migration`, or security-sensitive code (`SKILL.md` Section 1) to pin behaviour that must not regress (`proof: test` when backed by existing automated tests, `proof: check` otherwise) |
| *(Per finding)* | `Review feedback to address` | No dedicated type word; assign each finding the type word matching its own nature (`fix`, `feat`, `refactor`, `docs`, etc.) |

---

## Bug (`fix`)

- **Goal:** the reported symptom no longer occurs at the entry where the user met it, and the root cause is named and removed.
- **First move:** reproduce. Take the symptom from the report: expected, actual, error text, steps, when it started. The user describes symptoms; finding the cause is your work, so do not ask the user for it. A bug you tried and could not reproduce is an unknown, not a requirement: Deep lane. Record reproduction and root cause as sub-bullets under the `fix` item (`- Repro: ...`, `- Root cause: ...`), not inside the done-condition sentence and not as document-level `## Reproduction` / `## Root Cause` sections.
- **Proof:** `test` — the reproduction automated, red on the reported symptom (not a nearby failure) and green after the fix. When no seam reaches the bug as it occurs, say so and use `check`; do not write a shallower test that cannot catch it.
- **Path:** find the failing layer before fixing. When several components are involved, observe the value at each boundary once. Trace the bad value back to where it originates and fix it there. Hold one hypothesis at a time, stated so it can be disproved, and change one thing. Keep the list of eliminated hypotheses with what disproved each.
- **Stop:** when no approach is left, or the fix needs a structural change (a new table, another library, a public API break), stop and bring the user the evidence and options.
- **Traps:** patching where the error shows instead of where it starts; adding guards at every layer after the fix; fixing neighbouring defects met along the way.

## Feature, user story (`feat`)

- **Goal:** what the user can now do, in the story's own terms. The benefit is the goal; each acceptance criterion is a `feat` ID (or child ID).
- **First move:** map acceptance criteria to IDs. A criterion that is missing but plainly implied becomes `(implied)`. When a story has no criteria and two derivations would ship different things, that is a Deep signal.
- **Proof:** one `test` per ID, red before the change and green after, through the entry the user will use (route, command, public function, screen). Use `check` only where automated tests do not fit.
- **Path:** the thinnest end-to-end slice first: one ID working through every layer before starting the next. Follow the nearest existing feature of the same kind for naming, error handling, and tests, and cite it. Build nothing that no ID reaches: no option, extension point, or config key "for later".
- **Traps:** done at "code written" while the entry does not reach it; one layer built complete before anything can be observed; polishing one slice while other IDs stay untouched.

## Behaviour change (`feat`)

It works, and the user wants it different.

- **Goal:** the new behaviour at the entry, and the old behaviour gone on purpose.
- **First move:** find the tests and callers holding the old behaviour. Rewrite those tests to the new behaviour first: they are the red proof.
- **Proof:** `test` for the rewritten tests (red then green); add a `guard<n>` item for what must not change beside it (`proof: test` for existing automated tests, or `proof: check` for a non-test check).
- **Path:** search for every consumer of the old behaviour: code, docs, config. A consumer outside the request that would break is a contract change; when it is a public API, the choice is the user's.
- **Traps:** a flag keeping both behaviours when nobody asked for it; deleting old tests instead of rewriting them.

## Refactor, cleanup, dead-code removal (`refactor`)

- **Goal:** a named structural property, and unchanged behaviour. "Cleaner" is not a goal. "Module X no longer imports Y", "the three copies of Z are one function", and "the file is under 300 lines" are.
- **First move:** run the existing tests for the files you will touch and see them green before the first edit. When there are none, say so and propose one characterization test; do not write it unasked (`/code-change`, or ask before adding tests natively).
- **Proof:** `check` on the `refactor` ID for the structural property (a search, import graph, or build); a `guard<n>` item for unchanged behaviour: the untouched tests giving the same result before and after (`proof: test`), or, when there are none, a `check` comparing the same observable output before and after.
- **Path:** small steps, each leaving the `guard` items green. Add no behaviour and no behaviour tests. A deletion rests on a search that found no reader: record the search and its count, and remove one unit at a time. Do not remove code you do not understand.
- **Traps:** behaviour drift inside a "pure" refactor; refactoring while fixing a bug; widening to neighbouring files because they have the same smell.

## Chore: dependency upgrade, config, build, CI (`chore`)

- **Goal:** the named version or setting is in effect, and what consumes it still works.
- **First move:** record the current state from the tool itself (resolved version, effective config, last pipeline result) so the change can be observed before → after.
- **Proof:** `check` on the `chore` ID reading the new state from the tool (not from the edited file), plus the verification floor; for an upgrade, add a `guard<n>` item covering the code calling the upgraded package (`proof: test` for its existing tests, `proof: check` otherwise).
- **Path:** read the changelog between versions for breaking changes in calls this repository makes, and cite each. A lockfile-pinned install is two-way; a new dependency or code fetched outside the lockfile is one-way (`AGENTS.md`). A CI change is proven only by a pipeline run: when you cannot trigger one, its status is `needs your check`.
- **Traps:** editing a config file without observing its effect; upgrading neighbours on the way; fixing unrelated warnings surfaced by the upgrade.

## Docs (`docs`)

- **Goal:** a named reader can do a named thing from the page.
- **First move:** name the reader, the task, and the exact entries to change (heading, section, sentence). Create no document nobody asked for.
- **Proof:** `check` — before the change, the named reader cannot do the named thing from the page (an entry is missing or wrong); after it, they can, and every command, path, flag, name, and example on the changed lines is verified against the source it describes, and every link resolves.
- **Path:** describe current behaviour from the source of truth, not memory or intent. Keep the page's language, terms, and structure.
- **Traps:** documenting what the code should do; an example never run; rewriting sections beside the requested one.

## Investigation, spike, question (`spike`)

- **Goal:** the question, phrased so it has an answer: "why does the import take 40 s on large files?", "can library X stream responses?".
- **First move:** split a broad question into the few questions whose answers decide it.
- **Proof:** `check` — the evidence itself: `path:line`, a command with its output, a measurement. State your confidence and what would change the answer.
- **Path:** read-only by default. An experiment is thrown away once it has answered; keeping its code is a new request. One happy path is not a verdict: check the case most likely to say no.
- **Close:** the answer first, then the evidence, then what stays unknown and the experiment that would settle it. When the user must decide something, give options with a recommendation.
- **Traps:** sliding into a fix; an answer from memory presented as observed; stopping at the first confirming result.

## Performance (`perf`)

- **Goal:** a number on a named operation, at a named size, against a baseline.
- **First move:** measure the baseline before any change, on the public operation end to end. When the request gives no target ("make it faster"), state the target you will work to under `Assumed`.
- **Proof:** `check` on the `perf` ID — the same measurement before and after, same input, same machine, several runs, statistic stated; plus a `guard<n>` item (`proof: test`, or `proof: check` if no test exists) that the operation's result is unchanged.
- **Path:** find where the time goes before choosing a fix: measure, do not guess. One change at a time, measured again.
- **Traps:** optimizing without a baseline; one noisy run; a subsystem counter in place of the end-to-end number; trading correctness for speed unasked.

## Migration, release, data change (`ops`)

- **Goal:** the new state is in effect, consumers work, and the way back is known.
- **First move:** list every step and mark the one-way ones. Beside each one-way step write what restores the previous state, or that nothing does. State the compatibility window: what must work with old and new at the same time.
- **Proof:** `check` — a dry run or run on a copy first; after the real step, read the resulting state back. Pair with `guard<n>` (`proof: test` or `check`) for unaffected consumers where applicable.
- **Path:** the Deep lane whenever a step is one-way (`SKILL.md` Section 1). Confirm each one-way step at execution time (`AGENTS.md` Safety). Whether a migration is safe for production is a judgment flagged for human review, never asserted (`AGENTS.md` Honesty).
- **Traps:** treating an approved plan as a confirmation; retrying a step whose outcome is unknown.

## Test-only request (`test`)

"Add tests for X." Here the tests are the deliverable.

- **Goal:** the behaviours of X that the user named are pinned by tests: one `test` ID per behaviour.
- **Proof:** `test` — each new test fails when the behaviour it pins is broken. Name the production change that would make it fail, and see it fail once (break the line, run, restore).
- **Path:** assert behaviour, not source text or internals. No coverage target unless the user set one. A new test failing on current code has found a bug: close its ID `needs your check` with the failing test and the bug it shows; do not weaken the test, and do not fix the bug unasked.
- **Traps:** a test that cannot fail; a test of the mock.

## Review feedback to address *(type word per finding)*

- **Goal:** each finding the user asked you to handle is fixed or answered: one ID per finding, using the type word matching that finding's nature (`fix`, `feat`, `refactor`, `docs`, etc.).
- **First move:** a finding is a claim. Check it against the code before acting on it.
- **Proof:** for each finding, the proof required by its own type (a `fix` finding needs its reproduction and root cause).
- **Path:** fix what is a real defect inside the request. Where a finding is wrong, answer with the technical reason; its ID closes `delivered` by a `check` citing the evidence that refutes it. A suggestion adding scope goes under `Noted`. When one finding is unclear, ask before fixing ones that depend on it.
- **Traps:** obeying every comment; building a "proper" version of something nothing calls.

## Design or plan document (`docs`)

The document is the deliverable. An SDD goes to `/create-sdd` when it is installed (`SKILL.md` description).

- **Goal:** an implementer can build from the document without asking a product question. The `docs` IDs are the decisions it must settle.
- **Proof:** `check` — each requirement in it has an observable done-condition, each open decision is listed as open, and each claim about existing code cites `path:line`.
- **Traps:** a document that restates the request; code in place of decisions; a decision hidden in a "risk" or a "note".
