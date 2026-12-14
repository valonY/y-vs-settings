# Working Under a `/gdd` Contract

Read this when a UI work item runs under `/gdd`: the user started it with `/gdd`, or a contract or a `.gdd.md` file already exists. Read it before the contract is written.

`/gdd` drives: it owns the contract, the IDs, the ledger and the close. This skill owns how the interface is designed, built and checked. The sections below are the seam between the two. For a UI item they decide the points that `/gdd` and `/code-change` leave open or leave to a question, because starting `/gdd` on a UI item is the user's request for proof first. A test prohibition still wins over this file (`/gdd` Section 3).

---

## 1. Order

1. **Read.** The request and, for a rebuild, the reference: write the Reference Inventory, the action map and the view map (`visual-hierarchy-and-layout.md` §7) before the contract. They are the spec the contract is built from.
2. **Contract** (`/gdd` Section 2). One done-condition per job a user does on the page, each with the proof Section 2 below gives it.
3. **Brief** (SKILL.md Section 2). Line 2 takes its jobs from the contract's done-conditions, cites their IDs and adds no job.
4. **Static preview and its approval**, for a new page or app (`static-preview.md`).
5. **Build one job at a time** through `/code-change`, with the code written to the rules in `~/.claude/rules/`: write that job's test and see it fail (the page does not do the job yet), build until it passes, then take the next job. No test is written ahead of its job.
6. **Checks**: SKILL.md Sections 5 and 6.
7. **Close**: Section 3 below.

## 2. The proof of each UI item

| Done-condition | Proof | How |
| :--- | :--- | :--- |
| A behaviour: what the user does and the result they see (filter, sort, open a record, submit a form, press Back, reach a state) | `test` | One end-to-end test of the job at the page, the entry its user uses. It finds elements by role and accessible name, which the Brief and the approved preview fix before the markup exists. A test that already proves the job is reused, not written again |
| A reading job: what the user finds, compares or decides from the page without acting on it (the record that needs attention, the same field across records, the cause of an exception) | `check` | The reading jobs of `runtime-verification.md` §5: work out the expected answer from the sample data first, then read it off the screenshot |
| What a rebuild keeps (`guard`) | `check` | Every Reference Inventory item marked kept, changed or missed (`runtime-verification.md` §4, step 6), with none missed |
| The look, the hierarchy and accessibility: one `(implied)` done-condition for the changed views | `check` | The static audit (SKILL.md Section 5), the runtime evaluation and the screenshot review (Section 6) leave no error and no open P0 or P1 finding |
| A gain the view map names | `check` | Marked delivered on the finished page, with the screenshot that shows it |

- **One test per behaviour item, not one per case.** The states a job passes through (empty, loading, error) are covered by the captures of Section 6. A state gets a test of its own only when the contract lists it as a done-condition.
- **The test runner.** A new SPA installs the test runners of the stack table (`spa-architecture.md` §1), in Lite too: the `/gdd` item is the request for tests. They pass the dependency gate as the rest of that stack does (`library-selection.md` §1): Brief line 1 lists them, and the SPA is built only after the preview is approved. An existing project uses the runner it has. When it has none, the contract asks once, with its other decisions: a new dependency in someone's project is a one-way door.
- **Where tests go** in a new SPA: `spa-architecture.md` §2, Tests. In an existing project they follow that project's layout.

## 3. One close

The close is the GDD ledger (`/gdd` Section 5), one line per ID. This skill's report (static, runtime, screenshot and unverified, each apart) follows the ledger as its detail. It is not a second verdict.

- **A `test` item**: the red run before and the green run after, with the command.
- **A `check` item**: what ran after the last edit and what it found (`static: 0 errors; runtime: 0 errors, 2 warnings kept; screenshots of 9 states read`). A check that did not run, such as Section 6 with no browser, closes its item as `needs your check`, never as `delivered`.
- **A finding kept on purpose** (SKILL.md Section 6, step 4) goes under `Decided`. One left open, or outside the request, goes under `Noted`.
- **A fresh subagent** may walk the jobs and list findings (Section 6, step 3). Its report is not evidence: the status of an item rests on what this session ran or read itself.
- **Usage ledgers**: each skill records its own line.
