# Surface Archetypes, True Shadow-First Contours & Material Fallbacks

This reference covers how to pick a surface archetype first, then build depth with True Shadow-First (real diffused layers, no fake borders) and add accessibility fallbacks. Sources: Josh W. Comeau (*Designing Beautiful Shadows in CSS*), Tobias Ahlin (*Smoother & Sharper Shadows*), *Refactoring UI*, Paul Bakaus (`impeccable` `craft-floor.md`), `interface-design`, Apple HIG and Fluent 2.

The colours, shadow recipes and lightness steps below are defaults for a new build that has no existing design system or brand. The user's request, the project's brand or its existing design system overrides them. The accessibility fallbacks, focus visibility rules and the Tailwind v4 cascade rules stay mandatory.

---

## 1. Four Surface Archetypes (Pick One per Build; Avoid Mixing)

| Archetype | Use when | Core traits | Avoid by default |
| :--- | :--- | :--- | :--- |
| **Archetype 0 · Existing DS** | Any existing repo with a design system or UI library | Keep 100% of the existing tokens, shadows and component surfaces. Add only the general `ux-craft` hierarchy, motion, ARIA/`dataset` and accessibility rules | Do not introduce glass, change the palette, or replace the existing border/shadow strategy unless asked |
| **Archetype 1 · Clean Canvas / True Shadow-First (new-build default)** | **Most Web apps, Setup wizards, SaaS consoles, tools and docs** | **Clean, undecorated neutral canvas** (barely tinted neutral base, no coloured gradient blobs, no decorative wallpaper) + **small surface lightness steps** + **real multi-layer diffused shadows (`blur > 0`)** + **light fields with a shadow-drawn edge** (§2.2). No hard borders and no needless `backdrop-filter` cost | **A `0 0 0 1px` / `1.5px` zero-blur spread shadow is a border, not Shadow-First**; cards nested in cards; saturated blue frames everywhere without reason |
| **Archetype 2 · Clear Optical Glass (opt-in)** | **Only when the user explicitly asks** for liquid glass / iOS 26 / Win 11 materials, or when a personal desktop/mobile companion tool deliberately chooses a clear glass style | **Z0–Z3 four-layer material separation** + clear-cut colourless controls (transparent at rest, glow follows the pointer when active) + a complete reduced-transparency solid fallback | **Glass on glass**; several saturated aurora blobs at `opacity >= 0.50`; thick white plastic-pillow bevels |
| **Archetype 3 · Platform Native** | SwiftUI / React Native / Flutter native apps | Map to the OS native materials (iOS 26 `.glassEffect()` / Win 11 Mica & Acrylic / M3 Surface Tones) | See `${CLAUDE_SKILL_DIR}/references/native-and-cross-platform.md` |

---

## 2. True Shadow-First Defaults (No Fake Borders)

### 2.1 Why `0 0 0 1px` / `0 0 0 1.5px` is fake Shadow-First
Rewriting `border: 1px solid` as `box-shadow: 0 0 0 1px rgba(..., 0.13)` or `0 0 0 1.5px var(--accent)` changes nothing. Zero blur (`blur = 0`) plus positive spread (`spread > 0`) renders as a hard border, to the eye and in pixels. As `impeccable/craft-floor.md` puts it: **a shadow has offset and soft blur; a zero-offset hard ring is only a cheap outline.**

### 2.2 Four construction defaults for True Shadow-First (Josh Comeau + Tobias Ahlin + `interface-design`)
1. **Multi-layer light falloff (Umbra + Penumbra + Ambient)**: Give every shadow layer **`blur > 0`** (avoid zero-blur solid rings). Use **2–3 layers with increasing offset and blur**. The first layer sits close under the object as a clean contact shadow (Contact Umbra). The second and third layers are wide, low-opacity diffusion (Ambient Penumbra) with a slight negative `spread` to keep edges clean.
2. **Shadow tinting**: Avoid plain black `rgba(0,0,0,0.2)` by default; it looks muddy grey. Take the canvas hue and lower its lightness and saturation (for example `hsl(30 8% 12% / α)` on a warm stone canvas or `hsl(220 18% 12% / α)` on a cool slate canvas), so the shadow blends into the surface below.
3. **Use surface lightness steps and shadows instead of outlines**:
   - **Canvas → primary surface (raised)**: A restrained light warm or cool neutral canvas (for example `#F6F6F4`) holds a clean primary surface (`#FFFFFF`). Soft multi-layer shadows lift it, **with no 1px outer border**;
   - **Primary surface → tracks (recessed)**: A segmented track sits one step darker than its card (for example a `#F1F1EE` light warm grey well) with a faint inner shadow (`inset 0 1px 2px`). **No outer stroke at rest**;
   - **Fields (text input, textarea, select, combobox, date picker)**: A field the user can edit never looks disabled. At rest it has the field fill (`--surface-field`: in a light theme the lightest surface, never a grey tint) and an edge drawn by an inner shadow (`--shadow-well`: a top shade plus a soft rim all the way round, every layer with `blur > 0`). **No `border` and no outer stroke at rest**. A grey fill with no edge is the disabled look, so no editable field uses it. A chevron or icon inside a field takes the same inset as the field's text (`visual-hierarchy-and-layout.md` §4, item 8). The states of a field differ at a glance:

     | Field state | Fill | Shadow | Text |
     | :--- | :--- | :--- | :--- |
     | Empty | `--surface-field` | `--shadow-well` | Placeholder in `--ink-3`, visibly lighter than a value; it never repeats the label. A select with nothing chosen shows its prompt in the same colour |
     | Filled | `--surface-field` | `--shadow-well` | Value in `--ink-1` |
     | Hover | `--surface-field` | `--shadow-well-hover` (a stronger edge) | Unchanged |
     | Focus | `--surface-field` (dark: `--surface-well-focus`) | `--shadow-well-focus` (the field lifts) | Unchanged |
     | Invalid | `--surface-danger-well` | `--shadow-well-error` | Value in `--ink-1`; the message sits below the field |
     | Invalid, in focus | `--surface-field` (dark: `--surface-well-focus`) | `--shadow-well-error-focus` (the error shadow with a stronger glow) | Unchanged; the field being edited stands out among other invalid ones |
     | Read-only | None | None | Value in `--ink-1`, read as text at the field's height, with no inline padding; still focusable and selectable |
     | Disabled | `--surface-well`, flat | None | `--ink-disabled` (`states-accessibility-and-detox.md` §4); `cursor: not-allowed`; the reason nearby when it is not obvious |

   - **No nesting inside cards**: Inside a primary surface, separate regions with **spacing rhythm and very light surface tint differences**. Avoid another bordered white card inside the card.
4. **Single-owner focus and error states (no double rings)**:
   - **Single-owner focus and error states (no double rings)**:
     - **Input focus (`:focus-within`)**: Browsers match `:focus-visible` on `<input type="text">` even on mouse click. If the composite input wrapper uses `:has(> input:focus-visible) { outline: 2px solid ... }`, every mouse click on the input draws a hard solid box. Instead, set `outline: none` on the inner `<input>` in `@layer components`. The outer `[data-slot="input-group"]` uses `:focus-within` to swap the inner shadow for the soft three-layer lift shadow (`--shadow-well-focus`). Add `outline` only under `@media (prefers-contrast: more)` / `(forced-colors: active)`;
     - **Validation error (`[data-invalid]`)**: The input changes to a pale rose fill (`--surface-danger-well`) + a soft warm red diffused shadow + an inline icon and a recovery hint. **The error shadow replaces the focus shadow, and the field still changes when it gains focus: it takes the fill of focus again and a stronger glow in the danger colour (`--shadow-well-error-focus`; the fill change alone is about 1.1:1 and too weak beside other invalid fields), so the user can tell which invalid field they are editing. Never draw a red error frame and a blue focus frame at the same time**;
     - **Keyboard focus on buttons and tabs (`:focus-visible`)**: Keyboard navigation must show a clear outer focus ring (`>= 2px`, `>= 3:1` contrast, WCAG 2.2 SC 2.4.7 / 2.4.13). Mouse clicks show no black or blue box;
   - **Dark-mode lightness floor and sheen (avoid a flat black canvas)**:
     - Reference the dark lightness steps of Apple macOS (`#1C1C1E → #2C2C2E → #3A3A3C`), Clerk (`#131316 → #212126 → #2F3037`) and Material Design 3. **By default, do not drop the dark canvas to pure black `#000000`–`#0D0E12`**: it causes text halation, shadows disappear, and all cards merge into one black area;
     - By default, start the canvas at **graphite (`#15171E`–`#181B23`)** and step each raised surface up by a visible **+5%–8% lightness** (canvas `#171920` → primary sheet `#21242E` → raised thumb or selected card `#2C303D`; recessed field fill `#1A1D26`, lifting to `#262A36` on focus). Add a **top sheen (`linear-gradient(180deg, rgba(255,255,255,0.035), transparent)`) + a top `inset 0 1px 0 rgba(255,255,255,0.10)` specular line + a deep diffused ambient shadow**;
   - **Top-light finish (avoid flat matte blocks)**: By default, give primary buttons and raised controls more than a flat fill: **a faint top-to-bottom 4%–6% gradient** (soft overhead light on a slightly curved key), **a top `inset 0 1px 0.5px rgba(255,255,255,0.22)` catchlight**, and **slight darkening at the bottom**, all inside the control. A filled primary button takes **no outer drop shadow or same-hue glow, at rest or on hover**: under it the glow makes the button look as if it floats above the surface. Raised neutral controls keep their soft neutral shadow;
   - **Forced high-contrast fallback (the one place this default adds `border` back)**: Under `@media (forced-colors: active)` and `@media (prefers-contrast: more)` the system strips or weakens `box-shadow`. You must add `1px solid CanvasText` / `ButtonText` back inside these media queries.

---

## 3. Archetype 1 · Clean Canvas / True Shadow-First Baseline Tokens (Default)

The default baseline below uses "cool porcelain white + jade green accent (light) / graphite grey + mint accent (dark)" on a background-free canvas. It draws on Clerk, Mintlify, Apple top lighting and dark-mode lightness steps. When the brand has its own primary hue, map it to both themes by replacing `--brand-*` and `--shadow-hsl`:

```css
:root {
  /* Clear cool-porcelain neutral canvas (no gradient background, no dull earthy grey) */
  --bg-canvas: #F5F6F8;
  --surface-1: #FFFFFF;
  --surface-2: #EBEEF2;
  --surface-well: #EFF2F6;
  --surface-well-hover: #E8ECF2;
  /* Fields: the lightest fill; --shadow-well draws the edge */
  --surface-field: #FFFFFF;
  --surface-danger-well: #FEF2F2;
  --surface-popover: #1D212B;

  /* Cool slate shadow base in the same hue as the canvas */
  --shadow-hsl: 222 24% 16%;

  /* True Shadow-First multi-layer diffused shadows + top catchlight (no 0 0 0 1px fake borders) */
  --shadow-sheet:
    inset 0 1px 0 rgba(255, 255, 255, 0.92),
    0 1px 2px hsl(var(--shadow-hsl) / 0.045),
    0 8px 24px -6px hsl(var(--shadow-hsl) / 0.075),
    0 28px 60px -22px hsl(var(--shadow-hsl) / 0.11);
  --shadow-raised:
    inset 0 1px 0 rgba(255, 255, 255, 0.90),
    0 1px 2px hsl(var(--shadow-hsl) / 0.055),
    0 4px 14px -3px hsl(var(--shadow-hsl) / 0.085);
  --shadow-raised-hover:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 2px 6px hsl(var(--shadow-hsl) / 0.07),
    0 12px 26px -8px hsl(var(--shadow-hsl) / 0.14);
  /* Primary button: catchlight and bottom edge inside the fill only; no drop shadow, so it sits on the surface */
  --shadow-primary:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.28),
    inset 0 -1px 1px rgba(4, 47, 36, 0.24);
  --shadow-primary-hover:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.34),
    inset 0 -1px 1px rgba(4, 47, 36, 0.26);

  /* Field edge drawn by an inner shadow (top shade + soft rim), and focus-lift diffused shadows */
  --shadow-well:
    inset 0 1px 2px hsl(var(--shadow-hsl) / 0.16),
    inset 0 0 1.5px hsl(var(--shadow-hsl) / 0.50);
  --shadow-well-hover:
    inset 0 1px 2px hsl(var(--shadow-hsl) / 0.20),
    inset 0 0 1.5px hsl(var(--shadow-hsl) / 0.75);
  --shadow-well-focus:
    0 1px 2px hsl(var(--shadow-hsl) / 0.07),
    0 6px 20px -4px rgba(11, 122, 86, 0.16),
    0 14px 32px -10px hsl(var(--shadow-hsl) / 0.14);
  --shadow-well-error:
    inset 0 1px 2px rgba(185, 28, 28, 0.10),
    0 6px 22px -4px rgba(185, 28, 28, 0.24);
  /* An invalid field in focus: the error edge with a stronger glow. No spread: a spread layer reads as a red border */
  --shadow-well-error-focus:
    inset 0 1px 2px rgba(185, 28, 28, 0.10),
    0 2px 12px 0 rgba(185, 28, 28, 0.42),
    0 14px 32px -8px rgba(185, 28, 28, 0.36);

  /* Segmented track and top-lit raised thumb */
  --shadow-track: inset 0 1.5px 3px hsl(var(--shadow-hsl) / 0.08);
  --shadow-thumb:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 1px 2px hsl(var(--shadow-hsl) / 0.08),
    0 5px 14px -3px hsl(var(--shadow-hsl) / 0.13);
  --shadow-selected:
    inset 0 1px 0 rgba(255, 255, 255, 0.95),
    0 2px 6px rgba(11, 122, 86, 0.09),
    0 14px 30px -10px hsl(var(--shadow-hsl) / 0.16);
  --shadow-popover:
    inset 0 1px 0 rgba(255, 255, 255, 0.10),
    0 6px 16px hsl(var(--shadow-hsl) / 0.18),
    0 20px 44px -12px hsl(var(--shadow-hsl) / 0.30);

  --ink-1: #11151C;
  --ink-2: #4A5362;
  --ink-3: #5D6676;
  --ink-disabled: color-mix(in srgb, var(--ink-1) 40%, transparent); /* disabled text and icons only */
  --brand: #0B7A56;
  --brand-top: #10946A;
  --brand-hover-top: #13A376;
  --brand-hover: #0C8860;
  --brand-soft: rgba(11, 122, 86, 0.10);
  --brand-ink: #FFFFFF;
  --focus-ring: #0B7A56;
  --success: #0B7A56;
  --danger: #B91C1C;
  --popover-ink: #F3F5F8;
}

[data-theme="dark"] {
  color-scheme: dark;
  /* Graphite lightness steps (not pure black #0B0C0E; each step clearly distinct) */
  --bg-canvas: #171A21;
  --surface-1: #21252F;
  --surface-2: #2A2F3C;
  --surface-well: #1B1E27;
  --surface-well-hover: #1E222C;
  --surface-well-focus: #272C38;
  --surface-field: #1B1E27;
  --surface-danger-well: #321D22;
  --surface-popover: #2E3444;

  /* Top sheen + clear depth shadows (not flat black) */
  --shadow-sheet:
    inset 0 1px 0 rgba(255, 255, 255, 0.09),
    0 4px 12px rgba(7, 9, 14, 0.32),
    0 24px 54px -16px rgba(6, 8, 12, 0.56);
  --shadow-raised:
    inset 0 1px 0 rgba(255, 255, 255, 0.10),
    0 2px 8px rgba(7, 9, 14, 0.34);
  --shadow-raised-hover:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 10px 26px -6px rgba(6, 8, 12, 0.52);
  /* Primary button: inside light only, as in light mode; no drop shadow or accent glow */
  --shadow-primary:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.32),
    inset 0 -1px 1px rgba(4, 42, 32, 0.30);
  --shadow-primary-hover:
    inset 0 1px 0.5px rgba(255, 255, 255, 0.42),
    inset 0 -1px 1px rgba(4, 42, 32, 0.30);
  --shadow-well:
    inset 0 1.5px 3.5px rgba(6, 8, 12, 0.50),
    inset 0 0 1.5px rgba(6, 8, 12, 0.70),
    0 1px 0.5px rgba(255, 255, 255, 0.09);
  --shadow-well-hover:
    inset 0 1.5px 3.5px rgba(6, 8, 12, 0.50),
    inset 0 0 1.5px rgba(6, 8, 12, 0.70),
    0 1px 0.5px rgba(255, 255, 255, 0.20);
  --shadow-well-focus:
    inset 0 1px 0 rgba(255, 255, 255, 0.11),
    0 8px 26px -6px rgba(34, 211, 155, 0.22),
    0 12px 30px -10px rgba(6, 8, 12, 0.52);
  --shadow-well-error:
    inset 0 1px 2px rgba(248, 113, 113, 0.22),
    0 8px 24px -6px rgba(239, 68, 68, 0.32);
  --shadow-well-error-focus:
    inset 0 1px 2px rgba(248, 113, 113, 0.22),
    0 2px 14px 0 rgba(248, 113, 113, 0.50),
    0 14px 34px -8px rgba(239, 68, 68, 0.46);
  --shadow-track:
    inset 0 1.5px 3.5px rgba(6, 8, 12, 0.45);
  --shadow-thumb:
    inset 0 1px 0 rgba(255, 255, 255, 0.13),
    0 2px 8px rgba(6, 8, 12, 0.38),
    0 6px 16px -4px rgba(6, 8, 12, 0.42);
  --shadow-selected:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 4px 14px rgba(34, 211, 155, 0.12),
    0 14px 32px -10px rgba(6, 8, 12, 0.56);
  --shadow-popover:
    inset 0 1px 0 rgba(255, 255, 255, 0.13),
    0 16px 40px -10px rgba(6, 8, 12, 0.65);

  --ink-1: #F2F4F8;
  --ink-2: #B4BCCB;
  --ink-3: #959FB2;
  --ink-disabled: color-mix(in srgb, var(--ink-1) 40%, transparent);
  --brand: #1FC48F;
  --brand-top: #32D9A3;
  --brand-hover-top: #46E3B0;
  --brand-hover: #27CF99;
  --brand-soft: rgba(34, 211, 155, 0.15);
  --brand-ink: #071A14;
  --focus-ring: #38E0AA;
  --success: #34D399;
  --danger: #FB7185;
  --popover-ink: #F2F4F8;
}
```

### 3.1 Tailwind CSS v4 cascade layers and `@utility` rules
1. **Wrap global resets and the default `:focus-visible` in `@layer base { ... }`**: Tailwind v4 puts utilities (`outline-none`, `focus-visible:*`) in `@layer utilities`. Any **unlayered** style always beats `@layer utilities`, so `<input className="outline-none">` stops working and you get red-blue double rings or a visible seam line in the middle.
2. **Custom shadow classes used with `data-[state=active]:*` / `hover:*` variants must be registered with `@utility`** (or styled through semantic attribute selectors such as `[data-slot="tab-trigger"][data-state="active"]`). Never put a plain CSS class after a Tailwind variant prefix: Tailwind v4 drops it silently with no error.
3. **Import a library's stylesheet into a layer**: `@import "react-grid-layout/css/styles.css" layer(base);`. Imported unlayered, it beats every rule the app writes in `@layer components` and every utility, so the app's restyle of the library's classes does nothing, and nothing reports it.

---

## 4. Archetype 2 · Clear Optical Glass (Opt-in Only)

The layer roles and the CSS recipes are in `surfaces-glass.md`. Read it only when Brief line 1 picks this archetype; its fallbacks are Section 5 below.

---

## 5. Dark Mode, Reduced Transparency and Forced High-Contrast Fallbacks (Implement Together)

1. **No white frames leaking into dark mode**: Under `[data-theme="dark"]`, every dialog, drawer, popover, input and menu references the semantic tokens (`--surface-1`/`--surface-well`/`--surface-popover`). Set `color-scheme: dark` so native scrollbars and form controls follow the theme.
2. **Dual reduced-transparency fallback** (required whenever you use `backdrop-filter`): Respond to both the manual toggle (`[data-reduce-transparency]`) and the system media query (`@media (prefers-reduced-transparency: reduce)`). Remove every `backdrop-filter` and restore a readable solid background.
3. **System high-contrast mode (`forced-colors: active`)**: Windows high contrast clears `box-shadow`. You must add explicit borders back here:

```css
@media (prefers-reduced-transparency: reduce) {
  .acrylic-surface,
  .glass-control {
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    background: var(--surface-1) !important;
  }
}

[data-reduce-transparency] .acrylic-surface,
[data-reduce-transparency] .glass-control {
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  background: var(--surface-1) !important;
}

@media (forced-colors: active) {
  [data-slot="card"],
  [data-slot="input-group"],
  [data-slot="segmented-control"],
  [data-slot="segmented-thumb"],
  [data-slot="tabs-list"],
  [data-slot="tab-trigger"],
  [data-slot="button"] {
    border: 1px solid ButtonText !important;
  }
  :focus-visible {
    outline: 2px solid Highlight !important;
    outline-offset: 2px;
  }
}
```

---

## 6. Continuous Corners: `corner-shape: squircle` (Required)

Every rounded rectangle uses continuous curvature: the curve eases into the straight edge instead of meeting it with a sudden change in curvature, as Apple's continuous corners and Figma's corner smoothing do. Unlike the colours and shadows above, this is not a default: it applies to every build, including one on an existing design system. There it keeps the system's radius tokens and changes only the curve of each corner.

- **How it works**: `corner-shape` changes the curve of an existing `border-radius`; with no radius, or a radius of 0, it does nothing. `squircle` equals `superellipse(2)`; `round`, the browser default, is `superellipse(1)`. Set it once for the whole page in the base layer instead of per component, and stamp `data-shape="circle"` on true circles (avatars, radio dots, status dots, spinners, round icon buttons), which stay circles. A pill keeps the squircle and gets continuous ends.

```css
@layer base {
  *, ::before, ::after { corner-shape: squircle; }
  [data-shape="circle"] { corner-shape: round; }
}
```

- **What follows the shape**: background, border, outline (so focus rings), box-shadow, overflow clipping and `backdrop-filter` all follow the corner shape, so shadows, focus rings and clipped media need no extra work. The hit area stays the rectangle.
- **Radius**: at the same `border-radius`, a squircle corner reads tighter than a round one, because its curve stays inside the same corner box. Judge it in the screenshot. When a surface looks sharper than intended, raise its radius one step, inside `@supports (corner-shape: squircle)`, so browsers without support keep the round radius the design was made with:

```css
:root { --radius-card: 16px; }
@supports (corner-shape: squircle) {
  :root { --radius-card: 20px; }
}
```

- **Concentric corners**: compute radii as usual (`R_inner = max(0, R_outer - padding)`, `visual-hierarchy-and-layout.md` §3). With both corners squircle, the inner curve stays parallel to the outer one.
- **Support and fallback**: Chromium browsers support `corner-shape` from Chrome 139; check current Firefox and Safari support (caniuse `corner-shape`) instead of assuming it. A browser without support draws the plain `border-radius`, and that is the fallback: no banner and no script.
- **Never fake it** on UI surfaces with `clip-path`, `mask`, SVG paths or paint worklets: borders do not follow a clip path, shadows get cut off, and focus outlines are clipped away.
- **Motion**: `corner-shape` interpolates through its `superellipse()` values, so a state change may transition it (for example, a square selection softening into a squircle), within the motion limits in SKILL.md.
- **Tailwind v4**: core Tailwind has no `corner-shape` utility. Use the base-layer rule above, or register one with `@utility corner-squircle { corner-shape: squircle; }`. A corner-shape plugin is a new dependency and goes through the confirmation gate.
- **Native**: `native-and-cross-platform.md` §1 maps this rule to SwiftUI, React Native and Flutter.
- **Check**: in a browser that supports `corner-shape`, `ux-runtime-eval.ts` reports `RT-SHP-01` for a visible rounded element whose rounded corners are not squircle; true circles are skipped.
