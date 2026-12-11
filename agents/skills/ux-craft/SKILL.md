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

This skill adds UI/UX craft and engineering procedure to the global `AGENTS.md` and ranks as Discipline (default). Where this file and `AGENTS.md` differ, `AGENTS.md` wins. When writing or changing code, `/code-change` owns the test-first and minimal-edit workflow; this skill governs visual direction, surface elevation, motion, ARIA/`tabIndex`/`dataset` contracts, accessibility, and visual verification.

**Defaults, not law.** The user's request, the project's brand and its existing design system override every aesthetic default in this skill and its references: palettes, colour values, shadow recipes, type scales, and the decorative patterns it avoids. The defaults apply to a new build that has none of these. Accessibility (WCAG 2.2 AA), safe DOM, the ARIA/`tabIndex`/`dataset` contracts, Tailwind v4 cascade safety and the dependency confirmation gate are not defaults.

## 1. Scope Gate & Mode Selection

Match depth to the task. Never restyle unrelated views.

| Mode | When | Workflow |
| :--- | :--- | :--- |
| **Build** | New page, screen, app prototype, or major UI component | Write the 5-line Design Brief (Section 2) → load 1–2 relevant `references/` → implement → verify per Sections 5–6 |
| **Polish** | Surgical visual, alignment, motion, or state fix on existing UI | Skip the Design Brief; inspect the existing design system first → touch only the requested components → run the static audit on the changed files (Section 5) |
| **Review** | UI/UX critique, accessibility check, or `/ux-craft review <path>` | Read-only: static audit (Section 5), the runtime check when Section 6 applies, and an adversarial read of source and screenshots → report `file:line` findings and unverified parts |
| **RSI** | User explicitly asks `/ux-craft rsi` | Follow Section 7 and `~/.claude/skills/review-full/references/rsi.md` instead of Sections 2–6 |

**Existing Design System First**: When editing a codebase with existing design tokens, a component library (Radix, Base UI, React Aria, MUI, AntD, shadcn/ui, SwiftUI/Compose theme), or brand styling, **keep that design system**. Apply the craft invariants (hierarchy, spacing, motion, ARIA/`tabIndex`/`dataset`, a11y); never inject a new skin unless asked.

## 2. Five-Line Design Brief (Build Mode Only)

Before coding a new view or major UI surface, state 5 short lines (skip for a single-component edit). Each line keeps the defaults below unless the request, brand or design system sets something else:

```text
1. Mode, Surface & Stack: [Operate|Read|Persuade|Experience] + [Existing DS | Clean Canvas True Shadow-First (default) | Clear Optical Glass (opt-in) | Native] + viewport + library fit (reuse package.json; confirm before adding shadcn/motion/gsap/webgl)
2. Aesthetic Direction & Rejecting 3 Defaults: human/task/feel + restrained palette (~60/30/10 unless the brand pins hue) + name 3 generic defaults you reject (e.g. saturated blue everywhere, nested cards, heading eyebrows)
3. Spatial & Surface Rules: 4/8px non-uniform rhythm, no nested cards, no dead min-h gaps, concentric radii R_inner = max(0, R_outer - pad), multi-layer diffused shadows (blur > 0, no 0 0 0 1px fake borders), recessed input wells
4. Motion & Flow: compositor-only transform/clip-path indicators (constant label weight, custom ease-out, <300ms, no ease-in or scale(0)), interruptible flows, race-safe async validation, intentional reduced motion
5. ARIA, tabIndex, dataset & Verification: native HTML first, widget aria-* matrix, roving tabIndex (no tabIndex > 0), presence-only data-invalid + data-slot/data-state single truth, Tailwind v4 @layer base/@utility safety, which states Section 6 will capture
```

## 3. Six UX Craft Pillars

1. **Art Direction, Visual Hierarchy & Spatial Restraint**
   - Scale ambition to the surface mode: **Operate** (apps, setup flows, tools, consoles) wins through precision, calm monochrome restraint (~60/30/10) and low friction; **Persuade/Experience** earns bolder composition.
   - Establish 4 clear tiers using **weight + ink value before oversized text** (e.g. `600 / primary`, `500 / secondary`, `400 / muted` on a tight `1.15–1.25` Operate scale; oversized hero numerals drop to `300–400` weight with `-0.04em` tracking and a `-2px` optical left offset). Keep CJK headings one uniform weight; apply `text-wrap: balance` on headings, `text-wrap: pretty` on body, and `tabular-nums` on dynamic metrics.
   - Lock spacing to 4/8px with **non-uniform breathing** (outer >= 2–3× inner). By default avoid nested cards inside cards, decorative eyebrows/kickers above headings, and empty fixed `min-h` vertical holes (keep a compact 1-line helper slot that morphs in place on validation error, with no layout shift).
   - Compute concentric radii (`R_inner = max(0, R_outer - pad)`), align lists on one vertical axis, balance icon-button padding optically, and theme browser surfaces (`::selection`, `caret-color`, `color-scheme`).

2. **Surfaces & Material Restraint**
   - **True Shadow-First (default for new builds)**: do not fake it by swapping `border: 1px solid` for zero-blur spread shadows (`0 0 0 1px` / `0 0 0 1.5px`). Resting surfaces use multi-layer tinted diffused shadows (`blur > 0`) with an overhead catchlight (`inset 0 1px 0`) and a subtle 4%–6% vertical sheen on primary controls. Spend one theme-shifted accent (e.g. deep emerald in light, mint in dark) on the primary CTA, active progress, live indicators and highlighted artifacts.
   - **Recessed Wells, Single-Owner Focus/Error & Lifted Dark Mode**: inputs and segmented tracks sit slightly recessed (`inset 0 1.5px 3px`) with no outer stroke at rest; `:focus-within` lifts to an elevated surface with a soft diffused shadow (no hard 2px box on mouse click); `[data-invalid]` replaces the focus treatment with a soft tinted error shadow, never a red ring plus a blue ring. Dark mode defaults to a graphite canvas (`#15171E`–`#181B23`) rather than near-black (`#000`–`#0D0E12`), and steps elevated layers up `+5%–8%` lightness each (`#21252F` → `#2C303D`). Crisp borders return inside `@media (forced-colors: active)`; that one is required.
   - Pick **one** surface archetype: *Existing DS* (mandatory in existing repos) | *Clean Canvas / True Shadow-First* (default for new web apps, setup flows and SaaS; no decorative gradients or blobs) | *Clear Optical Glass* (only when glass, iOS 26 or Windows 11 styling is requested: Z0–Z3 separation, micro-grain acrylic, `mask-composite: exclude` rim, never glass on glass, both reduced-transparency fallbacks) | *Platform Native*.

3. **Compositor Motion, Choreography & Libraries**
   - **Decide before animating** (`emil-design-eng`): actions done 100+×/day (keyboard shortcuts, command palette) get **no animation**; standard UI stays `< 300ms` (press `100–160ms`, tooltips `125–180ms`, tabs/dropdowns `180–240ms`, exits faster than enters). Do not use `ease-in` on UI; use a custom `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`. Animate compositor properties (`transform`, `opacity`, `clip-path`) only; never `transition: all` or layout properties.
   - **Segmented Controls & Tabs**: prefer a GPU-composited `transform: translate3d(...)` indicator (fixed-width segments) or `clip-path: inset(...)` / a measured indicator (variable-width tabs) over Motion `layoutId`, which runs on the main thread, drops frames under load and distorts class-based `border-radius`. Keep active and inactive label `font-weight` the same (shift colour only) so labels do not jitter. If `layoutId` is needed, wrap it in `<LayoutGroup>` with an inline `style={{ borderRadius }}`.
   - Micro-interactions: `:active { transform: scale(0.97) }`; never enter from `scale(0)` (start at `0.95` with `opacity: 0`); origin-aware popovers; an initial tooltip delay with instant consecutive tooltips; hover lifts behind `@media (hover: hover) and (pointer: fine)`; prefer interruptible CSS transitions and `@starting-style` over keyframes.
   - **Flows & Libraries**: directional step switches (`±14–18px`), interruptible back/forward that keeps drafts, debounced race-safe async validation, live preview sync. Inspect `package.json` first. Adding an npm package needs the user's confirmation unless the request names it (`shadcn/ui` + Radix/Base UI/React Aria, `motion`, `gsap`, `ogl`/`three` only when justified).
   - **Reduced Motion & Lifecycle**: under `prefers-reduced-motion: reduce`, remove spatial movement and scale and stop JS/Canvas/WebGL/GSAP loops, but keep short `120ms` opacity/colour feedback (no blanket `0.01ms` override that hides state changes). Cap WebGL DPR `<= 2`, pause off-screen (`IntersectionObserver`) and in hidden tabs (`visibilitychange`), never spin an idle rAF.

4. **ARIA, `tabIndex`, `dataset` (`data-*`) & Tailwind v4 Contract**
   - **First Rule of ARIA**: native HTML (`<button>`, `<a>`, `<input>`, `<label>`, `<dialog>`, `<details>`) first; never `role="button"` on a `<div>`. Every icon-only button has `aria-label`; decorative SVGs have `aria-hidden="true"`. **Never put `aria-hidden="true"` on a focusable element or its ancestor**; use HTML `inert` for modals and inactive regions.
   - **Widget `aria-*` Parity**: Tabs (`tablist`/`tab`/`tabpanel` + `aria-selected` + live `aria-controls` and `aria-labelledby`), RadioGroup/Segmented (`radiogroup`/`radio` + `aria-checked`), Switch (`switch` + `aria-checked`), Toggle (`aria-pressed`), Disclosure (`aria-expanded` + `aria-controls`), Stepper (`aria-current="step"`), Forms (`aria-invalid="true"` only after validation + live `aria-describedby`, never dangling IDREFs; a pre-mounted `.sr-only` `aria-live="polite"` region; `aria-busy="true"` while in flight).
   - **`tabIndex` Discipline**: **never `tabIndex > 0`**. Use `tabIndex="-1"` for programmatic focus targets (step headings on wizard transition, modals, error summaries) and `tabIndex="0"` only for custom widgets or scrollable regions. Composite widgets (`tablist`, `radiogroup`, `toolbar`, `menu`) implement **roving `tabIndex`** (exactly one `tabIndex="0"` item, siblings `-1`) with Arrow keys and Home/End.
   - **`dataset` (`data-*`) Single Source of Truth**: stamp stable anatomy (`data-slot="..."`) and derive `data-state`, `data-orientation`, `data-theme`, `data-step` from the same state as `aria-*`. Boolean flags (`data-invalid`, `data-disabled`, `data-open`) are **presence-only**: omit them or `delete el.dataset.invalid` when false, **never `data-invalid="false"`**, which still matches `[data-invalid]`.
   - **Tailwind v4 Guards**: put global resets and the default `:focus-visible` inside `@layer base { ... }` so `@layer utilities` (`outline-none`, `focus-visible:*`) wins; register any custom class used with `data-[...]:` / `hover:` through `@utility` (or style it with explicit `[data-slot=...][data-state="active"]` selectors). Composite inputs keep single-owner focus (the `input` has `outline: none`; the wrapper owns `:has(> input:focus-visible)`).

5. **State Completeness, Form Ergonomics, WCAG 2.2 & L0 Hygiene**
   - Cover each of these states the requested UI can reach: Default / Empty / Loading / Error / Hover-Focus-Active / Disabled / Destructive (with Undo or a named confirmation). Keep Submit enabled before the first attempt; disable it with `aria-busy` only while in flight; never block typing or paste; keep labels visible outside inputs (`name`, `autocomplete`, `spellCheck={false}` on slugs and codes).
   - WCAG 2.2 AA: `>= 4.5:1` body and placeholder text, `>= 3:1` large text, UI parts and focus rings; SC 2.5.8 `>= 24×24px` floor (`>= 44×44px` for mobile touch); SC 2.4.11 focus not obscured; SC 2.5.7 a click or keyboard alternative to every drag. L0: `100dvh`, `viewport-fit=cover`, `interactive-widget=resizes-content`, `env(safe-area-inset-*)`, `overscroll-behavior: contain`, mobile inputs `>= 16px`, safe DOM (`textContent`/JSX, never raw `innerHTML`).

6. **Product Copy**
   - **Never print internal design or spec jargon in user-facing UI** (`Shadow-First`, `不预禁用`, `防抖校验`, `零 CLS`, `WCAG`, `IOR`, `Snell`, `Mica`, `3D Liquid Glass`). Write calm, active-voice copy in the user's language; an error says what failed and how to fix it.
   - Never ship fabricated metrics or placeholder text (`99.9%`, `Lorem ipsum`) as real content. Avoid by default: purple-pink neon, emoji as UI icons, fake Dynamic Island toasts, decorative `A · B · C` chrome, a `→` on every button, and `line-through` on completed tasks (keep it for prices and diffs).

## 4. Reference Routing (Load Only What This Task Needs)

| Task focus | Read |
| :--- | :--- |
| Surface modes, art direction, Reject-3-Defaults, typography tiers, 4/8px rhythm, concentric radii, optical alignment, copy and font policy | `${CLAUDE_SKILL_DIR}/references/visual-hierarchy-and-layout.md` |
| True Shadow-First elevation tokens, recessed wells, Tailwind v4 `@layer`/`@utility`, opt-in Clear Optical Glass and its fallbacks | `${CLAUDE_SKILL_DIR}/references/surfaces-and-materials.md` |
| `emil-design-eng` motion decisions, segmented control and tab indicators (`translate3d` / `clip-path`), springs, dynamic flows, reduced motion | `${CLAUDE_SKILL_DIR}/references/interaction-motion-and-gestures.md` |
| Choosing npm libraries (`shadcn/ui`, Base UI/Radix, `motion`, `gsap`, `lenis`, `ogl`/`three`/WebGL shaders), the dependency confirmation gate, performance guardrails | `${CLAUDE_SKILL_DIR}/references/library-selection.md` |
| Full `aria-*` widget matrix, roving `tabIndex`, `dataset` state contract, Tailwind v4 focus ownership, states, WCAG 2.2 and L0 | `${CLAUDE_SKILL_DIR}/references/states-accessibility-and-detox.md` |
| Mapping to SwiftUI (iOS 26+), React Native (Reanimated 3 + RNGH 2), Flutter 3.x, and a semantic `triggerHaptic` wrapper | `${CLAUDE_SKILL_DIR}/references/native-and-cross-platform.md` |
| `ego-browser` capture recipe, `ux-runtime-eval.ts` rules, screenshot review | `${CLAUDE_SKILL_DIR}/references/runtime-verification.md` |

## 5. Static Audit (`ux-audit.ts`)

Run the read-only static auditor on the UI files you created, changed or are reviewing. **If the user or the project prohibited tests or verification scripts, run neither this nor Section 6**: inspect the source and state what was not run.

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-audit.ts <file-or-dir...> [--profile auto|web|mobile|desktop|glass] [--format text|json] [--strict] [--license-strict] [--offline]
```

- Run it in the Bash tool (Git Bash on Windows, the default) exactly so. Only in the PowerShell tool: `bun "$HOME/.claude/skills/ux-craft/scripts/ux-audit.ts"`, with `bun.cmd` when Bun came from npm and `bun.ps1` is blocked. `ux-runtime-eval.ts` follows the same rule.
- It catches unsafe DOM, WCAG/L0 hygiene, Tailwind v4 unlayered `:focus-visible` (`UX-TW4-01`) and unregistered custom-class variants (`UX-TW4-02`), zero-blur fake border shadows (`UX-SHD-01`), positive `tabindex` (`UX-A11Y-07`), `aria-hidden` on focusable content (`UX-A11Y-08`), dangling ARIA IDREFs (`UX-A11Y-09`), `data-*="false"` boolean traps (`UX-DATA-01`), slow or layout-bound motion, and leaked spec copy.
- Fix findings in the code you created or changed; report the others. A clean result is evidence about the source, not proof that the UI looks right.

## 6. Runtime Check (`ego-browser` + `ux-runtime-eval.ts`)

Run it when a runnable Web/PWA URL exists, verification is not prohibited, and the `ego-browser` skill and CLI are installed. **If `ego-browser` is missing or fails to load, skip this section** and report the runtime and screenshot checks as not run. Recipes: `${CLAUDE_SKILL_DIR}/references/runtime-verification.md`.

1. **Capture** in one `ego-browser` TaskSpace, with absolute paths: light desktop, plus each of these that the UI has and the change touches: a focused input in error, a focused composite input, a tab or segmented switch, dark mode, mobile `393px`. Collect `page.snapshot()`, `page.screenshot()` and the collector's metrics (`bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts --collector`).
2. **Evaluate**:
   ```bash
   bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts <capture.json> [--profile web|mobile|desktop|glass] [--format text|json] [--strict]
   ```
   It checks overflow, WCAG contrast, target size, double focus/error rings (`RT-A11Y-06`), active tab/radio differentiation (`RT-ST-01`), the runtime `tabIndex`/`aria-hidden`/IDREF/roving contract (`RT-A11Y-07`), and indicator motion (`RT-MOT-01`, only when the capture includes `motionChecks`). Mobile target sizes follow each state's viewport width; checks it could not run are listed under "Not checked".
3. **Screenshot review**: `Read` every screenshot. Do not anchor on a clean script result: look for flat or missing elevation, double rings, unclear active states, nested cards, leaked spec copy and uneven spacing.
4. **Stop**: fix the findings inside the requested scope, then capture and evaluate once more. A finding that still fails after that second round, or lies outside the request, goes into the report; do not loop further.
5. **Teardown & report**: close non-preview TaskSpaces with `await task.finish({ keep: [] })`. Report static, runtime, screenshot and unverified parts separately.

## 7. Usage Ledger & Self-Improvement (RSI)

### Usage ledger

At the close of a Build, Polish or Review run (and after an RSI round), record silently: no confirmation, no mention in the reply. A subagent skips it.

```text
bun ~/.claude/skills/review-full/scripts/usage-ledger.ts record --skill ux-craft --session "${CLAUDE_SESSION_ID}" --event "mode=<build|polish|review|rsi> surface=<existing|canvas|glass|native> static=<pass|fail|skip> runtime=<pass|fail|skip>"
```

- Run it in the Bash tool (Git Bash on Windows, the default) exactly so: a `$` in the path makes the allow rule miss. Only in the PowerShell tool: `bun "$HOME/.claude/skills/review-full/scripts/usage-ledger.ts"`, with `bun.cmd` when Bun came from npm and `bun.ps1` is blocked.
- No `bun`: `node` 24 or later, same arguments. Neither, a `--session` value still in `${...}` form, or any failure: skip, do not retry, say nothing. Never write the ledger by hand.

### Self-improvement (RSI)

When this skill itself is at fault, record it silently, with the shell rules and failure handling of the usage ledger, `bun` only: two of its rules cannot both hold (`conflict`); it gives no path, so you stop or invent one (`no-path`); a rule or script passes a result later shown wrong (`false-pass`) or blocks a correct one (`false-block`). Defects of the target project are not recorded.

```text
bun ~/.claude/skills/review-full/scripts/rsi.ts record --skill ux-craft --kind <kind> --asset <SKILL.md|references/<f>.md|scripts/<f>.ts> --cause "<why this file lets it through>" --symptom "<what happened>" --session "${CLAUDE_SESSION_ID}"
```

Before recording, read the Recording section of `~/.claude/skills/review-full/references/rsi.md`. After `record` printed `round due`, the reply ends with one line in the reply language naming `OD-<n>` and `/ux-craft rsi`. A round runs only when the user asks for it (`/ux-craft rsi`). `SKILL.md` stays under 20,000 characters.
