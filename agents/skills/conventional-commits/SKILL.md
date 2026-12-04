---
name: conventional-commits
description: Force every git commit message into Conventional Commits form — both when writing new commits and when repairing existing ones. Analyzes the diff (or the existing message) and emits a typed, scoped subject line with a bulleted why-body. Use this whenever the user commits, amends, squashes, rewords, or asks to clean up, fix, standardize, lint, or rewrite commit messages — including phrasings like "commit this", "my last commit message is bad", "make the history readable before I push", or "reword these commits". Also use it when reviewing a branch's log for message quality, even if the user does not say "conventional commits" by name. This skill supersedes the default commit-message behavior entirely — whenever a commit is about to be created, use this instead of drafting a message directly. Invoke explicitly with /conventional-commits (Claude Code) or $conventional-commits (Codex CLI).
---

# Commit Message Format

Every commit message this skill produces conforms to Conventional Commits. There is no "close enough" mode — a message that doesn't parse is a message that breaks changelog tooling, `git log --grep` workflows, and release automation downstream.

Two entry points:

- **Write mode** — new changes exist in the working tree. Compose messages for them.
- **Repair mode** — commits already exist with messages that don't conform. Rewrite them.

Pick based on what the user is pointing at. "Commit this" is write mode. "Fix my last three messages" is repair mode. If both apply (uncommitted work *and* a messy log), do write mode first, then offer repair — mixing them in one rebase makes the operation harder to abort cleanly.

---

## Asking the User

This skill works in any agent host (Claude Code, Codex CLI, others). Wherever a step below says **ask**, use the host's structured question tool if it has one (`AskUserQuestion` in Claude Code). If the host has none, print the options as a short numbered list and end your turn — do not run any `git` command until the user replies.

---

## This Replaces the Built-In Commit Behavior

Agent hosts often have their own default commit path — it drafts a message from the diff, tends to bundle everything into one commit, and may append attribution such as a `Generated with Claude Code` line plus a `Co-Authored-By: Claude` trailer.

When this skill is in play, that path does not run. Every commit goes through the procedure below instead: the grouping in step 2, the proposal format in step 3, and the approval question in step 4 are all mandatory, and none of them are satisfied by the built-in flow.

Concretely, this means:

- **No default trailers.** No `Generated with ...`, no `Co-Authored-By` for an AI, no attribution of any kind — unless a project or user rule explicitly asks for an `Assisted-by` trailer.
- **No single catch-all commit.** The built-in path tends toward one commit for the whole working tree. Split by logical change instead, even when the user said "just commit everything".
- **No silent commit.** The built-in path can go straight from diff to `git commit`. Here the user sees the message and answers the question first.

If the environment's built-in flow has already produced a commit before this skill engaged, that's a repair-mode job — reword it into format rather than leaving it.

---

## The Format

```
<type>(<scope>)<!>: <subject>

- <why bullet>
- <why bullet>

<footer>
```

**Type** — one of `feat`, `fix`, `refactor`, `perf`, `docs`, `test`, `chore`, `build`, `ci`, `style`, `revert`. Choose by intent, not by which files moved: a change to `utils.ts` that fixes wrong output is `fix`, not `refactor`.

**Scope** — optional, lowercase, the subsystem a reviewer would name. Skip it rather than inventing one; `feat(misc)` is worse than `feat`.

**Subject** — imperative mood ("add", not "added"/"adds"), no trailing period, ≤50 chars where it fits, hard cap 72. Don't restate the scope in the subject.

**Body** — bullets, one per line, `-` prefix, wrapped at 72 chars with continuations aligned under the text. Write what the diff can't say: motivation, the problem, the constraint that forced this shape. Default to writing one; leave it empty only when the subject is genuinely the whole story (typo fix, dependency bump with no behavioral change).

**Breaking changes** — `!` after the type/scope, plus a `BREAKING CHANGE:` footer naming the migration. Never subject-only.

Also never subject-only: security fixes, data migrations, and reverts. Whoever bisects to this commit at 2am needs the context.

### Never appears in output

- "This commit does X", or first person, or "now"/"currently" — the diff already covers what changed
- `Co-authored-by` trailers
- "Generated with ..." or any AI attribution, unless a project or user rule explicitly requires an `Assisted-by` trailer
- Emoji, unless project convention requires it

---

## Project Conventions Override This

Before composing anything, check for local rules. Project-level files win over global ones; both win over the defaults above.

Project level (equal priority among themselves):
`CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md`, `.codex/AGENTS.md`

Global level:
`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`

Also worth a look when no instruction file speaks to it: `commitlint.config.*`, `.commitlintrc*`, or a `commitlint` key in `package.json` define the enforced type and scope lists directly. If one exists, its type list is authoritative — a message this skill writes should never be one `commitlint` would reject.

If nothing mentions commit conventions, skip ahead. Don't announce that you checked.

---

## Write Mode

### 1. Read the working tree

```bash
git status
git diff
git diff --cached
```

If something is already staged, **ask** before grouping: keep the staged set as the first group, or unstage it (`git restore --staged .`) and regroup everything. Never let earlier staging leak silently into a group.

### 2. Plan the split — by hunk, not just by file

Split the changes into groups where each group is one logical change describable in one subject line. The unit is the **hunk**, not the file: when one file mixes concerns (a bug fix plus an unrelated rename, say), its hunks go to different groups. Keep tests with the implementation they cover. Keep isolated refactors out of feature commits — that's the whole point of the split.

Order the groups so each commit stands on its own: a refactor or helper lands before the feature that uses it, and no commit references code that only exists in a later one. Every intermediate commit should build and keep `git bisect` / `git revert` meaningful.

Show the whole plan once, before any per-group proposal:

```
1. refactor(parser): extract token reader — src/lexer.ts (hunks 1,2)
2. fix(parser): stop on unterminated string — src/lexer.ts (hunk 3), test/lexer.test.ts
3. docs: note new env var — README.md
```

Then **ask**: **Use this split**, **Regroup** (user says how), or **Cancel**. Revise and re-ask until the split is accepted.

### 3. Propose each group

```
head: <type>(<scope>): <subject>
body: - <why bullet>
      - <why bullet>
foot: [BREAKING CHANGE / Closes #xx / Refs #xx, or empty]
related: file-one.ext, file-two.ext (hunks 1,3)
```

Mark a partially included file with its hunk numbers, counted in `git diff <file>` order. Output this block and nothing else around it — no summary heading, no preamble.

### 4. Ask for approval on the message itself

**Ask** (see "Asking the User") immediately after the block. Do this **every time**, for **every group**, before any `git` call.

Do not rely on the environment's permission prompt to serve as this checkpoint. That prompt asks "may I run this command?" — a different question from "is this message right?" — and it may not fire at all: the user may have pre-approved `git commit`, run in a mode that auto-accepts, or already granted the tool for the session. A skipped question means an unreviewed message lands in permanent history.

Ask about the message, with options along these lines:

- **Commit it** — message is good, proceed
- **Edit the message** — user supplies replacement wording
- **Regenerate** — same files, different framing (usually the body missed the real motivation)
- **Regroup** — the split is wrong, not the wording (go back to the step 2 plan)
- **Skip this group** — leave these changes uncommitted

Keep the question text short; the proposal block above it already carries the detail. On **Edit**, take the user's wording as-is — don't re-polish it into your own phrasing. On **Regenerate**, revise and re-propose, then ask again.

### 5. Commit

Stage exactly the group. Whole files:

```bash
git add <whole files from related>
```

Partial files — never `git add -p` (it is interactive and an agent cannot drive it reliably). Build a patch holding only this group's hunks and apply it to the index:

```bash
P="$(git rev-parse --git-dir)/cc-group.patch"
git diff -- <file> > "$P"
# edit "$P": delete every hunk (from its @@ line to the next @@) not in this group
git apply --cached --recount "$P" && rm "$P"
```

A brand-new file that must be split: `git add -N <file>` first so it appears in `git diff`, then use the patch route.

Before committing, check the index is exactly the group:

```bash
git diff --cached --stat
```

If it shows anything outside `related`, or misses something in it, fix the index — don't commit. Then:

```bash
git commit -m "<head>" -m "<body>" -m "<foot>"
```

Actually invoke the shell tool. A described commit is not a commit, and narrating one that didn't run is worse than not running it.

If a permission prompt does fire here, treat it as a second, independent gate — the user may still decline at that point. If they decline, or reply with feedback instead, fold the feedback in and re-propose the group from step 3.

### 6. Repeat, then offer to push

Continue until the tree is clean. Then **ask** again — "All changes committed. Push?" — with:

- **Upstream** — `git push`, or `git push -u origin <branch>` if no upstream is set yet
- **Another branch** — `git push origin HEAD:<branch>`, asking for the name if not already given
- **Skip** — stop here, the user pushes manually

Same rule as commits — run the push, don't describe it.

---

## Repair Mode

Rewriting history is destructive. Establish the blast radius before touching anything.

### 1. Find the boundary

```bash
git log --oneline -n 20
git log origin/$(git branch --show-current)..HEAD --oneline
```

The second command shows what hasn't been pushed. **Only those commits are safe to rewrite freely.** If the user wants to rewrite commits that are already on the remote, say so plainly — anyone who has pulled will get a conflicting history, and the push will need `--force-with-lease` — and get explicit confirmation before proceeding. Don't just do it because they asked; they may not know the commit is already published.

### 2. Read the current messages

```bash
git log -n <count> --format='%H%n%s%n%b%n---'
```

Diagnose each: missing type, non-imperative subject, prose body, over-length subject, missing breaking-change marker. When a message is too thin to rewrite faithfully — "fix stuff" says nothing — read that commit's diff (`git show --stat <sha>`, then `git show <sha>` if needed) rather than inventing a plausible-sounding reason. A confidently wrong "why" is worse than the vague original.

### 3. Propose the rewrites

Show old → new for every affected commit before running anything:

```
<sha> chore: various fixes
   →  fix(parser): handle unterminated string literals
      - lexer looped forever on an unclosed quote at EOF
      - guard the read loop on the input bound
```

Then **ask** before rewriting anything — **Rewrite them**, **Edit one of them**, **Change the range**, or **Cancel**. Same reasoning as write mode: the permission prompt asks about the command, not the wording, and history rewriting is the case where an unreviewed message is hardest to walk back.

### 4. Rewrite

Single most-recent commit, message only:

```bash
git commit --amend -m "<head>" -m "<body>" -m "<foot>"
```

Multiple commits — set the editor to a non-interactive sequence so nothing hangs waiting on a terminal:

```bash
GIT_SEQUENCE_EDITOR="sed -i 's/^pick/reword/'" git rebase -i <base>
```

That still opens an editor per reworded message. Prefer driving it explicitly instead: rebase with `--exec`, or step through with `git rebase -i` plus a prepared `GIT_EDITOR` that writes the intended message for each stop. Whichever path, confirm the result with `git log --oneline` afterward and show it to the user.

If a rebase goes wrong, `git rebase --abort` restores the pre-rebase state. If it's already finished and the result is wrong, `git reflog` still has the old tips — recover from there rather than reconstructing by hand.

### 5. Push

If the rewritten commits were never pushed, a normal `git push` works. If they were, the push needs `--force-with-lease` (never bare `--force` — `--force-with-lease` refuses to clobber someone else's work that arrived in the meantime). Ask before running it.

---

## Examples

**Write mode, non-obvious motivation:**

```
head: feat(api): add GET /users/:id/profile
body: - mobile client needs profile data without the full user
        payload
      - cuts cold-launch bandwidth on LTE
foot: Closes #128
related: routes/users.js, controllers/profile.js
```

**Write mode, ordinary change — body still earns its place:**

```
head: fix(ui): correct button alignment
body: - button sat 4px off-center from a leftover margin in the old
        grid system
foot:
related: components/Button.tsx
```

**Write mode, genuinely nothing to add:**

```
head: chore: bump lodash to 4.17.22
body:
foot:
related: package.json, package-lock.json
```

**Write mode, breaking:**

```
head: feat(api)!: rename /v1/orders to /v1/checkout
body: - checkout now handles partial refunds, a concept the old
        /orders endpoint never had
      - the rename makes the semantic shift visible to consumers
foot: BREAKING CHANGE: clients on /v1/orders must migrate to
      /v1/checkout before 2026-06-01. Old route returns 410 after
      that date.
related: routes/orders.js, routes/checkout.js
```

**Repair mode:**

```
a3f9c21 update readme and fix login bug
   →  split not possible (already committed together); reword to
      lead with the functional change
      fix(auth): reject login on expired session tokens
      - session check compared against issue time, not expiry
      - readme note about the new env var rides along
```

---

## Rules That Don't Bend

- Never add `Co-authored-by` or AI attribution trailers, including any host's built-in defaults
- Never commit without asking the approval question first — a permission prompt is not a substitute, and may not appear
- Never force-push without explicit confirmation, and never with bare `--force`
- Never rewrite published commits without telling the user what that costs
- Never invent a "why" — read the diff or leave the body out
- Always run the git command; never narrate one you didn't run
