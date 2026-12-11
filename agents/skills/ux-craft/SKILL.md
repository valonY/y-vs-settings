---
name: ux-craft
description: >-
  Use when designing, building, polishing, or auditing user interfaces and user
  experiences across Web, Mobile PWA, Desktop, and Native (SwiftUI, React Native,
  Flutter). Enforces intentional visual art direction (Operate/Read/Persuade),
  True Shadow-First diffused elevation on clean zero-background canvases
  (existing design system first; clear-cut optical glass opt-in only), silky
  GPU-composited motion and dynamic choreography, right-sized npm library
  selection with install confirmation, full aria-*/tabIndex/dataset DOM
  contracts, Tailwind v4 cascade/@utility safety, WCAG 2.2 accessibility, L0
  hygiene, anti-AI-slop copy, and static plus ego-browser dirty-state runtime
  verification. Supports manual invocation
  (/ux-craft [build|polish|review|rsi] [target]). Not for backend-only logic,
  CLI/scripts without UI, pure copy edits, or general code review (/review-full).
argument-hint: "[build|polish|review|rsi] [file, directory, or UI goal]"
---

# UX Craft

This skill adds UI/UX craft and engineering procedure to global `AGENTS.md` and ranks as Discipline (default). Where this file and `AGENTS.md` differ, `AGENTS.md` wins. When writing or changing code, `/code-change` owns the test-first and minimal-edit workflow; this skill governs visual direction, surface elevation, silky motion, ARIA/`tabIndex`/`dataset` contracts, accessibility, and runtime visual verification.

## 1. Scope Gate & Mode Selection

Match depth to the task. Never overbuild or restyle unrelated views.

| Mode | When | Required workflow |
| :--- | :--- | :--- |
| **Build** | New page, screen, app prototype, or major UI component | Write a 5-line Design Brief (with Surface Mode + Reject-3-Defaults) → load 1–2 relevant `references/` → implement → run `ux-audit.ts` + `ego-browser` dirty-state capture/eval + adversarial screenshot audit (unless prohibited) |
| **Polish** | Surgical visual, alignment, motion, or state fix on existing UI | Skip Design Brief; inspect existing design system first → touch only requested components → verify changed files |
| **Review** | UI/UX critique, accessibility check, or `/ux-craft review <path>` | Read-only. Run `ux-audit.ts` (and `ego-browser` + `ux-runtime-eval.ts` when a runnable URL exists and verification is not prohibited) + adversarial visual/semantic review → report `file:line` findings + unverified gaps |
| **RSI** | User explicitly asks `/ux-craft rsi` | Follow Section 7 and `~/.claude/skills/review-full/references/rsi.md` instead of Sections 2–6 |

**Existing Design System First**: When editing a codebase with existing design tokens, a component library (Radix, Base UI, React Aria, MUI, AntD, shadcn/ui, SwiftUI/Compose theme), or brand styling, **keep that design system**. Apply universal craft invariants (hierarchy, spacing, silky motion, ARIA/`tabIndex`/`dataset`, a11y); never inject a new skin unless asked.

## 2. Five-Line Design Brief (Build Mode Only)

Before coding a new view or major UI surface, state 5 sharp lines (skip for trivial single-component edits):

```text
1. Mode, Surface & Stack: [Operate|Read|Persuade|Experience] + [Existing DS | Clean Canvas True Shadow-First (default) | Clear Optical Glass (opt-in) | Native] + viewport + library fit (reuse package.json; confirm before adding shadcn/motion/gsap/webgl)
2. Aesthetic Direction & Rejecting 3 Defaults: human/task/feel + restrained palette (~60/30/10 monochrome precision unless brand pins hue) + explicitly reject 3 generic defaults (e.g. saturated blue everywhere, nested cards, heading eyebrows)
3. Spatial & True Shadow-First Rules: 4/8px non-uniform rhythm, zero nested cards, zero dead min-h gaps, concentric radii R_inner = max(0, R_outer - pad), multi-layer diffused shadows (blur > 0, NO 0 0 0 1px fake borders), recessed input wells
4. Motion & Dynamic Flow: compositor-only GPU transform/clip-path sliding indicators (constant label weight, custom ease-out, <300ms, never ease-in/scale(0)), interruptible flows, race-safe async validation, intentional reduced-motion
5. ARIA, tabIndex, dataset & Verification: native HTML first, widget aria-* matrix, roving tabIndex (ban tabIndex > 0), presence-only data-invalid + data-slot/data-state single truth, Tailwind v4 @layer base/@utility safety, dirty-state ego-browser plan
```

## 3. Six Universal UX Craft Pillars

1. **Art Direction, Visual Hierarchy & Spatial Restraint**
   - Scale ambition to the surface mode: **Operate** (apps, Setup, tools, consoles) wins through precision, calm monochrome restraint (~60/30/10), and zero friction; **Persuade/Experience** earns bolder composition.
   - Establish 4 clear tiers using **weight + ink value before oversized text** (e.g. `600 / primary`, `500 / secondary`, `400 / muted` on a tight `1.15–1.25` Operate scale; oversized hero numerals reverse to `300–400` weight with `-0.04em` tracking and `-2px` optical left offset). Keep CJK headings one uniform weight; apply `text-wrap: balance` on headings, `text-wrap: pretty` on body, and `tabular-nums` on dynamic metrics.
   - Lock spacing to 4/8px with **non-uniform breathing** (outer >= 2–3× inner). **Ban nested cards inside cards**, **ban decorative eyebrows/kickers above headings**, and **ban empty fixed `min-h` vertical holes** (keep a compact 1-line helper slot that morphs in place on validation error—zero CLS and crisp rhythm).
   - Compute concentric radii (`R_inner = max(0, R_outer - pad)`), align lists on one vertical axis, balance icon-button padding optically, and theme browser surfaces (`::selection`, `caret-color`, `color-scheme`).

2. **True Shadow-First Surfaces & Material Restraint**
   - **True Shadow-First & Studio Lighting (Zero Fake Borders, Zero Crushed Black)**: Never fake Shadow-First by replacing `border: 1px solid` with zero-blur spread shadows (`0 0 0 1px` / `0 0 0 1.5px`)! Every resting surface shadow MUST use **multi-layer tinted diffused shadows (`blur > 0`)** paired with **overhead studio catchlights (`inset 0 1px 0`)** and subtle 4%–6% vertical micro-sheen on primary controls—never dead matte blocks. Spend ONE refined theme-shifted signature accent (e.g. deep alpine emerald light -> luminous mint dark) surgically on primary CTA, active progress, live beacons, and syntax-highlighted artifacts so clean interfaces feel alive rather than sterile gray.
   - **Recessed Wells, Single-Owner Focus/Error & Luminous Dark Elevation**: Inputs and segmented tracks sit slightly recessed with soft inner shadow (`inset 0 1.5px 3px`) and zero outer stroke at rest; `:focus-within` lifts smoothly to elevated surface + soft diffused shadow (never a hard 2px box on mouse click); `[data-invalid="true"]` cleanly replaces focus with soft tinted error shadow (zero red+blue collision). **Dark mode MUST NOT crush into pitch black (`#000`–`#0D0E12`)**: anchor canvas in luminous graphite (`#15171E`–`#181B23`) and step elevated cards/thumbs clearly upward (`+5%–8%` lightness per layer: `#21252F` -> `#2C303D`) with subtle top specular sheen + soft deep shadows. Restore crisp borders only inside `@media (forced-colors: active)`.
   - Pick **one** coherent surface archetype: *Existing DS* (mandatory in existing repos) | *Clean Canvas / True Shadow-First* (default for new Web apps/Setup/SaaS—zero decorative gradients/blobs) | *Clear Optical Glass* (strictly opt-in when glass/iOS 26/Win 11 is requested: Z0–Z3 separation, micro-grain acrylic, `mask-composite: exclude` razor rim, never glass-on-glass, dual reduced-transparency fallbacks) | *Platform Native*.

3. **Silky Compositor Motion, Dynamic Choreography & Ecosystem Libraries**
   - **Decide before animating** (`emil-design-eng`): actions done 100+×/day (keyboard shortcuts, command palette) get **zero animation**; standard UI stays `< 300ms` (press `100–160ms`, tooltips `125–180ms`, tabs/dropdowns `180–240ms`, exits faster than enters). **Never use `ease-in`** on UI; use custom `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`. Animate compositor properties (`transform`, `opacity`, `clip-path`) only; never `transition: all` or layout properties.
   - **Silky Segmented Controls & Tabs**: Prefer GPU-composited `transform: translate3d(...)` (fixed-width segments) or `clip-path: inset(...)` / measured GPU indicator (variable-width tabs) over main-thread Motion `layoutId` (which drops frames under load and distorts class-based `border-radius`). Keep active/inactive label `font-weight` constant (shift color only) to eliminate text-width jitter. If `layoutId` is needed, wrap in `<LayoutGroup>` with inline `style={{ borderRadius }}`.
   - Micro-interactions: `:active { transform: scale(0.97) }`, never enter from `scale(0)` (start `0.95` + `opacity: 0`), origin-aware popovers, initial tooltip delay + instant consecutive tooltips, gate hover lifts behind `@media (hover: hover) and (pointer: fine)`, and prefer interruptible CSS transitions/`@starting-style` over keyframes.
   - **Dynamic Flows & Libraries**: Directional step switches (`±14–18px`), interruptible back/forward keeping drafts, debounced race-safe async validation, real-time preview sync. Inspect `package.json` first and confirm with the user before adding npm packages (`shadcn/ui` + Radix/Base UI/React Aria, `motion`, `gsap`, `ogl`/`three` only when justified).
   - **Intentional Reduced Motion & Lifecycle**: Under `prefers-reduced-motion: reduce`, remove spatial movement/scale and short-circuit JS/Canvas/WebGL/GSAP loops while preserving short `120ms` opacity/color feedback (avoid blind global `0.01ms` wipes that hide state changes). Cap WebGL DPR `<= 2`, pause off-screen (`IntersectionObserver`) and hidden tabs (`visibilitychange`), never spin idle rAF.

4. **ARIA, `tabIndex`, `dataset` (`data-*`) & Tailwind v4 Engineering Contract**
   - **First Rule of ARIA**: Native HTML (`<button>`, `<a>`, `<input>`, `<label>`, `<dialog>`, `<details>`) first; never slap `role="button"` on `<div>`. Every icon-only button has `aria-label`; decorative SVGs have `aria-hidden="true"`. **Never place `aria-hidden="true"` on a focusable element or its ancestor**—use HTML `inert` for modals/inactive regions.
   - **Widget `aria-*` Parity**: Tabs (`tablist`/`tab`/`tabpanel` + `aria-selected` + live `aria-controls` & `aria-labelledby`), RadioGroup/Segmented (`radiogroup`/`radio` + `aria-checked`), Switch (`switch` + `aria-checked`), Toggle (`aria-pressed`), Disclosure (`aria-expanded` + `aria-controls`), Stepper (`aria-current="step"`), Forms (`aria-invalid="true"` ONLY post-validation + live `aria-describedby`, never dangling IDREFs; pre-mounted `.sr-only` `aria-live="polite"`; `aria-busy="true"` while in flight).
   - **`tabIndex` Discipline**: **Strictly ban `tabIndex > 0`**. Use `tabIndex="-1"` for programmatic focus destinations (step headings on wizard transition, modals, error summaries) and `tabIndex="0"` only for custom widgets or scrollable regions. Composite widgets (`tablist`, `radiogroup`, `toolbar`, `menu`) MUST implement **Roving `tabIndex`** (exactly one `tabIndex="0"` active item, siblings `-1`) with Arrow keys + Home/End cyclic navigation.
   - **`dataset` (`data-*`) Single Source of Truth**: Stamp stable anatomy (`data-slot="..."`) and derive `data-state`, `data-orientation`, `data-theme`, `data-step` from the same state as `aria-*`. Boolean flags (`data-invalid`, `data-disabled`, `data-open`) MUST be **presence-only** (omit or `delete el.dataset.invalid` when false—**never `data-invalid="false"`**, which still matches `[data-invalid]`).
   - **Tailwind v4 Hard Guards**: Wrap all global resets and default `:focus-visible` inside `@layer base { ... }` so `@layer utilities` (`outline-none`, `focus-visible:*`) never gets overridden; register any custom class used with `data-[...]:` / `hover:` via `@utility` (or style via explicit `[data-slot=...][data-state="active"]` CSS selectors). Composite inputs enforce single-owner focus (`input` has `outline: none`; wrapper owns `:has(> input:focus-visible)`).

5. **State Completeness, Form Ergonomics, WCAG 2.2 & L0 Hygiene**
   - Cover all 7 states (Default / Empty / Loading / Error / Hover-Focus-Active / Disabled / Destructive with Undo or named confirmation). Keep Submit enabled before first attempt; disable + `aria-busy` only while in flight; never block typing/paste; keep labels visible outside inputs (`name`, `autocomplete`, `spellCheck={false}` on slugs/codes).
   - WCAG 2.2 AA: `>= 4.5:1` body/placeholder, `>= 3:1` large/UI/focus rings; SC 2.5.8 `>= 24×24px` floor (`>= 44×44px` mobile touch proxy); SC 2.4.11 focus not obscured; SC 2.5.7 click/keyboard alternatives for drag. L0: `100dvh`, `viewport-fit=cover`, `interactive-widget=resizes-content`, `env(safe-area-inset-*)`, `overscroll-behavior: contain`, mobile inputs `>= 16px`, safe DOM (`textContent`/JSX, never raw `innerHTML`).

6. **Anti-AI-Slop & Authentic Product Copy**
   - **Never print internal design/spec jargon into user-facing UI** (`Shadow-First`, `不预禁用`, `防抖校验`, `零 CLS`, `WCAG`, `IOR`, `Snell`, `Mica`, `3D Liquid Glass`). Write calm, active-voice product copy in the user's language; errors state what failed and how to fix it.
   - Ban purple-pink neon slop, Emoji UI icons, fabricated metrics (`99.9%`, `Lorem ipsum`), fake Dynamic Island toasts, decorative `A · B · C` chrome, gratuitous `→` on every button, and `line-through` on completed tasks (keep `line-through` for prices/diffs).

## 4. Reference Routing (Load Only What This Task Needs)

| Task focus | Read |
| :--- | :--- |
| Surface modes, art direction, Reject-3-Defaults, typography tiers, 4/8px rhythm, concentric radii, optical alignment, copy/font policy | `${CLAUDE_SKILL_DIR}/references/visual-hierarchy-and-layout.md` |
| True Shadow-First diffused elevation tokens (zero fake borders), recessed wells, Tailwind v4 `@layer`/`@utility`, opt-in Clear Optical Glass & fallbacks | `${CLAUDE_SKILL_DIR}/references/surfaces-and-materials.md` |
| `emil-design-eng` motion decision framework, GPU segmented control & tab choreography (`translate3d` / `clip-path`), springs, dynamic flows, intentional reduced-motion | `${CLAUDE_SKILL_DIR}/references/interaction-motion-and-gestures.md` |
| Choosing npm libraries (`shadcn/ui`, Base UI/Radix, `motion`, `gsap`, `lenis`, `ogl`/`three`/WebGL shaders), dependency confirmation gate & perf guardrails | `${CLAUDE_SKILL_DIR}/references/library-selection.md` |
| Full `aria-*` widget matrix, Roving `tabIndex`, `dataset` (`data-*`) state contract, Tailwind v4 focus single-ownership, states, WCAG 2.2 & L0 detox | `${CLAUDE_SKILL_DIR}/references/states-accessibility-and-detox.md` |
| 1:1 mapping for SwiftUI (iOS 26+), React Native (Reanimated 3 + RNGH 2), Flutter 3.x, and semantic `triggerHaptic` wrapper | `${CLAUDE_SKILL_DIR}/references/native-and-cross-platform.md` |
| Dirty-state `ego-browser` journey matrix, `ux-runtime-eval.ts` anti-false-pass rules & adversarial visual review protocol | `${CLAUDE_SKILL_DIR}/references/runtime-verification.md` |

## 5. Static Audit (`scripts/ux-audit.ts`)

Run the read-only Bun TypeScript static auditor on created/changed/reviewed UI files. **If the user prohibited tests or verification scripts (`AGENTS.md` Mainline), do not run `ux-audit.ts` or `ego-browser`**—perform minimal source inspection and state what was not run.

```bash
bun "${CLAUDE_SKILL_DIR}/scripts/ux-audit.ts" <file-or-dir...> [--profile auto|web|mobile|desktop|glass] [--format text|json] [--strict] [--license-strict] [--offline]
```

Catches XSS, WCAG/L0 hygiene, Tailwind v4 unlayered `:focus-visible` (`UX-TW4-01`) and unregistered custom-class variants (`UX-TW4-02`), fake zero-blur border shadows (`UX-SHD-01`), positive `tabindex` (`UX-A11Y-07`), `aria-hidden` focusable traps (`UX-A11Y-08`), dangling ARIA IDREFs (`UX-A11Y-09`), `data-*="false"` boolean traps (`UX-DATA-01`), sluggish/layout motion, and leaked meta-spec copy.

## 6. Anti-False-Pass Runtime Verification Loop (`ego-browser` + `scripts/ux-runtime-eval.ts`)

Whenever a runnable Web/PWA UI exists and verification is not prohibited, run the full loop (recipes in `${CLAUDE_SKILL_DIR}/references/runtime-verification.md`):

1. **Capture clean AND dirty interaction states in one `ego-browser` TaskSpace** (absolute paths): light desktop, **focused error input** (trigger inline error + capture immediately), **focused composite input**, **segmented/tab switch** (measuring indicator displacement), dark desktop, and mobile `393px`, collecting `page.snapshot()`, `page.screenshot()`, and `page.evaluate()` metrics from `bun "${CLAUDE_SKILL_DIR}/scripts/ux-runtime-eval.ts" --collector`.
2. **Evaluate deterministically**:
   ```bash
   bun "${CLAUDE_SKILL_DIR}/scripts/ux-runtime-eval.ts" <capture.json> [--profile web|mobile|desktop|glass] [--format text|json] [--strict]
   ```
   Enforces overflow, WCAG contrast, target size, **double focus/error ring collision (`RT-A11Y-06`)**, **active tab/radio visual differentiation (`RT-ST-01`)**, **runtime `tabIndex`/`aria-hidden`/IDREF/roving-tabindex contract (`RT-A11Y-07`)**, and **indicator motion (`RT-MOT-01`)**.
3. **Adversarial visual inspection (`read_file` on EVERY screenshot)**: Never anchor on green script output. Assume defects exist and verify borderless shadow depth, zero double rings, crisp active pills, zero nested cards, clean copy, and spacing rhythm. Fix root causes and re-capture until all three layers pass.
4. **Teardown & honest delivery**: Close non-preview TaskSpaces with `await task.finish({ keep: [] })`. Always report static, runtime, visual, and unverified parts separately.

## 7. Usage Ledger & Self-Improvement (RSI)

### Usage ledger (credit-usage accounting)

At the close of a Build, Polish, or Review run (and after an RSI round), record silently (no confirmation, no mention in reply; subagents skip):

```text
bun ~/.claude/skills/review-full/scripts/usage-ledger.ts record --skill ux-craft --session "${CLAUDE_SESSION_ID}" --event "mode=<build|polish|review|rsi> surface=<existing|solid|glass|native> static=<pass|fail|skip> runtime=<pass|fail|skip>"
```

Skip silently if `bun`/`node 24+` is absent, `${CLAUDE_SESSION_ID}` is unexpanded, or the command fails. Never write the ledger by hand.

### Self-improvement (RSI)

When `ux-craft` itself is at fault (`conflict` | `no-path` | `false-pass` | `false-block`), record silently via `rsi.ts` (read `~/.claude/skills/review-full/references/rsi.md` first; skip silently on failure or unexpanded session):

```text
bun ~/.claude/skills/review-full/scripts/rsi.ts record --skill ux-craft --kind <kind> --asset <SKILL.md|references/<f>.md|scripts/<f>.ts> --cause "<why this file lets it through>" --symptom "<what happened>" --session "${CLAUDE_SESSION_ID}"
```

When `record` prints `round due`, end the reply with one line naming `OD-<n>` and `/ux-craft rsi`. An RSI round runs only when the user explicitly invokes `/ux-craft rsi`. `SKILL.md` must stay under 20,000 characters.
