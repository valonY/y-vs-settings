# Visual Art Direction, Hierarchy, Spacing & Optical Alignment

This reference covers visual craft beyond basic compliance. It draws on `dammyjay93/interface-design`, `pbakaus/impeccable` (`craft-floor.md` / `operate.md` / `distill.md`), Anthropic `frontend-design`, *Refactoring UI*, *Practical UI*, W3C DTCG v2025.10, and the `app-craft-clear` visual micro-typography rules.

The visual choices below are defaults for a new build that has no existing design system or brand. The user's request, the project's brand or its existing design system overrides them. Accessibility and security rules stated as must or never stay binding.

---

## 1. Set Aesthetic Intent and Surface Mode First (Intent First: No AI Template Look)

A compliance checklist only keeps the UI from breaking. Deliberate restraint and aesthetic decisions decide its quality. Before you build a new UI, settle 4 things:

1. **Pick the mode by surface, not by product (`impeccable` Modes)**:
   - **Operate (setup wizards, consoles, settings pages, workbenches)**: aim for clarity, restraint and low friction. Familiarity is a virtue; the tool steps back so the task leads. Defaults: a restrained palette, one precise sans-serif family, no showy marketing motion.
   - **Read (docs, articles, knowledge bases)**: line length 60–75ch, comfortable line height, a quiet table of contents and generous layout spacing.
   - **Persuade / Experience (marketing sites, portfolios)**: bolder type, visual anchors and a single choreographed entrance are acceptable.
2. **Explore the domain and reject 3 AI defaults explicitly (`interface-design`)**:
   - **Who uses it, for what task, with what feel.** Use concrete physical words, not empty ones such as "modern and clean": for example "precision instrument panel", "quiet paper notebook", "dense terminal".
   - **List and reject the 3 most common generic defaults for this page type.** Common candidates:
     - Reject 1: saturated `#0D6BCE`/`#2563EB` blue across the whole screen (buttons, selected cards, eyebrows and focus rings all blue). Default instead to a **monochrome ink scale (obsidian or graphite primary button, slightly warm or cool neutral surfaces)**, and use restrained semantic colour only on a few real states.
     - Reject 2: **nested cards** (a white card holding bordered white or grey sub-cards). Avoid by default; **flatten the structure** and group with whitespace, small surface tint differences and precise layout.
     - Reject 3: **coloured eyebrows/kickers above headings** (for example blue `Step 1 / 4` text above the `h1`). Avoid by default; let the main heading and the top progress indicator each do one job.
3. **Four finished-draft self-checks (`interface-design` Craft Checks)**:
   - **Swap Test**: swap the font for a default and the layout for plain cards. If the character does not change, you used a template by default.
   - **Squint Test**: blur the screen by squinting. Within 1 second you should see the one main focus (L1), the secondary structure and the one primary action button, and **no harsh border lines competing for attention**.
   - **Distill Test**: as Chanel said, take off one accessory before you leave. Remove every label, badge, empty placeholder and nested frame that does not serve the task.
   - **Voice Test**: hide the product name and every technical implementation term. Does the copy still read like real, mature software?

---

## 2. Four Type Tiers: Weight + Ink Value Before Larger Size

In Operate product UI, **Apple and Linear separate tiers with weight and ink value, not with oversized type**. At one `14px` size, `600 / --ink-1` (main value), `500 / --ink-2` (label) and `400 / --ink-3` (description) already give three clean tiers.

| Tier | Role | Suggested size (Operate compact scale 1.15–1.25) | Weight / line height / tracking | Defaults |
| :--- | :--- | :--- | :--- | :--- |
| **L1 Sole lead** | The page's one core heading or big metric | Heading `22–28px`; big numeral `36–52px` | Heading `600`, line height `1.2`, tracking `-0.025em`; big numerals drop to a light `300–400` weight + `-0.04em` | Prefer one L1 per screen; keep large CJK headings in one weight, avoid mixing semi-bold and light; add `text-wrap: balance` |
| **L2 Section heading** | Form groups, panel headers | `14–16px` | `600`, line height `1.3`, tracking `-0.01em` | More space above the heading than below it (clear ownership) |
| **L3 Body and controls** | Form inputs, option titles, list items | `13.5–15px` (mobile inputs `>= 16px`) | `400–500`, line height `1.45–1.55` | Avoid weights below `400` at small sizes; **keep the same weight for active and inactive tab/segment labels** (shift colour only, so text width does not jump on click) |
| **L4 Supporting meta** | Hints, units, helper text | `12–12.5px` | `400`, low-contrast neutral grey (must still meet `>= 4.5:1`) | Should not compete with L1/L2; body line length `45–75ch`, add `text-wrap: pretty` to avoid orphans |

---

## 3. 4/8px Spacing Rhythm, Uneven Breathing & No Dead Gaps

```css
:root {
  --sp-1: 4px;
  --sp-2: 8px;
  --sp-3: 12px;
  --sp-4: 16px;
  --sp-5: 20px;
  --sp-6: 24px;
  --sp-8: 32px;
  --sp-10: 40px;
  --sp-12: 48px;
}
```

- **Breathe unevenly**: tighten related items (label to input `6–8px`) and open up independent blocks (between form fields `20–24px`, between sections `32–40px`). Keep a proximity ratio of at least **2:1–3:1**. Avoid setting every gap on the page to the same `16px`.
- **Avoid blank anti-CLS holes by default**: do not pad every form field with an empty `min-h-6` / `min-h-8` row when there is no error; it makes the form loose and torn. Instead, show a short 1-line field hint in the same single-line slot (or expand smoothly with no jump), and **replace it in place with the error or status message** when validation fires. This keeps layout shift at zero (CLS=0) and the rhythm compact and even.
- **Avoid nested cards by default**: once a region sits on a main surface, group its sub-blocks with **spacing, a faint tinted area (such as `--surface-well`) or restrained spatial grouping**. Do not wrap a sub-region in another full shadowed card or bordered frame.
- **Concentric radii**: **`R_inner = max(0, R_outer - Padding)`** (for example a `12px` track with `4px` padding gives an `8px` thumb; a `20px` outer card with `8px` padding gives a `12px` inner block). In browsers that support superellipses, enhance progressively with `@supports (corner-shape: squircle)`.

---

## 4. Single-Axis Left Alignment and 6 Optical Alignment Fixes

1. **Single-axis left alignment, dividers skip leading icons**: give leading icons/checkboxes a fixed slot width + `gap`, so the left edge of every text line sits on one vertical line. Put status dots at the end of the title. If you need a very faint divider, start it at the text axis and skip the leading icon.
2. **Negative left offset for big numerals (`-2px`)**: numerals at `36px+` carry their own left side-bearing. Add `margin-left: -2px` so they align by eye with the text above.
3. **Shift the play triangle right (`+1px`)**: `transform: translateX(1px)` compensates for the triangle's visual left lean.
4. **Button micro-balance**: when CJK text looks like it sinks inside a button, make `padding-bottom` `1px` larger than `padding-top`. With a leading icon, make the left padding `2–4px` narrower than the right.
5. **Numeral and unit baseline alignment**: `display: inline-flex; align-items: baseline; gap: 6px;`.
6. **Lock dynamic numerals to tabular width**: apply `font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;` to counts, quotas, timers and prices across the app.
7. **Theme native browser surfaces (`impeccable`)**: customise `::selection`, `caret-color`, `text-underline-offset` and `color-scheme` together, so the browser's default blue selection does not show on a refined UI.

---

## 5. Colour Restraint and Four Levers Beyond Tidy

Do not overcorrect into a lifeless grey-and-black table. Clerk, Mintlify, Stripe, Apple and Linear stay engaging on clean, backgroundless canvases through these 4 precise design moves:

1. **Overhead light on materials (Micro-Light Craft)**: by default, primary buttons, raised cards and thumbs are not flat single colours. Give them a **soft top-down 4%–6% gradient** + a **top `inset 0 1px 0` specular catchlight** + a **same-hue diffused shadow**.
2. **Theme-Shifted Signature Accent**: default to 60% clear neutral base + 30% surfaces stepped by lightness + <= 10% **one accent colour** (for example Mintlify's deep pine green `#0B7A56` in light ↔ bright mint `#1FC48F` in dark, or Clerk's deep indigo in light ↔ lavender in dark). Spend it on the primary CTA, live status dots, progress beams and code syntax highlighting.
3. **Living Artifact > dead grey `<pre>`**: by default, avoid a single grey block of plain text in the right-hand preview or summary pane. Render the input live as a working artifact: a dynamic initials badge (generated as the user types), a pulsing status light, precise numeric metrics, and a **real two-theme syntax-highlighted code card** (colour with safe JSX/DOM spans; never `innerHTML`). Each keystroke then gives live, pleasant feedback (`impeccable/delight.md`).
4. **Dark mode lightness floor (no crushed black)**: by default, keep the dark canvas at or above a clear graphite like `#15171E`. Step cards and raised controls up layer by layer (`+5%–8%` lightness) with a top catchlight, to avoid halation and cards sinking into black.

- **Avoid grey text on coloured surfaces by default**: on a coloured surface, use a darker or lighter step of the same hue or translucent white, not a muddy neutral grey.
- **Compliance floor (WCAG 2.2 AA)**: body and placeholder text `>= 4.5:1` (SC 1.4.3); large text and control boundaries/focus rings `>= 3:1` (SC 1.4.11); cross-check dark themes and thin weights with APCA Lc; never convey state by colour alone.

---

## 6. Anti-AI-Slop and Real Product Copy

- **Never write internal spec or review jargon into product UI**: headings, subtitles, footer hints and buttons must not contain developer jargon such as `Shadow-First`, `无彩色渐变背景`, `提交前不预禁用`, `零 CLS`, `防抖校验`, `WCAG`, `IOR 1.52`, `Snell`, `Mica` or `3D 液态玻璃`. Every sentence must read like a real shipped product talking to its end users.
- **Avoid template chrome by default**: meaningless `A · B · C` interpunct strings, a `→` after every link or button, coloured eyebrows above headings, decorative all-caps labels, and emoji as UI icons (use one consistent-stroke line SVG set or Lucide icons). Never ship fabricated metrics (`99.9%` / `100,000+` / `Lorem ipsum`) as real content.
- **Clear, consistent, active-voice verbs**: the primary button names the action ("Create workspace", "Save settings", not a vague "Submit"). An error message names the problem and the fix ("Name is required. Enter a workspace name."); it does not apologise or show raw error codes.
- **No strikethrough on completed items by default**: show completed todos or steps with a softer ink step + a done icon or timestamp. Keep `line-through` for semantic uses such as original prices and diff deletions.
- **Font policy**: existing projects keep their existing fonts. Production self-hosts WOFF2 (`font-display: swap`). Offline single-file prototypes prefer open-source Source Han Sans / Noto Sans SC with a clean system UI fallback (`"Noto Sans SC", "Source Han Sans SC", system-ui, -apple-system, sans-serif`) + `-webkit-font-smoothing: antialiased`.
