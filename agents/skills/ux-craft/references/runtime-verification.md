# Runtime Check (browser + `ux-runtime-eval.ts`)

The static audit (`ux-audit.ts`) only catches deterministic source defects. It cannot show the rendered contrast, a double focus ring, whether an active tab pill actually renders, whether an indicator moves, or how the page looks. This page is the recipe for SKILL.md Section 6. When to run it, and when to stop, is decided there: it runs only when a runnable Web/PWA URL exists, verification is not prohibited and a browser can run it: `ego-browser`, or another browser tool that runs page JavaScript and takes screenshots (§1). With neither, skip this page and report the runtime and screenshot checks as not run.

---

## 1. Browser rules

- Use the installed `ego-browser` CLI (find it with `command -v ego-browser`). Do not assume a path.
- Use **one TaskSpace** and reuse `p1`. Use **absolute paths** everywhere. Use only the documented API: `taskSpace`, `page.goto`, `page.snapshot`, `page.screenshot`, `page.click`, `page.evaluate`, `page.cdp`, `task.finish`.
- Unless the user keeps the page open for preview, close the TaskSpace with a separate last script call: `await task.finish({ keep: [] })`.
- **Without `ego-browser`**, use another browser tool in the session that runs JavaScript in the page and takes screenshots. Call the same collector through its JavaScript runner, set `393×852` with its viewport or device tool, and save screenshots to absolute paths. When it cannot write screenshots to disk, `Read` the screenshots it returns and evaluate with `--skip-screenshot-fs`. The rest of this file applies unchanged.

---

## 2. States to capture

Do not capture only the clean initial state. Capture light desktop, plus each of the following that the UI has and the change touches. Brief line 5 names every state of this list, each as captured or with the reason it is left out (the UI has no sidebar; the change does not touch it). A new build leaves out only the states its UI does not have. Name each captured state after its entry (`loading`, or `loading-compose` when several routes have it): the evaluator lists under "Not checked" every entry that no state is named after, and the report gives the reason for each. Trigger each state for real and screenshot it:

1. **`light-desktop`**: overall hierarchy, no nested cards, no hard borders, spacing rhythm.
2. **`error-focused`**: submit empty or invalid input so validation focuses the field in error, then screenshot at once. Look for a red ring plus a blue ring, the error surface and the recovery hint.
3. **`input-focused`**: click or focus a composite input with a suffix or icon (for example a slug field), then screenshot at once. Look for the inner `<input>` focus line cutting through the wrapper.
4. **`tabs-switched`**: switch a segmented option and a tab panel, and record the indicator's position before and after (Section 3). Look for a missing active pill, a distorted radius, label weight jitter and the roving `tabIndex`.
5. **`dark-desktop`**: elevated dark surfaces, no white wire frames, no white modal flash, enough contrast.
6. **`mobile-393`**: switch to `393×852` with `Emulation.setDeviceMetricsOverride`. Look for horizontal overflow, touch targets `>= 44px` and small-screen layout.
7. **`drag-in-progress`**: on a page of cards the user arranges, the screenshot `workspace-layout.md` §7 asks for before the pointer is released. Look for the lifted card under the pointer, the placeholder, and the other cards already moved aside.
8. **`sidebar-collapsed`**: collapse the left sidebar with its toggle. Look for the icon rail, one surface apart from the canvas also where no card sits beside it, with a tooltip on each item.
9. **`loading`**: on each route that loads data, reload and screenshot as soon as a region reports `aria-busy="true"`, before the data arrives. Look for the layout of `light-desktop` already there: the nav shell, every card at its place and size, each panel's title and header row, skeleton rows filling each body's width and height, their bars of differing lengths. One placeholder standing in for the page or the grid, an empty-state message, or a region of set size (a workspace card, a panel with a set height) that moves or resizes when the data lands is a finding. A panel that sizes to its rows (`data-dense-operate.md` §2) may change height once, when its real row count arrives. So may a layout saved on the server, on a machine that has no local copy of it yet (`workspace-layout.md` §6).
10. **`selected-hovered`**: move the real pointer (a CDP `mouseMoved` event; a synthetic `mouseover` does not set `:hover`) onto a selected item (a pressed toggle, a selected option or row, the current nav item, an active tab) and screenshot with the pointer still on it. Look for a label as readable as at rest; the evaluator measures its contrast in this capture as in any other.

---

## 3. Evaluating the capture (`ux-runtime-eval.ts`)

Print the browser-side collector once:

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts --collector
```

The output is the source of a function. Keep it as a string (`collectorSrc`) and **invoke it** in each captured state: `page.evaluate("(" + collectorSrc + ")()")`. Passing the function source without calling it returns no metrics, and the evaluator rejects that state.

The collector fills two fields on its own. `focusObscured` is set when an element has focus inside the viewport, so capture `error-focused`, `input-focused` or a state reached with Tab or Shift+Tab. `consoleErrors` holds the uncaught errors and unhandled rejections since the collector's previous call on the page; its first call on a page (again after a full reload) installs the listener and returns none. Errors during the page load and `console.error` calls come only from a browser tool that reads the console: add them to that state's `consoleErrors`. A field that no state carries is listed under "Not checked".

Write one JSON file with an absolute path: `{ "url": "...", "states": [ ... ] }`. Each state is `{ "name": "<state name>", "screenshotPath": "<path>", "snapshotText": "<page snapshot>", ...metrics }`, where the metrics are the object the collector returned. `snapshotText` is the page's accessibility snapshot as text (`await page.snapshot()` in `ego-browser`, or the accessibility tree the other browser tool returns); the collector does not return it, and a state without it gets an `RT-EVID-01` warning, which fails `--strict`. A relative `screenshotPath` is read from the capture file's folder; with `--skip-screenshot-fs`, leave `screenshotPath` out. For `tabs-switched`, add `"motionChecks": [{ "control": "<label>", "movedPx": <after.x - before.x>, "minExpectedPx": 10 }]`, using the indicator's `getBoundingClientRect()` before the click and after the transition. Then run:

```bash
bun ~/.claude/skills/ux-craft/scripts/ux-runtime-eval.ts /abs/path/runtime-capture.json --profile <web|mobile|desktop|glass> --strict
```

`--profile` only labels the report. Mobile target sizes (`>= 44px`) apply to each state whose viewport is narrower than 768px.

Besides overflow, WCAG contrast, target size (a `<label>` that activates the control counts: a wrapping label, or one beside it on the same row), unlabeled icon buttons, broken images, white frames in dark mode, blur left under reduced transparency and console errors, the evaluator checks the runtime contracts below. It also warns with `RT-LAY-02` when a container at least half the viewport wide hides its own horizontal overflow with `overflow-x: hidden` or `clip` (ellipsis text excepted), because that hides content and the page-level overflow check. For each state it prints a chrome line: where the first `[data-slot="sheet"]`/`[data-slot="card"]` (else `main`) starts, the visible controls above it, where the first data row of a table or grid starts (the card's own title, toolbar and header row lie between the two starts), and how many whole data rows are in view, in how many tables (a row its panel clips, a row off to the side of the viewport, an empty-state row and a skeleton row do not count; the count is a page total, and a page whose data rows are all out of sight says so); it also counts the rows those controls form. From these it reports `RT-CMD-01` (error) when the controls above the first content take more than one row on a viewport at least 1024px wide (two rows below that; a `role="tablist"` bar is not counted) or a flex group wraps onto another line, and `RT-CMD-02` (warning) when one region (header, footer, toolbar, section, dialog, card, card header or footer, table row, form) holds more than one filled text button; selected tabs, toggles and menu items are not counted, and a split button counts once.

- **`RT-A11Y-06` (double focus ring)**: the focused `<input>`/`<textarea>` draws its own visible outline while a wrapper (`[data-slot="input-group"]`, `.input-wrap`, or an ancestor up to 3 levels that hugs the input) also paints a focus or error ring.
- **`RT-ST-01` (active state not distinguishable)**: in each `[role="tablist"]` / `[role="radiogroup"]`, the active item looks the same as its inactive siblings and no visible indicator (`[data-slot="segmented-thumb"]`, `[data-slot="tabs-indicator"]`) covers it.
- **`RT-A11Y-07` (DOM accessibility contract)**: `tabindex > 0`, `aria-hidden="true"` around focusable content, dangling `aria-describedby`/`aria-controls`/`aria-labelledby` IDREFs, and a `tablist`/`radiogroup` whose count of `tabindex="0"` items is not exactly 1.
- **`RT-MOT-01` (indicator motion)**: checked only when the state includes `motionChecks`. The indicator must actually move after the switch, not jump in place. Without `motionChecks` the report lists it under "Not checked".
- **`RT-SHP-01` (continuous corners)**: in a browser that supports `corner-shape`, every visible rounded element must have squircle corners; true circles (a square box with a radius of at least half its side) are skipped. Without support, the report lists it under "Not checked".
- **`RT-NAV-01` to `RT-NAV-04` (navigation)**: on a viewport at least 768px wide, a visible panel docked at the left edge and at least half the viewport tall needs a button with `aria-expanded` whose `aria-controls` names it (`RT-NAV-01`), a navigation landmark with `aria-label` or `aria-labelledby`, and, when it is 96px wide or less, an accessible name on every link and button in it (`RT-NAV-02`). Such a panel on a page without a top nav bar (a header, banner or nav at the top edge, at least 60% of the viewport wide and at most 160px tall, holding a navigation landmark with at least two links or buttons) is `RT-NAV-03`. A top nav bar that is not sticky or fixed, itself or through an ancestor, and scrolls away with the document or a scrolling ancestor is `RT-NAV-04`. Tooltip behaviour is not measured: check it by hand (`visual-hierarchy-and-layout.md` §8).
- **`RT-LAY-03` (icon off its label's line)**: in a button, link, tab or menu item with a visible label, an `svg` in normal flow that is no taller than the label's line and whose vertical centre lies on no line of the label is an error, when the nearest ancestor that holds both is neither a flex nor a grid container (`visual-hierarchy-and-layout.md` §4, rule 9). An icon stacked over its label on purpose is laid out with flex or grid and is not reported. `<img>` icons and icons taller than the label's line are not checked.
- **`RT-LOAD-01` to `RT-LOAD-03` (loading)**: checked on each state whose name contains `loading`. No visible region with `aria-busy="true"` is `RT-LOAD-01` (error): the capture shows the page after its data arrived. A skeleton whose last row leaves room for two or more rows above the bottom of the box it stands in (the nearest card or clipping ancestor, cut to the viewport) is `RT-LOAD-02` (error); the collector finds the bars by `data-slot="skeleton"` (shadcn's `Skeleton` sets it), a class that names a skeleton, or `animate-pulse`. Fewer cards than the loaded state of the same route shows is `RT-LOAD-03` (error): the pair is found by name, `loading-compose` with `light-desktop-compose`, so name the two captures of a route alike. Once any loading state is captured, each `light-desktop` state without one is listed under "Not checked". Whether a skeleton row has a bar for every column, and whether a card moves when the data lands, are not measured: look at the screenshot.
- **`RT-THM-02` (dark tonal step)**: in a dark state, the main surface's mean R/G/B (0–255) must be at least 8 above the canvas behind it. The collector takes the first element with an opaque background, trying `[data-slot="sheet"]`, then `[data-slot="card"]`, then `main > section`, so stamp one of them on the main panels; without a match the report lists it under "Not checked".

---

## 4. Screenshot review

A clean script result is not proof that the interface is right: a detector's result is evidence of defects, not proof of quality (`impeccable/polish.md`). `Read` every screenshot and assume defects exist. Check each point:

1. **Edges and shadows**: soft light and surface layers, or stiff 1px wire frames?
2. **Focus, error and fields**: the input in error and the focused composite input show no double ring and no cutting line. Every editable field shows its light fill and its shadow-drawn edge, and none looks disabled; a read-only or disabled field cannot be taken for an editable one (`surfaces-and-materials.md` §2.2). A select's chevron, like any icon inside a field, sits as far from its edge as the text sits from the other edge. On an Operate surface, each field's width fits its value and the content reaches both sides of the viewport (`visual-hierarchy-and-layout.md` §7). A cap wider than the capture does not show in a screenshot: search the shell and page sources for `max-width` as well.
3. **Active and joined controls**: every active tab, segment and selected card is clear and centred, with its pill present and its radius intact. In `selected-hovered`, the hovered item's label is as readable as at rest. Look at each joined control (split button, button group, input with an attached button) in a close-up screenshot of that control alone, clipped or zoomed to it: one outline, both parts the same height, no notch and no rounded corner at the seam. A full-page screenshot is too coarse to show this.
4. **Restraint**: no card inside a card, no coloured eyebrow above a heading, no empty `min-h` gap, no flat saturated blue everywhere, no review jargon leaked into the product UI.
5. **Squint and mobile**: squinting, the main focus and the single primary button are clear within a second; nothing is squeezed or clipped at `393px`.
6. **Jobs and reference**: the screenshots show the result of each job from Brief line 2 (walked as in Section 5), and, for a rebuild, each Reference Inventory item as kept, changed, or missed; a missed item is a finding. Each gain that a `changed` row of the view map names is checked on the finished page and marked delivered, not delivered or not verifiable (the reference's viewport cannot be recovered, `data-dense-operate.md` §5). A gain that was not delivered is a finding, and none counts as delivered without the screenshot that shows it.

Fix and re-capture as SKILL.md Section 6 says: one more round for findings inside the requested scope, then report what is left.

---

## 5. Task Walkthrough, Heuristics and Severity

The scripts and the screenshot review measure craft. This section checks whether people can do their jobs and find what they need. It follows the NN/g cognitive walkthrough, Nielsen's heuristics and severity ratings, and Impeccable's `critique`.

- **Who reviews**: when the Agent tool is available, give this review to a fresh subagent that did not build the UI. Pass it the path of `ux-brief.md` (Brief, and for a rebuild the Reference Inventory and action map; SKILL.md Section 2), the URL and the capture paths, but not your notes or your view of what works. When no subagent can be started (for example, this skill already runs inside one), do it yourself and report the review as self-reviewed.
- **Walkthrough**: for each job in Brief line 2 and each review job a loaded reference lists, perform the steps in the browser and write them down, one per screen or discrete action. At each step, answer four questions:
  1. Will the user try to reach this result here?
  2. Will they notice that the action is available: visible, or in a labelled menu, not only on hover or by a gesture?
  3. Will they connect the action with the result they want, from its label, icon and placement?
  4. After the action, will they see that it worked?

  Any "no" makes the step fail, and each failed step is a finding.

  A job done by reading is walked by answering it. On every surface that shows records (a table, list, log, board or detail view), answer each of these that its data allows, whatever jobs Brief line 2 lists, and write down the answer with the screenshot it came from:
  - Scan, when records carry a status, a date or another field that can call for attention; with no scroll, click or setup: which records need attention first?
  - Locate, with at most the search or one filter: where is a record named in advance, and in which panel?
  - Compare, when a panel holds two or more records; once both are in view, with no scroll or click: what differs between them in the fields a decision rests on?
  - Relate, when a view shows one record as labelled values, in one panel or several (a detail view); with no scroll or click: what are the values of the fields that one decision reads together, or that say the same thing in two panels (a due date and the schedule's due dates)? Can each be matched to its label at a glance, without tracing a line across the panel? Are they in view at the same time, with no sweep across the screen and no value held in mind from another panel?
  - Decide, when a record has a status or an action; with no scroll, click or setup: does the record in front need action next?
  - Return, when a record opens a detail view: after opening it and coming back, are the scroll position and the selection as they were?

  For Scan, Compare, Relate and Decide, work out the expected answer first, then answer from the screen and compare the two. For Compare and Relate, the expected answer is the records' field values in the sample data at its source; it needs no rule. Relate's other two questions are answered yes or no from the screenshot, and a no is a finding. For Scan and Decide, it also needs a rule the request, the reference or the data itself states for what calls for attention or action; where none is stated, write that the line cannot be judged, and do not invent a priority. A screen answer that differs from the expected one is a finding, for example a record the data ranks first that lies out of view.

  Name each line left out and what in the data rules it out. An answer that could not be given, or that took more than its line allows or reading every row in turn, is a finding. Name what the screen lacked: a field out of view, records that need attention weighted like the rest, compared fields far apart, the same value in a different place in the next panel.
- **Two passes**: walk once as a first-time user who knows the domain but not this product. On Operate surfaces, walk again as a frequent user who wants fewer steps: keyboard paths, remembered settings, no repeated confirmations. When a job relies on drag or pointer precision, walk it with real pointer input and add a keyboard-only pass: neither stands in for the other.
- **Heuristic scan**: then go once through Nielsen's 10 heuristics and note only violations: visibility of system status; match between the system and the real world; user control and freedom; consistency and standards; error prevention; recognition rather than recall; flexibility and efficiency of use; aesthetic and minimalist design; help users recognise, diagnose and recover from errors; help and documentation.
- **Severity**: rate every finding.
  - P0: it blocks a job.
  - P1: it makes a job hard or error-prone; a user would ask support about it.
  - P2: it annoys, but there is a workaround.
  - P3: polish with no real effect on the job.

  Fix P0 and P1 inside the requested scope. Fix P2 and P3 when they are cheap and in scope. Report the rest with their level.
- **Report**: each job, the step where it failed (if any), and the findings by severity. A "no findings" result lists the steps that were walked, as its evidence. A job judged from screenshots or source without performing it in the browser is reported as not walked.
