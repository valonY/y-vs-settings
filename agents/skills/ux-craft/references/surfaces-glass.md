# Clear Optical Glass (Opt-in Archetype): Z0–Z3 Layer Separation

Read this only when Brief line 1 picks Clear Optical Glass (`surfaces-and-materials.md` §1, Archetype 2). The rest of `surfaces-and-materials.md` still applies: the field states of §2, the dark-mode, reduced-transparency and forced-colours fallbacks of §5, and the continuous corners of §6.

Adapted from `app-craft-clear` V5C + Apple HIG Liquid Glass + Fluent 2 Mica/Acrylic. **Use it only when the user explicitly wants a clear liquid-glass style** (it is not a general default):

## 1. Layer roles and limits

| Layer | Role and area share | Light baseline | Dark baseline | Avoid by default |
| :--- | :--- | :--- | :--- | :--- |
| **Z0 natural skylight base** | Very light, airy backdrop (or a Win 11 Mica window base that falls back to a solid colour when the window loses focus) | Pale sky blue (`0.22–0.32`) + warm ivory (`0.18–0.26`) + sea-glass cyan (`0.14–0.20`) over `#E6ECF2` / `#F3F5F8` + `1.8%` paper grain | `#0A0E14` + very faint cool blue / emerald glow (`0.10–0.18`) | 3+ saturated aurora blobs at `>= 0.50`; purple-pink `#7C3AED/#EC4899`; wavy ribbon wallpapers |
| **Z1 quiet reading card** | Holds **80%+** of the text, lists and forms | `rgba(255,255,255,0.82)` + soft True Shadow-First two-layer shadow | `rgba(24,30,39,0.78)` + top sheen + deep diffused shadow | **Liquid glass on reading cards**; wide, thick white `inset` plastic-pillow bevels |
| **Z1.5 hero lens** | Only **1–3** core visual anchors per screen | Faint cyan-blue / emerald inner glow at 55%+ lower intensity (`0.14–0.24`), contained inside the card | Deep cool blue / emerald inner glow (`0.18–0.26`) | More than `3` per screen |
| **Z2 standard acrylic** | Continuous desktop sidebars, context menus, light-dismiss transient popovers, half-height drawers | `blur(24–38px) saturate(145%)` + **2%–3% SVG `feTurbulence` micro-grain** | Translucent dark + the same micro-grain + a fixed dark Smoke scrim | Omitting the grain (cheap, smooth plastic-film look); large areas behind body text |
| **Z3 clear liquid glass** | **Only interactive controls floating on the top layer**: floating navigation, segmented thumbs, primary and secondary buttons | Near-transparent at rest `rgba(255,255,255,0.46)` + `mask-composite: exclude` `1px` 45° sharp bright rim; on hover/press a soft glow follows `--mx/--my` | `rgba(255,255,255,0.055)` + the same 45° sharp rim and a restrained glow | **Glass on glass** (at most `1` translucent layer per Z group); two thick white candy highlights at top and bottom |

## 2. Clear-cut glass button + micro-grain CSS recipe

```css
:root {
  --grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
  --lg-rim: linear-gradient(135deg, rgba(255,255,255,1) 0%, rgba(15,24,36,0.14) 44%, rgba(15,24,36,0.11) 60%, rgba(255,255,255,0.94) 100%);
  --lg-btn-bg: rgba(255, 255, 255, 0.46);
  --lg-btn-bg-hover: rgba(255, 255, 255, 0.68);
  --lg-btn-glow: rgba(120, 192, 255, 0.36);
  --lg-btn-ink: #141C26;
  --surface-solid: #FFFFFF;
}

.acrylic-surface {
  position: relative;
  backdrop-filter: blur(32px) saturate(150%);
  -webkit-backdrop-filter: blur(32px) saturate(150%);
}
.acrylic-surface::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background-image: var(--grain);
  opacity: 0.024;
  mix-blend-mode: overlay;
  pointer-events: none;
}

.glass-control {
  position: relative;
  overflow: hidden;
  background: var(--lg-btn-bg);
  color: var(--lg-btn-ink);
  backdrop-filter: blur(16px) saturate(140%);
  -webkit-backdrop-filter: blur(16px) saturate(140%);
  box-shadow:
    0 2px 6px rgba(15, 24, 36, 0.08),
    0 12px 28px -10px rgba(15, 24, 36, 0.14);
}
.glass-control::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 1px;
  background: var(--lg-rim);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
}
.glass-control::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: radial-gradient(
    90px circle at var(--mx, 50%) var(--my, 50%),
    var(--lg-btn-glow),
    transparent 70%
  );
  opacity: 0;
  transition: opacity 220ms cubic-bezier(0.23, 1, 0.32, 1);
  pointer-events: none;
}
@media (hover: hover) and (pointer: fine) {
  .glass-control:hover {
    background: var(--lg-btn-bg-hover);
  }
  .glass-control:hover::after {
    opacity: 1;
  }
}
```
