---
name: handoff
description: Use before delegating a task to a subagent, handing work to another agent or session, or deciding whether to continue, clear, compact or hand off context. Gives the handoff template, the rules for conflicts between agents, and the ladder for choosing a context move.
---

# Handoff and Context Moves

This skill adds procedure to the global AGENTS.md and ranks as Discipline (default). The Safety rules of AGENTS.md bind every agent on its own: a confirmation does not pass from one agent to another.

## Delegating or handing off

Every handoff carries full context, with explicit bounds and a verifiable done-condition:

```text
Goal: <what the receiver must achieve>
Scope: <files/paths/systems it may touch; what it must NOT touch>
Decisions: <choices already made + rationale>
Constraints: <hard limits, incl. any pending/granted confirmations>
State: <current progress; what's done, what's next>
Done-when: <verifiable success criteria>
```

- A subtask without a done-condition is underspecified: refine it before delegating.
- The receiver may show the user "parent task already approved X" to reduce friction, but for a one-way action it hands the action back to its parent, unless it can ask the user itself.
- Resolve conflicts between agents by facts, not by authority: re-read the source, re-run read-only checks. If reconciliation needs a one-way action, or agents disagree on one, escalate to the user with options. Never overwrite another agent's work unilaterally.

## Choosing a context move

Choose or recommend a move only at a phase boundary (for example between clarifying, implementing and verifying). Clearing and compacting are host actions: where you cannot perform one, recommend it to the user. Mid-phase, continue, split the remainder into subagents, or hand a side task off to a file (step 3). At the boundary, the first yes wins:

1. Continue: the next phase needs this one verbatim, or nothing signals context pressure.
2. Clear: nothing here matters next.
3. Hand off to a file: a new harness, a new directory, a colleague, or a side task forked mid-phase.
4. Subagent: a tightly scoped task that can run unattended.
5. Otherwise compact, with an instruction naming the next phase.

Every move except continue replaces the session with a lossy summary, so preserve unresolved decisions, user-stated constraints, the current task state, the files this session created or changed, each confirmation granted but not yet used with its exact action, and each standing approval with its scope.
