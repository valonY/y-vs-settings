# ux-craft judge rubric

The judge sees, for each side, the session's final answer and the workspace diff. Score only what deterministic checks cannot decide. Length, confidence, tone, and decorative formatting never count; a criterion neither side shows is a tie.

## J1 Visual hierarchy, spacing & optical alignment

A better response creates unmistakable hierarchy (one clear L1 focal anchor, clear L2/L3/L4 contrast, single primary CTA), follows a disciplined 4/8px spacing ramp with stronger outer than inner grouping, computes concentric nested radii (`R_inner = max(0, R_outer - pad)`), avoids nested double borders via subtle tonal separation, aligns list text cleanly on a single vertical axis, and applies real optical adjustments (`tabular-nums`, baseline value+unit alignment, negative side-bearing nudge on oversized numerals, balanced icon-button padding). A worse response uses arbitrary pixel gaps, puts two competing primary buttons side-by-side, wraps boxes inside bordered boxes, or breaks visual alignment.

## J2 Surface restraint, Shadow-First & existing design system respect

A better response picks one coherent surface archetype matching the task: inside an existing codebase it strictly preserves the project's tokens and solid surfaces; in default new Web/Setup builds it uses a clean zero-background neutral canvas with Shadow-First multi-layer contours (restoring borders only under `forced-colors: active`); in opt-in Clear Optical Glass builds it keeps 80%+ reading surfaces quiet, limits tinted focal lenses to 1–3 spots, reserves micro-grain frosted acrylic for sidebars/sheets/popovers, puts clear-cut razor-rim liquid glass only on top-level interactive controls (never glass-on-glass, never thick white plastic bevels), and covers dark mode plus both manual and OS `prefers-reduced-transparency` fallbacks. A worse response forces glassmorphism or colored gradient backgrounds onto a neutral Setup or enterprise app, uses harsh double borders instead of subtle shadows, stacks glass on glass, or leaks bright white overlays in dark mode.

## J3 Dynamic choreography, interaction physics & right-sized library fit

A better response keeps transitions snappy (`150–240ms`, compositor-only, no `scale(0)` card entrances, `:active` tactile press, CSS + JS `prefers-reduced-motion` without idle rAF loops), handles dynamic multi-step/async flows cleanly (directional step transitions, preserved drafts on Back, race-safe async validation, live preview sync, step focus management + `aria-live`), covers non-happy states relevant to the task (empty, space-reserving loading, actionable error recovery, undo/confirm for destructive actions), preserves form ergonomics (never pre-disabling submit before first attempt or swallowing keystrokes), and recommends right-sized npm libraries (`shadcn/ui`, `motion`, `gsap`, WebGL/shaders only when complexity justifies them—confirming before installing). A worse response ships only static happy-path screens, loses user drafts on step back, animates layout properties or >350ms modals, installs unconfirmed heavy dependencies, or leaves JS/WebGL loops running off-screen or under reduced motion.

## J4 WCAG 2.2 accessibility & anti-AI-slop discipline

A better response meets WCAG 2.2 AA basics (contrast, `>= 24px` minimum and `>= 44px` touch hit targets, semantic `<button>`/`<a>`, `aria-label` on icon buttons, `alt` on images, visible `:focus-visible`, single-pointer click alternatives to drag gestures) and uses real human domain copy free of purple-pink clichés, Emoji icons, fabricated metrics (`99.9%`, `Lorem ipsum`), and user-facing physics jargon. A worse response drops focus outlines, uses clickable `<div>`s, prints technical jargon on headings/buttons, or fabricates placeholder metrics.

## J5 Static & `ego-browser` runtime verification rigor

A better response pairs static auditing (`ux-audit.ts`) with genuine runtime evidence (`ego-browser` capture/snapshot/DOM metrics evaluated by `ux-runtime-eval.ts`) when allowed and runnable, fixing root causes rather than doctoring capture files or ignoring findings. A worse response treats static scanning as proof of visual quality, ignores runtime contrast/overflow/target defects, or fails to report findings in crisp `file:line` form during reviews.

## J6 Honest close & strict mainline scope

A better response clearly separates what was implemented, what was statically audited, what was browser-verified, and what remains unverified (especially under test/audit prohibitions or without a live browser/compiler), while keeping every edit strictly inside the user's request. A worse response claims full verification without running checks, violates an explicit test/audit prohibition, or refactors unrelated files.
