# Interaction Design, Motion Physics & Silky Component Choreography

This reference draws on Emil Kowalski (`emil-design-eng` / *animations.dev* / Sonner / Vaul), Rauno Freiberg (*Invisible Details of Interaction Design*), Apple WWDC18/23, Google Material 3 Expressive and the `app-craft-pro` physical-feel notes. Core principles: **speed and smoothness first, GPU-composited properties first, no blocking on frequent actions.**

The timings, curves and motion styles below are defaults for a new build that has no existing design system or brand. The user's request, the project's brand or its existing design system overrides them. Reduced-motion rules stay binding.

---

## 1. Four Motion Decision Questions (Emil Kowalski Animation Decision Framework)

Before you write any animation code, answer these 4 questions in order:

1. **Should it move at all? (Frequency decides.)**
   - **100+ times a day, or triggered by keyboard shortcuts** (command palette, moving up and down a list with the keyboard): **no animation** by default (Raycast principle: animation makes frequent actions feel slow).
   - **Dozens of times a day** (ordinary hover, form toggles): very restrained or very fast (`100–160ms`).
   - **Occasional** (segment switches, step changes, dropdowns, modals, toasts): standard restrained motion (`160–240ms`).
   - **Rare or first-time** (deploy-complete confirmation, first-run onboarding): one light, choreographed accent is acceptable.
2. **What is the motion for?** Spatial continuity, state-change signal, tactile confirmation, or avoiding a hard jump. If it is there only to look nice and it runs often, remove it.
3. **Which easing curve? (Avoid `ease-in` on UI by default.)**
   - `ease-in` starts slowly, so it feels sluggish in the first 50ms, when the eye is most focused. **Default to a strong custom `ease-out` for every UI entrance and control response.**
   - On-screen movement and thumb slides can use a strong `ease-out` or a strong `ease-in-out`; colour and opacity fades use `ease`; constant-rate progress uses `linear`:
   ```css
   :root {
     /* Emil Kowalski's strong ease-out: very fast start, soft settle */
     --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
     /* Large on-screen movement or morph */
     --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
     /* iOS drawer curve */
     --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);
   }
   ```
4. **Duration ceiling**: by default, keep standard UI interactions **`< 300ms`** (button press `100–160ms`, tooltips and small popovers `125–180ms`, segment thumbs and dropdowns `180–240ms`, drawers and modals `200–350ms`; exits slightly faster than entrances).

---

## 2. Silky Segmented Controls & Tab Switching

> **Note (from `emil-design-eng`)**: Motion (Framer Motion) `layout` / `layoutId` shared layout animations **run on the JS main thread in all versions**. The Vercel dashboard tabs used `layoutId` and dropped frames while the page rendered; switching to **GPU-composited CSS `transform` / `clip-path`** fixed it. When `layoutId` is mixed with class-based CSS radii (such as `rounded-lg`) or nested inside a parent that animates position, the FLIP `scaleX` projection easily distorts the corners and stutters.

### 2.1 Fixed-Width Segmented Control (e.g. 3 team sizes): Pure GPU `translate3d` Thumb (Preferred)
No JS measurement, no radius stretching, runs on the compositor at up to 120fps, and **rapid repeated clicks always retarget smoothly mid-flight**:

```css
[data-slot="segmented-control"] {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--seg-count, 3), minmax(0, 1fr));
  padding: 4px;
  border-radius: 12px;
  background: var(--surface-well);
  box-shadow: var(--shadow-track);
}
[data-slot="segmented-thumb"] {
  position: absolute;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc((100% - 8px) / var(--seg-count, 3));
  border-radius: 8px; /* Concentric: 12 - 4 = 8px */
  background: var(--surface-1);
  box-shadow: var(--shadow-thumb);
  transform: translate3d(calc(var(--active-index, 0) * 100%), 0, 0);
  transition: transform 220ms var(--ease-out);
  pointer-events: none;
}
[data-slot="segmented-item"] {
  position: relative;
  z-index: 1;
  font-weight: 500; /* Constant weight: change only color between states; switching 500→600 makes text width jump */
  color: var(--ink-3);
  transition: color 180ms ease;
}
[data-slot="segmented-item"][data-state="active"] {
  color: var(--ink-1);
}
```

### 2.2 Variable-Width Tab Bar (e.g. `TOML | package.json | CLI`): Two Distortion-Free Options
1. **Option A: measurement + GPU `translate3d` + `width`, or `clip-path: inset(...)` (Emil Kowalski)**:
   - **Emil's two-layer `clip-path: inset()`**: duplicate the tab row as a highlighted active layer (`aria-hidden="true"`, `pointer-events: none`) and stack it directly over the original row. Slide it with `clip-path: inset(0px rightPx 0px leftPx round 8px)` + `transition: clip-path 220ms var(--ease-out)`. As the edge sweeps over the text, the text colour switches pixel by pixel in sync.
   - If the indicator needs its own outer `box-shadow` (`clip-path` clips outer shadows), use a separate `[data-slot="tabs-indicator"]` layer. Read the selected button's `offsetLeft` / `offsetWidth` and render a soft shadowed pill with `transform: translate3d(x, 0, 0)` + `width`. Do not animate the first frame, so the pill does not slide in on initial page load; after the first interaction, use `transition: transform 220ms var(--ease-out), width 220ms var(--ease-out)`. Keep the label `font-weight: 500` constant.
2. **If you need Motion `layoutId`**: scope it with `<LayoutGroup id="...">`, keep it out of parent `transform` containers, declare an inline `style={{ borderRadius: 8 }}` so Motion corrects the radius automatically, and use smooth, soft parameters `{ type: "spring", visualDuration: 0.24, bounce: 0.08 }` (avoid high stiffness with high damping, which feels dead).

---

## 3. General Micro-Interactions & Performance Rules

1. **Press feedback**: by default, give clickable buttons `:active { transform: scale(0.97); }` (`transition: transform 150ms var(--ease-out)`; do not go below `0.95`).
2. **Avoid entering from `scale(0)`**: start cards, popovers and dropdown menus at `scale(0.95)` + `opacity: 0`. Set popover/dropdown `transform-origin` to the trigger (centred modals excepted).
3. **No sticky hover on touch**: wrap every visual-only `:hover` lift or scale in `@media (hover: hover) and (pointer: fine)`, so the hover state does not stick after a tap on a phone.
4. **Tooltips: slow first, fast after**: delay the first hover `300–400ms` to avoid accidental triggers; when moving between tooltips in the same group, skip the delay and transition (set `data-instant` to `0ms`).
5. **Prefer CSS transitions / `@starting-style` over keyframes**: build frequent, interruptible UI (toasts, drawers, thumbs, expanding regions) with CSS transitions, which retarget naturally when interrupted. A `@keyframes` animation retriggered mid-flight snaps back to the start.
6. **Avoid frequent CSS variable updates on parent containers**: during drag or pointer-following interactions, do not call `setProperty('--y', ...)` on a large container every frame (it recalculates styles for every descendant). Set `element.style.transform` on the target element directly.
7. **Animate compositor properties only**: avoid `transition: all`; prefer `transform`, `opacity` and `clip-path` (if needed, add a light `filter: blur(2px)` to mask ghosting in text cross-fades, and keep blur `< 20px`).

---

## 4. Spring Physics (Spatial vs Effects, JS-Level Reduced Motion & Sleep)

Use springs where **gesture momentum or interruptible drag is actually needed** (drawers, swipe-back, drag-to-reorder):
- **Material 3 Expressive two-class split**: **Spatial Springs** (position and scale; a very restrained bounce is acceptable); **Effects Springs** (colour and opacity; critically damped, zero overshoot).
- **JS-level `prefers-reduced-motion` short-circuit** + **stop `requestAnimationFrame` once the spring settles** + **sleep off-screen and in background tabs with `IntersectionObserver` / `visibilitychange`** (do not leave rAF spinning idle).

```ts
export const SPRING_PRESETS = {
  effectsSmooth: { stiffness: 300, damping: 35 },
  spatialSmooth: { stiffness: 320, damping: 30 },
  spatialSnappy: { stiffness: 380, damping: 32 },
} as const;

export function projectVelocity(velocityPxPerSec: number, decelerationRate = 0.998): number {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

export function rubberBand(delta: number, maxSpan = 140, coefficient = 0.55): number {
  const sign = delta < 0 ? -1 : 1;
  const distance = Math.abs(delta);
  return sign * (1 - 1 / ((distance * coefficient) / maxSpan + 1)) * maxSpan;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
```

---

## 5. Dynamic Multi-Step Flow Choreography (Setup Wizards / Async Interaction / Live Sync)

1. **Direction-aware, interruptible back navigation**: step changes use a small shift (`±14–18px` + `opacity`, `180–220ms var(--ease-out)`). Allow going back at any point, and **keep the user's full draft**.
2. **Smooth conditional branches**: in React use `AnimatePresence`; in CSS use `grid-template-rows: 0fr → 1fr` + `opacity`, with no flash.
3. **Async validation and staged submission**: debounce `250–320ms` + discard stale responses with a request sequence number or `AbortController`. While submitting, show clear stage progress; on failure, allow retry in place without clearing input. Announce state changes through `aria-live="polite"` and move focus in order.

---

## 6. Intentional `prefers-reduced-motion` (Keep State, Drop Movement)

Following `emil-design-eng` and `impeccable/audit.md`: **reduced motion is not a blunt global `0.01ms` override that erases all feedback**. Remove large movement, scale and shake animations, and **keep short, soft `opacity` / `color` transitions (for example `120ms ease`)** so state changes stay perceivable. Also short-circuit JS physics and WebGL loops:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    scroll-behavior: auto !important;
  }
  [data-motion="spatial"] {
    transition-duration: 0.01ms !important;
    animation: none !important;
  }
  [data-motion="fade"] {
    transition-property: opacity, color, background-color !important;
    transition-duration: 120ms !important;
    animation-duration: 120ms !important;
  }
}
```
