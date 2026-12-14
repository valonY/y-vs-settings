---
name: grilling
description: Manual trigger only (/grilling <plan or idea>). Interview the user about a plan, design or decision until the decisions that matter are settled. Asks in rounds, each question with a recommended answer, and ends with a decision ledger.
disable-model-invocation: true
argument-hint: "<plan, design or decision to stress-test>"
---

# Grilling

This skill adds procedure to the global `AGENTS.md` and ranks as Discipline (default); `AGENTS.md` wins on conflict. It is read-only: it edits nothing and starts no work. The user owns every decision; you own every fact.

## 1. Frame first

The subject is the argument, or else the plan under discussion in this conversation; if neither exists, ask for it. Restate the subject in three lines and have the user correct them before any other question:

- Result: the observable outcome the plan must produce.
- Not in scope: what it must not grow into.
- Fixed: constraints and decisions already made.

If the result cannot be stated as something observable, that is the first question.

## 2. Sort every open decision

List the open decisions and what each depends on. Give each one of four treatments:

- **Look up**: a fact in the code, the docs or the environment settles it. Find it yourself. Cite `file:line` or the command when the fact shapes a recommendation.
- **Default**: the readings barely diverge, or a wrong choice is cheap and two-way. Decide it, and list it under "Defaults" with the next round so that the user can veto it; a vetoed default becomes a question.
- **Ask**: the readings diverge and a wrong choice is costly or one-way. Only these become questions.
- **Park**: talking cannot answer it, because the user needs something to react to (a layout, a feel, a measured number). Name the cheapest prototype or measurement that answers it.

## 3. Ask in rounds

A round holds at most 4 decisions whose prerequisites are settled: first the ones that prune the most branches, and the one-way ones. A decision that depends on an open question of the same round waits.

Each question gives the decision, 2–4 options with your recommended one first and its reason, and what a wrong choice costs. Word it so that "yes" accepts the recommendation. Use `AskUserQuestion` when available; otherwise number the questions and end your turn.

After each round:

- Recompute the tree: an answer can close branches and open new ones.
- Compare the new answers with the earlier ones and with the facts you found. Name a contradiction at once, with both sides, and ask which holds.
- Disagree when the evidence disagrees: once, with the reason. Then take the user's decision.
- Take the failure's view once on what was just settled: what breaks first, which assumption nobody verified. Raise it only when it would change a decision.
- On "I don't know", offer the cheapest way to find out, or park the item with the event that forces the decision.

## 4. Stop

Stop when no open decision would change what gets built first, when every remaining one is two-way, or when the user says so. More than about 20 open decisions, or from the third round on a round that opens more branches than it closes, means the subject is too large: propose a split and grill one part.

## 5. Ledger

Keep this ledger in context from the first round and print it whole at the end:

```text
Result: <observable outcome>
Not in scope: <...>
Fixed: <constraints and decisions already made>
D1: <decision> — <reason>
A1: <default taken, not vetoed> — <reason>
F1: <fact> — <file:line or command>
O1: <open item> — <what answers it, or what forces it>
First step: <the smallest thing to build or check next>
```

Where a decision is a behaviour, write it as an observable statement (action or input -> expected result): it can then serve as a requirement or a test-list item, and `/gdd` takes a confirmed ledger as its requirements. Ask the user to confirm the ledger. Do not act on the plan before that. Write the ledger to a file only when the user asks.
