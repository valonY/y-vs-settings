# ARIA, `tabIndex`, `dataset` (`data-*`), States, WCAG 2.2 & L0 Detox

This reference draws on W3C WAI-ARIA 1.2 / Authoring Practices Guide (APG), WCAG 2.2, Vercel Web Interface Guidelines, Sara Soueidan, Adrian Roselli, Scott O'Hara, Heydon Pickering (*Inclusive Components*), and the modern accessibility and DOM state contracts of Radix UI / Base UI / React Aria / Zag.js / shadcn/ui.

Most rules here are accessibility, security or correctness contracts and stay binding. The few visual choices (such as the `:active` scale) are defaults for a new build that has no existing design system or brand; the user's request, the project's brand or its existing design system overrides them.

---

## 1. The First Rule of ARIA and the Full `aria-*` Engineering Contract

> **First Rule of ARIA (W3C / Scott O'Hara / Adrian Roselli)**: if native semantic HTML (`<button>`, `<a href>`, `<input>`, `<label>`, `<dialog>`, `<details>`, `<fieldset>`) solves it, **never** patch a `<div>`/`<span>` with ARIA instead. **"No ARIA is better than Bad ARIA."**

### 1.1 `aria-*` Contract Matrix for Common Components (Check It for Every Interactive Component You Generate)

| Component pattern | Required `role` and structure | Required dynamic `aria-*` state and relationships | Key pitfalls and hard rules |
| :--- | :--- | :--- | :--- |
| **Tabs** | `role="tablist"` (optional `aria-label`) → `role="tab"` → `role="tabpanel"` | Active tab: `aria-selected="true"`; `aria-controls="<panelId>"`; panel: `id="<panelId>"` + `aria-labelledby="<tabId>"` | `aria-controls` must point to a DOM ID that exists (no dangling IDREF); Heydon Pickering's reminder: also keep the panel next to the tabs in DOM order, do not rely on `aria-controls` to jump |
| **RadioGroup / segmented control** | `role="radiogroup"` + `aria-label` or `aria-labelledby` → options `role="radio"` | `aria-checked="true" \| "false"` | Versus tabs: selecting an option that changes a **data value** uses `radiogroup`/`radio`; switching the **displayed panel** uses `tablist`/`tab` |
| **Switch** | `<button type="button" role="switch">` | `aria-checked="true" \| "false"` + an associated `aria-labelledby` or visible text | Use `switch` for a two-state toggle that applies immediately; multi-select that applies only on form submit stays a native `<input type="checkbox">` |
| **Toggle button** | Native `<button type="button">` | `aria-pressed="true" \| "false"` | Expresses pressed/released (mute, bold, active filter); needs no `role` |
| **Disclosure / expandable region** | Trigger `<button type="button">` | `aria-expanded="true" \| "false"` + `aria-controls="<regionId>"` | When collapsed, use `hidden` or `inert` on the hidden content, so keyboard focus cannot land in an invisible region |
| **Multi-step wizard (Stepper)** | `<nav aria-label="...">` + `<ol>` | Current step item: `aria-current="step"`; give completed or locked steps clear status text | Use `aria-current="page"` for the current page in navigation and `aria-current="step"` for step progress (do not misuse `aria-selected`) |
| **Form fields and validation** | Explicit `<label htmlFor="id">` + `<input id="id" name="...">` | Set `aria-invalid="true"` only **after validation fails** (never mark an untouched empty field invalid); bind `aria-describedby="<hintOrErrId>"`; required fields get `required` / `aria-required="true"` | The element that `aria-describedby` points to must exist in the DOM; **do not use `aria-invalid="error"`** (valid values are only `true`/`false`/`grammar`/`spelling`) |
| **Async status and notifications** | Pre-mounted status container (`role="status"` or `aria-live="polite"`) | Routine feedback `aria-live="polite" aria-atomic="true"`; form/button in flight `aria-busy="true"` | **Sara Soueidan's rule**: the `aria-live` container must already exist in the DOM at initial page load and **must never use `display: none` or `aria-hidden="true"`** (hide it visually with `.sr-only`); use `polite` 95% of the time, `assertive` only for critical timeouts or blocking errors |
| **Modal dialog / modal drawer** | Native `<dialog>` opened with `showModal()`, or `role="dialog" aria-modal="true"` | `aria-labelledby="<titleId>"` (optional `aria-describedby`) | When open, the page behind is **`inert`** (`showModal()` does this; a custom dialog sets `inert` on the main background container) to isolate keyboard and screen reader; on close, return focus to the trigger button. A non-modal drawer (preview or inspect) leaves the page usable: no `inert`, no focus trap (`overlays-drawer-and-modal.md` §2) |
| **Icon buttons and decorative elements** | An icon-only `<button>` requires `aria-label`; its inner `<svg>` gets `aria-hidden="true" focusable="false"` | Use `aria-hidden="true"` only on purely visual decoration | **Top accessibility trap (Scott O'Hara)**: **never put `aria-hidden="true"` on a focusable element (`button`/`a`/`input`/`tabindex="0"`) or on its ancestor**. When you need to block interaction and hide from screen readers together, use **`inert`** |

---

## 2. `tabIndex` Discipline and the Roving `tabIndex` Pattern

1. **Never use a positive `tabIndex` (`tabindex="1"`, `tabindex="2"`, ...)**: a positive `tabindex` forces the natural DOM reading and Tab order out of line and is a major source of WCAG 2.4.3 failures. The only valid values are **`0` and `-1`**.
2. **`tabindex="-1"` (programmatic focus target)**:
   - Not part of the sequential `Tab` cycle, but JS can call `.focus()` on it.
   - Typical uses: the new step's `<h1>` after a wizard step change, a modal container, an error summary, a skip-link target `<main id="main" tabindex="-1">`, and the inactive items in roving `tabIndex`.
3. **`tabindex="0"` (join the natural Tab order sparingly)**:
   - Use it only for: a custom control that is not natively focusable but has a full role and `Enter`/`Space` keyboard handling, the single active item in roving `tabIndex`, or a scroll region that the keyboard must scroll on its own and that holds no focusable element: a code or preview block, a read-only table, a log, a drawer body (`overflow: auto` or a `ScrollArea` viewport, with an `aria-label`).
4. **Composite widgets must implement roving `tabIndex` (WAI-ARIA APG)**:
   - Applies to `role="tablist"`, `role="radiogroup"`, `role="toolbar"` and `role="menu"` (with 2+ options).
   - **Single entry rule**: the group has **exactly 1** element with `tabindex="0"` (the current selected or active item); all siblings are `tabindex="-1"`. One `Tab` enters the group and one more `Tab` leaves it, without tabbing through each item.
   - **Arrow-key navigation inside the group**: listen for `ArrowRight` / `ArrowLeft` (`ArrowDown` / `ArrowUp` for vertical groups) to move focus cyclically and update `tabindex="0"` and the selected state in sync; support `Home` (first item) and `End` (last item).

```ts
/** Roving tabindex + Arrow/Home/End keyboard handler for horizontal tablist/radiogroup. */
export function getNextRovingIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
```

---

## 3. `dataset` (`data-*`) State Machine Contract and Tailwind v4

Taken from **Radix UI**, **Base UI**, **React Aria**, **Zag.js / Ark UI** and **shadcn/ui v4**: project the structural anatomy and runtime state explicitly onto DOM `data-*` attributes. This gives one single source of truth across **JS logic ↔ CSS styling ↔ ARIA semantics ↔ automated verification**.

### 3.1 Standard `data-*` Vocabulary
- **Anatomy**: `data-slot="..."` (for example `data-slot="input-group"`, `data-slot="segmented-control"`, `data-slot="segmented-thumb"`, `data-slot="tabs-list"`, `data-slot="tab-trigger"`, `data-slot="button"`, `data-slot="step-panel"`). It names the component's role and gives styles and runtime assertions a stable anchor.
- **Enumerated State**: `data-state="active | inactive | open | closed | checked | unchecked | idle | loading | ready | error"`; orientation `data-orientation="horizontal | vertical"`; theme `data-theme="light | dark"`; wizard stage `data-step="0..n"`; motion type `data-motion="spatial | fade"`.
- **Boolean flags (presence-only; a common trap)**:
  - **Never write `data-invalid="false"` or `data-disabled="false"`**. The CSS selector `[data-invalid]` checks only whether the attribute exists, so the string `"false"` still matches.
  - Correct form: **present means true; remove the attribute when false**. In React write `data-invalid={hasError ? "true" : undefined}`; in plain JS write:
    ```ts
    if (hasError) el.dataset.invalid = "true";
    else delete el.dataset.invalid;
    ```
- **Sync ARIA and `dataset` from one source**: always derive `aria-*` and `data-*` from the same state variable (for example `const active = draft.teamSize === opt.id` drives `aria-checked={active}`, `tabIndex={active ? 0 : -1}` and `data-state={active ? "active" : "inactive"}` together), so the two never drift.

### 3.2 Tailwind v4 Cascade and Single-Owner Focus Rules (No Silent Style Failures, No Double Rings)
1. **Put every global reset and the default `:focus-visible` inside `@layer base { ... }`**. Otherwise the unlayered styles override `outline-none` in Tailwind's `@layer utilities`.
2. **Pick one of two safe routes for custom state styles**:
   - Register with Tailwind v4 `@utility` (for example `@utility shadow-thumb { ... }`), then write `data-[state=active]:shadow-thumb`.
   - Or use a standard CSS attribute selector directly: `[data-slot="tab-trigger"][data-state="active"] { ... }` (no compiler black box, works across stacks).
3. **Single-owner focus for composite inputs**: the inner `<input>` of `[data-slot="input-group"]` sets `outline: none` in the same layer. The outer container owns focus through `:focus-within` (the lift of `surfaces-and-materials.md` §2; it draws no ring through `:has(> input:focus-visible)`, which a mouse click in a text input matches too) and the error look through `[data-invalid]`; an invalid field still changes when it gains focus. **Never show an inner blue ring plus an outer red shadow at the same time.**

---

## 4. State Completeness Matrix and Form Ergonomics

| State | Engineering requirement | Common smell |
| :--- | :--- | :--- |
| **Default** | One clear main focus, realistic density, one primary action button | Fake metrics or meaningless placeholders |
| **Empty** | Explain why it is empty + 1 direct action | A blank area or only "No data" |
| **Loading** | Stable layout, inline button loading + `aria-busy="true"` + idempotency lock | Full-page white screen or duplicate submission |
| **Error** | Plain-language problem + a clear recovery action, keep what the user entered | Raw status codes, cleared form, red and blue rings colliding |
| **Hover / Focus / Active** | Hover inside `@media (hover: hover)`; single-owner `:focus-visible`; `:active` micro-scale `0.97`; text and icons keep their contrast in every state (state colours, below) | Sticky hover on touch, `outline: none` with no replacement, double focus rings, a selected item whose label fades out on hover |
| **Disabled** | Told apart from an enabled item at a glance, also in a list that mixes the two: text and icon in `--ink-disabled` (the primary ink at about 40%; disabled text is exempt from the contrast minimum), no hover or pressed fill, `cursor: not-allowed`, and the reason beside it ("Added") when it is not obvious. Never `--ink-3`: it is the ink of hints and placeholders and passes 4.5:1, so an item in it reads as enabled. Only a disabled control looks disabled (fields: `surfaces-and-materials.md` §2.2) | Silently greyed out with no explanation; an unavailable item one shade paler than the available ones; an editable field with a grey fill and no edge |
| **Destructive** | Prefer Undo; for high-risk irreversible actions, use a clearly named confirmation dialog | Confirmation dialogs on trivial actions, or no way back after delete |

State colours:
- **Fill and text change together**: a rule that changes a control's fill for a state (hover, pressed, selected, current, invalid, disabled) sets the text and icon colour for that fill in the same rule. A state never takes its text colour from a rule written for another state.
- **Contrast holds in every state**: text `>= 4.5:1`, large text and icons `>= 3:1` (SC 1.4.3 / 1.4.11) at rest, on hover, pressed, selected and focused, in both themes, and in each combination the control can reach: selected + hover, selected + focus, invalid + hover. Disabled text is the only exemption, and it stays legible.
- **Hover stays in the state's own colour**: hovering a selected, pressed or current item moves its fill one small step within the selected colour. It never takes the hover fill of the unselected item: that fill was chosen for the unselected text colour.

Form rules (Vercel WIG):
- **Never pre-disable the Submit button before the first attempt**. Let the user click and see clear inline errors, with focus moved to the first invalid field. Disable it + `aria-busy="true"` only while the request is in flight.
- **Never block keyboard input or paste (`onPaste` + `preventDefault`)**.
- Give fields `name`, `type`, `autocomplete` (`autocomplete="off"` + `spellCheck={false}` for non-auth or technical fields), `inputmode` for the keyboard the value needs, a visible `<label>` outside the input, and mobile inputs `>= 16px`.
- Enter submits a single-line form; Ctrl/Cmd+Enter submits a textarea.
- Leaving a form or editor with unsaved changes asks first, or keeps a draft the user gets back.

Feedback and response time (Doherty threshold, Vercel WIG):
- **Respond at once**: every press shows a visible change right away (pressed, selected or loading), well inside 100ms.
- **Show progress past about 400ms**: where the user acted, not as a full-page block. A button keeps its label and adds a spinner; loading rows are skeletons at the final row height; a long job says what is happening and lets the user cancel or keep working.
- **A skeleton has the shape of what it replaces**: it sits in the same region, at that region's final size (a table panel that sizes to its rows has none yet: `data-dense-operate.md` §3, Loading), and covers only the part that waits. What does not depend on the pending data is already real: the page layout, each card's frame, title and toolbar, a table's header row. The waiting body shows rows or blocks at their final height, enough to fill the region's width and height. Bars that stand for text differ in length, as real text does. One bar in a page-wide card, a skeleton that fills only a corner of its region, or one placeholder for the whole page while a card's data is on its way, is a defect: it has neither the layout nor the height of what comes next, and the page jumps when the data lands.
- **Optimistic changes**: a change the server will very likely accept (toggle, rename, reorder, save a filter) shows its result at once, reconciles on the response, and on failure rolls back with a message and Retry. Delete shows the result at once with Undo in a toast instead of waiting behind a confirmation.
- **Partial loading**: one slow panel never blocks the rest of the page.

Discoverability and recovery:
- **No hidden essentials**: an action someone needs to finish a job is visible or in a labelled menu, and works by keyboard and touch. It is never available only on hover, only by right-click, or only by a gesture; hover may reveal a shortcut that also exists elsewhere.
- **Honest affordance**: what looks clickable is clickable, and what is clickable looks it (cursor, hover and focus states). Navigation uses real links, so open-in-new-tab works.
- **No dead ends**: every empty, error, no-match and success state says what happened and offers the next step.

Locale and long content:
- **Formats**: format dates, times, numbers and currency with `Intl` for the user's locale, or with the product's fixed convention when the Reference Inventory shows one. Keep a value and its unit together with a non-breaking space (`10 MB`).
- **Long content**: names, IDs and labels two to three times longer than the sample data wrap or truncate with the full value reachable by hover, focus and touch, and never push the layout sideways.

---

## 5. WCAG 2.2 Hard Floor and L0 Platform Detox

- **Contrast**: body text `>= 4.5:1`; large text, icons, control boundaries and focus rings `>= 3:1` (SC 1.4.3 / 1.4.11), in every state a control can reach (§4).
- **Target size**: WCAG SC 2.5.8 floor `>= 24×24 CSS px`; mobile touch ergonomics `>= 44×44px` (decouple small visual icons from their hit area with an `::after` proxy).
- **Sticky headers or footers must not fully hide the focused element** (SC 2.4.11, with `scroll-margin-top/bottom`); **every drag must have a click or keyboard alternative** (SC 2.5.7).
- **L0 viewport and detox**: `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover, interactive-widget=resizes-content">` (never `user-scalable=no`); use `100dvh` instead of a bare `100vh`; `env(safe-area-inset-*)`; `overscroll-behavior: contain` on the scrolling body of an overlay only (a drawer, a modal, a sheet), never on a scroll area inside the page: a table with nothing left to scroll in the wheel's direction would then swallow the wheel, and the page under the pointer would not move; `-webkit-tap-highlight-color: transparent`; button chrome gets `touch-action: manipulation` + `user-select: none`; never concatenate unescaped user input into `innerHTML` / `dangerouslySetInnerHTML`.
