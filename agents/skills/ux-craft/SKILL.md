---
name: ux-craft
description: >-
  Use when designing, building, polishing or reviewing a user interface: web
  pages and apps, PWAs, desktop apps, or native screens in SwiftUI, React Native
  or Flutter. Covers visual hierarchy, surfaces and elevation, motion, UI library
  choice, ARIA, tabIndex and data-* contracts, WCAG 2.2 accessibility, UI copy,
  and static plus browser checks of the result. Not for backend-only logic, CLIs
  or scripts without a UI, pure copy edits, or general code review (/review-full).
argument-hint: "[build|polish|review|rsi] [file, directory, or UI goal]"
---

# UX Craft

This skill adds UI/UX craft and engineering procedure to the global `AGENTS.md` and ranks as Discipline (default). Where this file and `AGENTS.md` differ, `AGENTS.md` wins. When writing or changing code, `/code-change` owns the test-first and minimal-edit workflow and `~/.claude/rules/` the code's style, limits and gates; this skill governs the UI itself, its visual verification and a new SPA's default stack and structure.

**Defaults, not law.** The user's request, the project's brand and its existing design system override every aesthetic default here and in the references: palettes, colours, shadow recipes, type scales, the decorative patterns it avoids. The defaults apply to a new build that has none of these; there a default may yield to a better fit for this audience and its jobs when Brief line 2 names the reason. Accessibility (WCAG 2.2 AA), safe DOM, the ARIA/`tabIndex`/`dataset` contracts, Tailwind v4 cascade safety, the dependency confirmation gate, continuous squircle corners, the drawer/modal split and the navigation rules (sticky top bar, sidebar only as a second level) are not defaults.

## 1. Scope Gate & Mode Selection

Match depth to the task. Never restyle other views.

| Mode | When | Workflow |
| :--- | :--- | :--- |
| **Build** | New page, screen, app prototype, or major UI component, including a rebuild of a product shown in screenshots or at a URL | For a rebuild, the Reference Inventory first → the 5-line Design Brief (Section 2) → load every `references/` file whose Section 4 row matches → implement → verify per Sections 5–6. A new Web app or page: static HTML preview → user approval → SPA (`static-preview.md`) |
| **Polish** | Surgical visual, alignment, motion, or state fix on existing UI | Skip the Design Brief; inspect the existing design system first → touch only the requested components → run the static audit on the changed files (Section 5) |
| **Review** | UI/UX critique, accessibility check, or `/ux-craft review <path>` | Read-only: static audit (Section 5), the runtime check when Section 6 applies, and an adversarial read of source and screenshots → report `file:line` findings and unverified parts |
| **RSI** | User explicitly asks `/ux-craft rsi` | Follow Section 7 and `~/.claude/skills/review-full/references/rsi.md` instead of Sections 2–6 |

**Existing Design System First**: When a codebase has design tokens, a component library, a theme or brand styling, **keep that design system**. Apply the craft invariants (hierarchy, spacing, motion, ARIA/`tabIndex`/`dataset`, a11y); never inject a new skin unless asked.

**Reference Inventory** (rebuild from screenshots or a product): before the Brief, write the inventory of what the reference shows, the **action map** and the **view map**, as `visual-hierarchy-and-layout.md` §7 defines them. They fix what exists, not how a view presents it: keep every view, field, action, label and term unless the user asks otherwise. Replace only sensitive values (people and company names, account numbers, personal IDs) with sample data of the same shape.

## 2. Five-Line Design Brief (Build Mode Only)

Before coding a new view or major UI surface, state 5 short lines (skip for a single-component edit). Write this page's decisions; a line that keeps the defaults just says `defaults`. Line 2, the commands on line 3 and the states on line 5 are always specific:

```text
1. Mode, Surface & Stack: [Operate|Read|Persuade|Experience] + [Existing DS | Clean Canvas True Shadow-First (default) | Clear Optical Glass (opt-in) | Custom (reason on line 2) | Native] + viewport + stack (existing, or `spa-architecture.md`: Lite or Pro, its open choices) + libraries (reuse package.json; confirm new ones)
2. Jobs & Direction: who uses it, their top 3 jobs, the capability each job needs (e.g. choose, size and filter columns; arrange panels; keep that setup after reload) and, on an Operate surface, the fields each job reads together to decide + restrained palette (~60/30/10 unless the brand pins hue) + 3 generic defaults you reject (a rebuild keeps what the Reference Inventory lists)
3. Spatial, Commands & Surface: per region its one filled primary, visible actions and named menus (a rebuild cites its action map), chrome rows at desktop and 393px; 4/8px non-uniform rhythm, no nested cards, no dead min-h gaps, concentric squircle radii, multi-layer diffused shadows (no 0 0 0 1px fake borders), light fields
4. Motion & Flow: compositor-only indicators (ease-out, <300ms), interruptible flows, race-safe async validation, intentional reduced motion
5. ARIA, tabIndex, dataset & Verification: native HTML first, aria-* parity, roving tabIndex, presence-only data-* flags, Tailwind v4 layer safety, each Section 6 state: captured or why not
```

Before coding, save the Brief (with any Reference Inventory and maps) as `ux-brief.md` in the session scratchpad, else the system temp folder, not the project unless asked. Keep it current; the reviewer quotes it.

**Under a `/gdd` contract** (the user started `/gdd`, or a contract or `.gdd.md` exists): read `with-gdd.md` before the contract and the Brief. It sets the order, the proof of each UI item and the single close.

## 3. Six UX Craft Pillars

1. **Art Direction, Visual Hierarchy & Spatial Restraint**
   - Scale ambition to the surface mode: **Operate** (apps, setup flows, tools, consoles) wins through precision, calm monochrome restraint (~60/30/10), low friction and user control: people choose what they see, and it stays; **Persuade/Experience** earns bolder composition.
   - **Command Hierarchy**: group actions by the object they act on and place them beside it; one filled primary per region; rarely used actions go in a menu with a text label, and a menu of one item is a button; every icon-only action in a header shows a tooltip, and a button whose text gives way to its icon keeps an `aria-label` and shows its name as a tooltip while the text is hidden; one row of chrome on desktop, the app bar, which holds only what every page shares (page actions sit in card headers); two below 1024px (`visual-hierarchy-and-layout.md` §7).
   - **Information Hierarchy** (Operate): what a job reads together to decide is in view together before any scroll, click or setup; space no job uses goes to data (no shell or page `max-width`, no stretched fields), type tiers kept (`visual-hierarchy-and-layout.md` §7, `data-dense-operate.md` §2).
   - Build 4 tiers with **weight + ink value before oversized text**.
   - Lock spacing to 4/8px with **non-uniform breathing** (outer >= 2–3× inner); by default no decorative eyebrows above headings.
   - **Navigation**: sections sit in a sticky top nav bar; a left sidebar is only a second level under it and collapses to a labelled icon rail (`visual-hierarchy-and-layout.md` §8).
   - Compute concentric radii, align lists on one vertical axis, balance icon-button padding optically, and theme browser surfaces.

2. **Surfaces & Material Restraint**
   - **True Shadow-First (default for new builds)**: never fake it with zero-blur spread shadows (`0 0 0 1px`). Resting surfaces use multi-layer tinted diffused shadows (`blur > 0`) with an overhead catchlight; a filled primary button keeps its light inside the fill and takes no drop shadow, at rest or on hover. Spend one accent (the brand's when it has one) on the primary CTA, active progress and live indicators.
   - **Fields, Focus/Error & Dark Mode**: editable fields keep a light fill and a shadow edge (grey, no edge: the disabled look) and lift on `:focus-within`; `[data-invalid]` swaps in the error shadow and a focused invalid field gets a stronger error glow; never a red ring plus a blue ring. Dark mode defaults to graphite, lighter with each elevated layer. Borders return inside `@media (forced-colors: active)`; required.
   - **Continuous Corners**: every rounded corner gets `corner-shape: squircle` from one base-layer rule; true circles (`[data-shape="circle"]`) stay round; never fake it with `clip-path` or `mask` (`surfaces-and-materials.md` §6).
   - Pick **one** surface archetype (Brief line 1): Existing DS is mandatory in existing repos; Clear Optical Glass only on request, never glass on glass, with both reduced-transparency fallbacks.

3. **Compositor Motion, Choreography & Libraries**
   - **Decide before animating**: actions done 100+×/day (keyboard shortcuts, command palette) get **no animation**; standard UI stays `< 300ms`, exits faster than enters. Use a custom ease-out, never `ease-in`. Animate compositor properties (`transform`, `opacity`, `clip-path`) only; never `transition: all` or layout properties.
   - **Segmented Controls & Tabs**: prefer a `translate3d` or `clip-path` indicator over Motion `layoutId`. Keep active and inactive label `font-weight` the same.
   - Micro-interactions (press and enter scale, hover gating, `@starting-style`): `interaction-motion-and-gestures.md`.
   - **Flows & Libraries**: back/forward keeps drafts; async validation is race-safe; a new npm package passes the dependency gate (`library-selection.md` §1).
   - **Reduced Motion**: under `prefers-reduced-motion: reduce`, remove movement and scale and stop JS/Canvas/WebGL loops; keep short opacity/colour feedback.

4. **ARIA, `tabIndex`, `dataset` (`data-*`) & Tailwind v4 Contract**
   - **First Rule of ARIA**: native HTML first; never `role="button"` on a `<div>`. Every icon-only button has `aria-label`; decorative SVGs have `aria-hidden="true"`. **Never put `aria-hidden="true"` on a focusable element or its ancestor**; use HTML `inert` for modals and inactive regions.
   - **Widget `aria-*` Parity** (matrix in `states-accessibility-and-detox.md` §1): each widget's state attribute follows its state; `aria-invalid` only after validation; no dangling IDREFs; a pre-mounted polite live region.
   - **`tabIndex` Discipline**: **never `tabIndex > 0`**; `-1` for programmatic focus targets, `0` only for custom widgets or scroll regions; composite widgets (`tablist`, `radiogroup`, `toolbar`, `menu`) use **roving `tabIndex`** with Arrow keys and Home/End.
   - **`dataset` Single Source of Truth**: stamp `data-slot` anatomy and derive `data-state`/`data-orientation`/`data-theme` from the same state as `aria-*`; boolean flags are **presence-only**, **never `data-invalid="false"`** (it still matches `[data-invalid]`).
   - **Tailwind v4 Guards**: global resets and the default `:focus-visible` go in `@layer base` so utilities win; custom classes used with variants go through `@utility`; composite inputs keep single-owner focus (the wrapper shows it through `:focus-within`).

5. **State Completeness, Form Ergonomics, WCAG 2.2 & L0 Hygiene**
   - Cover each state the UI can reach: Default / Empty / Loading / Error / Hover-Focus-Active / Disabled / Destructive (with Undo or a named confirmation). Data views tell apart an empty value, an empty set, a filter with no match and a load error, keep the current view in the URL, and keep the user's view settings across reloads. Submit stays enabled until in flight (`aria-busy`); never block typing or paste; labels stay visible outside inputs.
   - WCAG 2.2 AA in every state (selected + hover too): `>= 4.5:1` body and placeholder text, `>= 3:1` large text, UI parts and focus rings; SC 2.5.8 `>= 24×24px` floor (`>= 44×44px` for mobile touch); SC 2.4.11 focus not obscured; SC 2.5.7 a click or keyboard alternative to every drag. L0 platform hygiene (§5 of that reference) and safe DOM (`textContent`/JSX, never raw `innerHTML`).
   - **Feedback & discoverability** (`states-accessibility-and-detox.md` §4): every press responds at once; past ~400ms show progress where the user acted; likely-to-succeed changes apply optimistically with rollback or Undo. Needed actions are never hover-, right-click- or gesture-only; no state is a dead end; unsaved changes are not lost; dates and numbers follow the locale.
   - **Overlays** (`overlays-drawer-and-modal.md`): branch tasks (forms over two fields, details, filters, settings) open in a right drawer; a centred modal only for high-risk confirmation, blocking warnings and one- or two-field micro-tasks; expanded cards get a full-view overlay; one overlay at a time; a toast about a page-only change shows at the bottom centre and one about a request or a flow at the top centre under the app bar, on a dark fill in both themes, with a countdown bar when it carries an action.

6. **Product Copy**
   - **Never print internal design or spec jargon in user-facing UI** (`Shadow-First`, `防抖校验`, `WCAG`, `Mica`). Write calm, active-voice copy in the user's language; an error says what failed and how to fix it.
   - Never ship fabricated metrics or placeholder text (`99.9%`, `Lorem ipsum`) as real content. Avoid by default: emoji as UI icons, decorative `A · B · C` chrome, a `→` on every button, and `line-through` on completed tasks.

## 4. Reference Routing (Load Only What This Task Needs)

Files are in `${CLAUDE_SKILL_DIR}/references/`.

| Task focus | Read |
| :--- | :--- |
| Surface modes, art direction, Reject-3-Defaults, command hierarchy and chrome height, rebuild inventory and maps, top nav and sidebar, type tiers, 4/8px rhythm, radii, optical alignment, copy, fonts | `visual-hierarchy-and-layout.md` |
| Shadow-First elevation tokens, field states, squircle corners, Tailwind v4 `@layer`/`@utility`, dark-mode and transparency fallbacks | `surfaces-and-materials.md` |
| Clear Optical Glass, only when Brief line 1 picks it: layers and CSS recipes | `surfaces-glass.md` |
| Motion decisions, segmented control and tab indicators, tooltips, springs, flows, reduced motion | `interaction-motion-and-gestures.md` |
| npm libraries (shadcn/ui, Radix, motion, gsap, lenis, WebGL), dependency gate, performance guardrails | `library-selection.md` |
| `aria-*` widget matrix, roving `tabIndex`, `dataset` contract, Tailwind v4 focus ownership, states, feedback timing, discoverability, locale, WCAG 2.2, L0 | `states-accessibility-and-detox.md` |
| Data tables, lists, logs: column chooser, resize with minimum widths, filter, sort, empty values, saved views | `data-dense-operate.md` |
| On an Operate surface, every page with two or more cards (GridStack feel): header drag, gravity, resize, fold, expand overlay, saved layouts | `workspace-layout.md` |
| Drawers, modals, popovers, confirmations and toasts: which surface, anatomy, focus, unsaved changes, mobile, toast placement and countdown | `overlays-drawer-and-modal.md` |
| Static HTML preview before the SPA; SPA tiers (Lite, Pro), stack, folders, state homes, scroll areas | `static-preview.md`, `spa-architecture.md` |
| SwiftUI, React Native, Flutter mapping and a `triggerHaptic` wrapper | `native-and-cross-platform.md` |
| Browser capture, `ux-runtime-eval.ts` rules, screenshot review, task walkthrough, P0–P3 severity | `runtime-verification.md` |

## 5. Static Audit (`ux-audit.ts`)

Run the read-only static auditor on the UI files you created, changed or are reviewing. **If the user or the project prohibited tests or verification scripts, run neither this nor Section 6**: inspect the source and state what was not run.

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-audit.ts <file-or-dir...> [--profile auto|web|mobile|desktop|glass] [--strict] [--license-strict] [--offline]
```

- Run it in the Bash tool (Git Bash on Windows, the default) exactly so; if this skill is installed elsewhere, use `${CLAUDE_SKILL_DIR}/scripts/`. Only in the PowerShell tool: `bun "$HOME/.claude/skills/ux-craft/scripts/ux-audit.ts"`, with `bun.cmd` when Bun came from npm and `bun.ps1` is blocked. `ux-runtime-eval.ts` follows the same rule.
- Outside Review mode, fix findings in the code you created or changed, or keep one as Section 6 step 4 allows; report the others. Rerun it after your last edit; only that run counts.

## 6. Runtime Check (browser + `ux-runtime-eval.ts`)

Run it when a runnable Web/PWA URL exists and verification is not prohibited. Use `ego-browser`; without it, use any browser tool that runs page JavaScript and takes screenshots (`runtime-verification.md` §1). **With neither, skip this section** and report the runtime and screenshot checks as not run.

1. **Capture** in one browser session (one `ego-browser` TaskSpace), with absolute paths: light desktop plus the states `runtime-verification.md` §2 selects. Collect a page snapshot, screenshots and the collector's metrics (`bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts --collector`).
2. **Evaluate**:
   ```bash
   bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts <capture.json> [--profile web|mobile|desktop|glass] [--strict]
   ```
   Its rules are listed in `runtime-verification.md` §3. Checks it could not run are listed under "Not checked": report them as not run, never as passed.
3. **Screenshot, job and reference review**: `Read` every screenshot and check them against `runtime-verification.md` §4. In the browser, walk each Brief line 2 job and every review job of the loaded references, step by step, as a first-time and a frequent user, and rate each finding P0–P3 (`runtime-verification.md` §5); give this to a fresh subagent when you can. With a Reference Inventory, also mark its items and the view-map gains (`runtime-verification.md` §4, step 6).
4. **Stop** (Review mode only reports): fix the findings inside the requested scope, P0 and P1 first, then capture and evaluate once more. A finding may stay when it does not apply (cite the code line or measurement that shows it), or on purpose when fixing it would break the user's request, the brand or design system, or a job on Brief line 2 (never for a rule "Defaults, not law" lists as not a default); report each as kept and why. A finding still failing after that round, or outside the request, goes into the report; do not loop further.
5. **Teardown & report**: close the browser session unless kept for preview (ego: `await task.finish({ keep: [] })`). Report static, runtime, screenshot and unverified apart; a result counts only if it ran after your last edit, else report it as not verified.

## 7. Usage Ledger & Self-Improvement (RSI)

### Usage ledger

At the close of a Build, Polish or Review run (and after an RSI round), record silently: no confirmation, no mention in the reply. A subagent skips it.

```text
bun ~/.claude/skills/review-full/scripts/usage-ledger.ts record --skill ux-craft --session "${CLAUDE_SESSION_ID}" --event "mode=<build|polish|review|rsi> surface=<existing|canvas|glass|native> static=<pass|fail|skip> runtime=<pass|fail|skip>"
```

- Shell rules as for `ux-audit.ts` (Section 5): in Bash exactly so, as a `$` in the path makes the allow rule miss.
- It prints `written` or `skipped`. A command that cannot run or fails is skipped, never retried. Never write the ledger by hand.

### Self-improvement (RSI)

When this skill itself is at fault, record it silently, with the shell rules and failure handling of the usage ledger: two of its rules cannot both hold (`conflict`); it gives no path, so you stop or invent one (`no-path`); a rule or script passes a result later shown wrong (`false-pass`) or blocks a correct one (`false-block`). Defects of the target project are not recorded.

```text
bun ~/.claude/skills/review-full/scripts/rsi.ts record --skill ux-craft --kind <kind> --asset <SKILL.md|references/<f>.md|scripts/<f>.ts> --cause "<why this file lets it through>" --symptom "<what happened>" --session "${CLAUDE_SESSION_ID}"
```

Before recording, read the Recording section of `~/.claude/skills/review-full/references/rsi.md`. After `record` printed `round due`, the reply ends with one line in the reply language naming `OD-<n>` and `/ux-craft rsi`. A round runs only when the user asks for it (`/ux-craft rsi`). `SKILL.md` stays under 20,000 characters.
