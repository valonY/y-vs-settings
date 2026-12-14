# Visual Art Direction, Hierarchy, Spacing & Optical Alignment

This reference covers visual craft beyond basic compliance. It draws on `dammyjay93/interface-design`, `pbakaus/impeccable` (`craft-floor.md` / `operate.md` / `distill.md`), Anthropic `frontend-design`, *Refactoring UI*, *Practical UI*, W3C DTCG v2025.10, and the `app-craft-clear` visual micro-typography rules.

The visual choices below are defaults for a new build that has no existing design system or brand. The user's request, the project's brand or its existing design system overrides them. Accessibility and security rules stated as must or never stay binding.

---

## 1. Set Aesthetic Intent and Surface Mode First (Intent First: No AI Template Look)

A compliance checklist only keeps the UI from breaking. Deliberate restraint and aesthetic decisions decide its quality. Before you build a new UI, settle 3 things:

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
| **L3 Body and controls** | Form inputs, option titles, list items | `13.5–15px` (mobile inputs `>= 16px`) | `400–500`, line height `1.45–1.55` | Running text `45–75ch` per line (Read mode `60–75ch`, §1); avoid weights below `400` at small sizes; **keep the same weight for active and inactive tab/segment labels** (shift colour only, so text width does not jump on click) |
| **L4 Supporting meta** | Hints, units, helper text | `12–12.5px` | `400`, low-contrast neutral grey (must still meet `>= 4.5:1`) | Should not compete with L1/L2; add `text-wrap: pretty` to avoid orphans |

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

- **Breathe unevenly**: tighten related items (label to input `6–8px`) and open up independent blocks (between form fields `20–24px`, between sections `32–40px`). Keep a proximity ratio of at least **2:1–3:1**. In a label–value list each value sits next to its label: in a wide panel, cap the list's width or set the pairs in several columns. A value at the panel's far edge, with empty space between it and its label, gets read against the wrong row. Avoid setting every gap on the page to the same `16px`.
- **Avoid blank anti-CLS holes by default**: do not pad every form field with an empty `min-h-6` / `min-h-8` row when there is no error; it makes the form loose and torn. Instead, show a short 1-line field hint in the same single-line slot (or expand smoothly with no jump), and **replace it in place with the error or status message** when validation fires. This keeps layout shift at zero (CLS=0) and the rhythm compact and even.
- **Avoid nested cards by default**: once a region sits on a main surface, group its sub-blocks with **spacing, a faint tinted area (such as `--surface-well`) or restrained spatial grouping**. Do not wrap a sub-region in another full shadowed card or bordered frame.
- **Concentric radii**: **`R_inner = max(0, R_outer - Padding)`** (for example a `12px` track with `4px` padding gives an `8px` thumb; a `20px` outer card with `8px` padding gives a `12px` inner block). Every rounded corner is also a continuous squircle (`surfaces-and-materials.md` §6).

---

## 4. Single-Axis Left Alignment, Optical Fixes and Native Surfaces

1. **Single-axis left alignment, dividers skip leading icons**: give leading icons/checkboxes a fixed slot width + `gap`, so the left edge of every text line sits on one vertical line. Put status dots at the end of the title. If you need a very faint divider, start it at the text axis and skip the leading icon.
2. **Negative left offset for big numerals (`-2px`)**: numerals at `36px+` carry their own left side-bearing. Add `margin-left: -2px` so they align by eye with the text above.
3. **Shift the play triangle right (`+1px`)**: `transform: translateX(1px)` compensates for the triangle's visual left lean.
4. **Button micro-balance**: when CJK text looks like it sinks inside a button, make `padding-bottom` `1px` larger than `padding-top`. With a leading icon, make the left padding `2–4px` narrower than the right.
5. **Numeral and unit baseline alignment**: `display: inline-flex; align-items: baseline; gap: 6px;`.
6. **Lock dynamic numerals to tabular width**: apply `font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;` to counts, quotas, timers and prices across the app.
7. **Theme native browser surfaces (`impeccable`)**: customise `::selection`, `caret-color`, `text-underline-offset` and `color-scheme` together, so the browser's default blue selection does not show on a refined UI.
8. **A control's trailing glyph gets the text's inset**: inside a control, a trailing glyph (a select's chevron, a clear button, a calendar icon, a unit) sits as far from the trailing edge as the text sits from the leading edge, within `2px`, with at least `8px` between it and the text. A native `<select>` leaves its arrow to the browser: Chromium draws it about `3px` from the edge whatever the padding. Set `appearance: none`, draw the chevron yourself (an icon in the wrapper with `pointer-events: none`, or a background image) in the ink colour of the theme, at the control's inline padding, and add its width and gap to `padding-inline-end`, so a long value truncates before the chevron.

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

---

## 7. Command Hierarchy: Group Actions, Spend Little Height on Chrome

A row of equal buttons makes people read every label to find the one they need, and on an Operate page it pushes the content down. Organise commands before styling them. This applies to a rebuild too: the Reference Inventory keeps every action reachable, but where an action sits and how actions are grouped is design work (mark each move "changed" with its reason).

- **Group by the object an action works on, and put the group beside that object.** Actions on one panel or record go in its header or row. Actions that manage a collection (import, create, edit the saved views shown as chips) sit with that collection, usually as one menu button such as "Views ▾". Panel toggles and saved-view chips go into that menu too once they would need a row of their own; the open panels already show which views are on. Account, theme, notifications and help live at the top-right edge, as icon buttons with accessible names or inside the user menu.
- **One primary per region.** Each region (app bar, toolbar, panel header, dialog footer) has at most one filled button. Variants of the same intent become one split button or menu ("New order ▾" holding "Import from file"), not separate primaries. A split button reads as one shape: the wrapper carries the shadow; the two segments have the same height, round only their outer corners, carry no shadow of their own and are divided by a hairline. Mark the segments explicitly (for example `data-segment="start"` and `"end"`), not with `:first-child`/`:last-child`: a menu element rendered beside its trigger makes those miss.
- **Frequency decides visibility.** Keep visible the actions used many times per session. Move the rest into a menu whose trigger has a text label; a bare "⋯" may hold only rare or destructive actions, never a step of a main job. Settings that change rarely (theme, layout presets) belong in a menu, not the main bar.
- **Spend little height on chrome.** On desktop, the app bar and toolbar share one row, and the first content starts as high as the brand and search allow; what does not fit moves into menus, by frequency, before a second row appears. Below 1024px, at most two rows. More rows need the user's OK: in a rebuild, ask when the reference's chrome takes more than one row (the rebuild rule below). When chrome stays on screen while the page scrolls, its height is paid on every scroll position, so keep a sticky bar to one row. Below the desktop width, collapse groups into menus before wrapping onto a second row.
- **Words are chrome too.** On an Operate page the height above the first data row counts, inside a card as well as above it. A card has one title, with its count; drop a page title that only repeats the current nav item, a tagline, and a description that repeats a title. A rebuild keeps the reference's titles and adds none. To win space, first remove and merge (repeated titles and descriptions, duplicate status lines and toolbars), then move rare actions into menus, then share width and area by how much the jobs need each field or panel, then tighten padding. Type size and row height change last, and never below the tiers of §2 or the target sizes.
- **A rebuild starts from three lists**, written before the Brief and saved with it in `ux-brief.md`. The **Reference Inventory** lists what the reference shows: panel arrangement, each panel's fields in order, labels, icons, data formats, brand colours. The **action map** has one row per action: `action | where the reference shows it | new place (its region's primary, visible beside its object, or a named menu) | kept, or changed: reason`, placed by the rules above. When the reference's desktop chrome takes more than one row, show the user the grouped layout and ask before coding; with no one to ask, apply it and report. The **view map** is the next rule.
- **How a view presents its records is design work too.** In a rebuild the reference fixes what exists (views, records, fields, actions, labels, formats), not the container or the order it shows them in. For each view or panel, name the job from Brief line 2 that it serves and choose the presentation that serves it: the container (table, list, cards, form), the fields shown by default, their order and their emphasis. Record it in the Reference Inventory as the **view map**, one row per view: `view | how the reference presents it | new presentation | kept, or changed: reason`. `kept` carries a reason as `changed` does: the job the reference's presentation already serves well. The reason of a `changed` row names the reading or operating burden the reference puts on that job and what the user can observe once it is gone (one scroll fewer, a decision field in view without opening the detail, no value to carry from another panel). A change that can name neither is restyling, and its row says that no gain was shown. A view map whose rows all say `kept` with no reason is a copy, not a design. Every reference field stays reachable; a field that leaves the default view moves to the detail view or the column chooser. Whatever container a view of records gets, it passes the comparison with the reference in `data-dense-operate.md` §5: whole records and decision fields in view. Routes, a workspace's panels and a canvas are part of what exists, not presentation.
- **Many records of one shape are a table or a dense list, not a wall of cards.** When the records share the same fields and the job is to find, compare or scan them, use a table (`data-dense-operate.md`) or a list with one record per line: it sorts, filters and keeps many whole records in view. Cards suit records that differ in shape or carry a picture or a chart, a few at a time. A row or card shows what the job reads to decide. Two fields merge only when they mean the same thing to the business, never because their sample values match: an ID that equals the name in the samples, or an updated time that equals the created time, is still two fields. A field leaves the default view only when no job on Brief line 2 reads it to decide; who created a record, and when, may be just what a reviewer reads.
- **Nothing gets lost.** Every action moved into a menu stays reachable by keyboard: native `<button>` triggers with `aria-haspopup` and `aria-expanded`, a menu that takes arrow keys and Escape, and the same label as before.

**Review job (run it in the Section 6 review):** at every captured width (desktop, tablet and mobile alike), handle every `RT-CMD-01` (too many rows or wrapping above the content) and `RT-CMD-02` (more than one filled button in a region) finding as SKILL.md Section 6 step 4 says (Review mode reports it), then read the evaluator's chrome line: where the first content starts, where the first data row starts, the rows and the controls above it. Between those two starts, each title, description and bar needs a reason to be there. For each control, name the job that needs it on screen at all times; a control without one moves into a group or a menu. Each region has at most one filled button. Open each menu with the keyboard only and reach every action it holds.

---

## 8. Navigation: Sticky Top Nav Bar, Then a Collapsible Left Sidebar (Required)

Primary navigation lives in a top nav bar; a left sidebar is only a second level under it. A sidebar takes 200–280px from every page: people who know the app want that width for content, and people still learning it want the labels. So every left sidebar can collapse, and its collapsed form still says what each icon is. These rules hold whatever the brand or design system; only the user or developer can waive them.

- **Top nav bar first**: the brand, the top-level sections, search and the account menu live in a top nav bar (`<header>` holding `<nav aria-label="Main">`), one row high on desktop (§7). It is sticky by default (`position: sticky; top: 0`, or an app shell where only the content area scrolls) unless the developer asks for a bar that scrolls away. Give it an opaque background (or the page's material) and a `z-index` above the content, set `scroll-padding-top` to its height so a focused or linked target never hides under it (WCAG 2.2 SC 2.4.11), and show its bottom shadow or hairline only once content scrolls beneath it.
- **Sidebar only as a second level**: design a left sidebar only when the page has a top nav bar and the current section still needs its own categories (sub-pages, folders, saved views). Without a top nav bar, put the sections in a top nav bar and add no sidebar. When a rebuild's reference has a sidebar but no top nav bar, move its top-level items into the top nav bar and keep a sidebar only for a second level; the action map records each move.
- **Sidebar placement**: under the top bar, `position: sticky; top: <bar height>; height: calc(100dvh - <bar height>)`, scrolling on its own with `overflow-y: auto`. It is a surface of its own in both states: over its full height it has a fill one step from the canvas and a soft shadow along its inner edge, with no border line (`surfaces-and-materials.md` §2.2). A sidebar that sits on the bare canvas has no edge of its own. The cards beside it draw its edge, so its items float loose on the canvas once the user moves those cards away or the page beside it is empty.
- **Toggle**: a `<button type="button">` in the sidebar header, at the same place in both states, so the pointer can toggle back without moving. It has `aria-expanded="true"` or `"false"`, `aria-controls` naming the sidebar's `id`, and a name that does not change ("Sidebar"); the state lives in `aria-expanded`. Its icon shows the direction (panel-close, panel-open), and its tooltip names the action and the platform's shortcut ("Collapse sidebar ⌘B" on macOS, "Collapse sidebar Ctrl+B" elsewhere).
- **More ways to toggle**: Ctrl+B (⌘B on macOS) toggles from anywhere except inside a text field, rich-text editor or `contenteditable`, where the key keeps its own meaning. The sidebar's inner edge is a rail: on hover it shows a direction cursor (`w-resize` while expanded, `e-resize` while collapsed; not `col-resize`, which promises a drag) and a thin highlight, and a click toggles; it is `tabIndex="-1"` with `aria-hidden="true"`, because the toggle button already serves the keyboard.
- **The rail**: 48–64px wide, one icon per item, each in a hit area of at least 40×40px. Icons keep the same x position in both states, so nothing jumps: pad the expanded items so their icons sit where the rail's icons sit. Section headings become thin dividers, the brand shrinks to its mark, and the account block at the foot shrinks to its avatar.
- **Label on every item**: each item keeps its text in the DOM. In the rail the text is visually hidden (an `sr-only` class), never `display: none` and never removed, so every link keeps its accessible name. Items stay in the Tab order: never put `inert` or `aria-hidden` on the rail.
- **Tooltip on every item**: in the rail, each item shows a tooltip with its label to the right of the icon, vertically centred, on pointer hover and on keyboard focus. Render it in the top layer (`popover="manual"`) or a portal, so the sidebar's `overflow` cannot clip it. It repeats the name, so it is `aria-hidden="true"`; when it adds something the name does not hold (a shortcut), give that extra text an `id` and reference it with `aria-describedby`. The expanded sidebar shows no tooltips, except on labels cut by an ellipsis.
- **Tooltip behaviour (WCAG 2.2 SC 1.4.13)**: the first hover waits 300–400ms; while the pointer moves along the rail, the next tooltip opens at once (`interaction-motion-and-gestures.md` §3, item 4). Keyboard focus opens it at once. Escape hides it without moving focus or the pointer; the pointer can move onto it without closing it; it stays until the pointer or focus leaves.
- **Current page and counts**: the current item has `aria-current="page"` and a visible active treatment in both states (for example a filled squircle behind the icon). A count becomes a small dot on the rail icon; the number moves into the tooltip and stays in the accessible name ("Pending approval, 4").
- **Nested items**: in the expanded sidebar a parent item is a disclosure (`aria-expanded`, `aria-controls`). In the rail it opens a flyout to its right that lists its children: Enter, Space or Right Arrow opens it; Escape or Left Arrow closes it and returns focus to the parent.
- **Landmark**: the sidebar is a `<nav>` named for its section (`aria-label="Orders sections"`), or an `<aside aria-label="…">` that holds it, with its items in a `<ul>`; the name "Main" belongs to the top bar's `<nav>`. Items that change the page are `<a href>` with real URLs, not buttons.
- **Focus**: after a toggle, focus stays on the toggle. Collapsing while an item has focus keeps focus on that item.
- **Motion**: never transition `width` or `grid-template-columns` of the page layout, which lays out the whole page again on every frame. Switch in one step, or, where `document.startViewTransition` exists, wrap the switch in a view transition so the compositor morphs snapshots of the old and new layout (about 200ms, ease-out). Labels fade with `opacity` in 120–150ms. Under `prefers-reduced-motion: reduce`, switch in one step.
- **Remember it**: the state persists per user (a server preference with a copy in `localStorage`; `localStorage` alone in a prototype) and is applied before the first paint from that copy, so a collapsed sidebar never flashes open on reload.
- **Viewport**: below 1024px the sidebar starts as the rail unless the user expanded it there. Below 768px it leaves the layout and opens as a modal left drawer (`<dialog>`) from a menu button in the top nav bar, and closes after a navigation. The top bar stays sticky at every width; sections that no longer fit go into its menu (§7).

**Review jobs (run them in the Section 6 review):** handle every `RT-NAV-01` to `RT-NAV-04` finding as SKILL.md Section 6 step 4 says (Review mode reports it). Scroll to the end of the page: the top bar stays in place. From there, Shift+Tab back up through the page and follow an in-page link: no focused control or link target hides under the bar. Collapse the sidebar with the button, with Ctrl/⌘+B (also try it inside a text field: there it must not toggle) and with a click on the rail; reload: the state is kept and nothing flashes. In the rail, hover and Tab through every item: each shows its tooltip, Escape hides it, and the pointer can move onto it. Capture the collapsed state as its own screenshot.
