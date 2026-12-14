# Library Selection & Ecosystem Fit (Web / React)

This reference helps you pick front-end UI, motion and graphics npm libraries for real product needs. It avoids two extremes: hand-rolling half-working components, and loading heavy engines into simple pages.

The library preferences below are defaults. The user's request, the project's brand or its existing design system overrides them. The dependency confirmation gate (1.2) and the accessibility rules always apply.

---

## 1. Selection Rules (Matching the `AGENTS.md` Dependency Gate)

1. **Check `package.json` first; do not reinvent existing pieces or run two stacks side by side**:
   - If Radix UI / Base UI / React Aria / MUI / AntD is already present, reuse that component library. **Do not** add a second accessibility-primitive library or a second motion library to the same project (for example, with `motion` present, do not add `gsap` unless there is a clear need for scroll timelines or SVG morphing).
2. **A new dependency goes through the confirmation gate (One-Way Door)**:
   - Unless the user's request already names the package (or explicitly authorises you to choose and install one), the default SPA stack in `spa-architecture.md` §1 lists it for a new SPA, or it is `react-grid-layout` for a workspace of cards the user arranges in a React app (`workspace-layout.md` §3), list the following before installing any new npm package: **the exact package name, why it is needed, its bundle size and maintenance cost, and whether you checked that it is not deprecated**. Install only after the user confirms.
3. **Right-size the tool**:
   - For plain CSS transitions, native `<dialog>`/`popover`, light single-page interactions or zero-dependency single-file prototypes, prefer an implementation with no external dependencies;
   - When the need involves complex ARIA focus/keyboard state machines, shared-layout spring animation, complex scroll timelines, virtualised large data tables or real-time Shader/3D rendering, choose a mature ecosystem library instead of a fragile hand-written replacement.

---

## 2. Selection Matrix by Scenario

| Category | Preferred libraries (current mainstream order) | When to use | Pitfalls and when not to use |
| :--- | :--- | :--- | :--- |
| **Component system & accessibility primitives** | `shadcn/ui` (source lives in your repo; on Tailwind v4 it defaults to `@base-ui/react` and also supports `radix-ui` / `@radix-ui/react-*`)<br>`react-aria-components` | You need full keyboard navigation and ARIA semantics for Dialog, Select, Combobox, Popover, Tabs, Switch, Tooltip and similar; you need full control over Shadow-First or brand styling | Do not add a `shadcn/ui` layer on top of an existing AntD / MUI / Chakra project |
| **Common companion widgets** | Icons: `lucide-react` / `@tabler/icons-react`<br>Toasts: `sonner`<br>Command palette: `cmdk`<br>Tables and virtual lists: `@tanstack/react-table`, `@tanstack/react-virtual` | A standard icon system, a toast queue with Undo, a `Cmd/Ctrl K` command bar, data tables with >100 rows or with sorting and filtering | For a light single page with only 3–5 icons, inline SVGs with the same stroke width instead of adding the whole library |
| **UI state & layout motion** | `motion` (formerly `framer-motion`, import from `motion/react`)<br>Mobile drawers: `vaul` | React multi-step wizards (Setup / Onboarding) with direction-aware transitions, shared-element `layoutId`, smooth height changes for conditional branches, interruptible spring gestures and `AnimatePresence` exits | Use native CSS for simple hover/opacity changes; always wrap the app in `<MotionConfig reducedMotion="user">` |
| **Complex timelines & scroll storytelling** | `gsap` (with `ScrollTrigger` / `Flip` / `SplitText` / `MorphSVG`)<br>Smooth scrolling: `lenis` | Marketing landing pages, scroll-driven storytelling, precisely sequenced multi-part timelines, SVG path morphing, fine-grained split-text entrances | **Licence note**: since the Webflow acquisition, GSAP and all its plugins are free for commercial and client projects (Standard "No Charge" License), but it is **not MIT open source**, and you may not use it to build a no-code visual animation builder that competes with Webflow.<br>Use `lenis` only on showcase and brand pages; **be careful with it in dense admin tools, long forms or tools with several nested scroll areas** |
| **Light 2D shaders / fluid effects** | `shaders` (`shaders/react`; in the default SPA stack), native WebGL2 Canvas, `ogl`, `twgl.js` | Real-time noise, gradient or fluid fragment shaders for a brand hero, interactive light-field backgrounds, light visual effects | If you only need a 2D shader, do not pull in the full `three` engine for one fragment shader; by default, **do not add** these to ordinary Setup forms and admin tools |
| **Full 3D scenes & WebGL/WebGPU** | `three` (React stack: `@react-three/fiber` + `@react-three/drei`) | 3D product showcases, spatial data visualisation, interactive hardware/model previews, creative experiment pages | Avoid 3D decoration in ordinary forms and admin consoles by default; lazy-load it (`React.lazy` / dynamic import) so it does not delay first-screen LCP |

---

## 3. Shadow-First Notes for `shadcn/ui` + `motion`

`shadcn/ui` puts component source directly in the repo (for example `src/components/ui/`), so it combines well with `ux-craft`:

1. **Replace default hard borders with Shadow-First (default for new builds)**: Change `border border-input` / `border bg-card` in generated components to semantic ring shadows + multi-layer natural shadows (for example `shadow-control` / `shadow-card`). A field takes the `--surface-field` fill and the `--shadow-well` edge, not a grey fill (`surfaces-and-materials.md` §2.2). Keep `forced-colors:border forced-colors:border-[ButtonText]` so a border remains under `@media (forced-colors: active)`.
2. **Separate accessibility primitives from shared-layout motion**: Radix / Base UI handle `role`, `aria-selected`, arrow keys and focus traps. `motion` renders the enter/exit of step content (`AnimatePresence`); a tab or segmented indicator stays in CSS (`translate3d` or `clip-path`, `interaction-motion-and-gestures.md`). This avoids hand-written state machines that break accessibility semantics.
3. **Global reduced-motion guard**: Wrap the React root in `<MotionConfig reducedMotion="user">`, so all springs and movement degrade safely when the user turns on reduced motion in the system.

---

## 4. Required Performance and Accessibility Guardrails for Shaders / WebGL / GSAP

Whenever a page uses WebGL, a fragment shader, Three.js or continuous GSAP animation, apply all 5 rules below:

1. **Cap DPR**: `const dpr = Math.min(window.devicePixelRatio || 1, 2);` (this stops a 3× retina screen from rendering 9× the pixels and dropping frames).
2. **Pause on two signals so nothing runs idle**:
   - `IntersectionObserver`: pause the render loop as soon as the canvas leaves the viewport, and resume when it enters again;
   - `document.addEventListener("visibilitychange", ...)`: stop frames as soon as the tab goes to the background, and continue when it is visible again;
   - On component unmount, release everything (`gl.getExtension("WEBGL_lose_context")` / `renderer.dispose()` / `gsap.context().revert()`).
3. **Reduced-motion fallback (`prefers-reduced-motion: reduce`)**:
   - Shader / 3D scenes: render one still frame or switch to a static low-cost background, and stop advancing time (freeze `uTime`);
   - GSAP: register `(prefers-reduced-motion: no-preference)` through `gsap.matchMedia()`. In reduced-motion mode, skip scroll parallax and complex entrance movement and show the end state directly.
4. **Failure and no-support fallback**: Listen for `webglcontextlost`. When creating a WebGL context fails, fall back quietly to a static CSS background or a placeholder image. Never show a blank screen or throw an uncaught exception.
5. **Protect body readability and first-screen LCP**: Give the Shader/WebGL canvas `aria-hidden="true"` and `pointer-events: none` (when it is a non-interactive background). Make sure the text above it meets the WCAG 2.2 AA `>= 4.5:1` contrast ratio. Lazy-load heavy 3D assets until after the critical first-screen content.
