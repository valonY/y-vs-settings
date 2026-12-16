# Data-Dense Operate Surfaces: Tables, Lists & Logs

This reference covers data tables in operator tools that people work in for hours: order and ticket queues, operations consoles, logs and admin lists. Their quality is how fast people find, compare and act, and whether their setup is still there after a reload. Visual craft comes second to that. When the page is made of several cards or panels the user arranges, also read `workspace-layout.md`.

The capabilities in Section 1 are the default for every data table on an Operate surface, including the ones the reference product does not have yet: people rarely see a missing column chooser in a screenshot, but they miss it in use. Drop one only when Brief line 2 says why (for example, a three-column read-only list needs no column chooser). The visual values are defaults: the user's request, the brand, a Reference Inventory or an existing design system overrides them. The accessibility rules stated as must or never stay binding.

---

## 1. Baseline Capabilities

| Capability | The job it serves |
| :--- | :--- |
| Column chooser: show/hide and reorder, with Reset | See only the fields I need, in my order |
| Column resize with a measured minimum width | Read a long value; give room to what matters |
| Global search plus a filter per column, with a summary of active filters and Clear all | Narrow the set |
| Sort per column, announced with `aria-sort` | Find the latest or the extremes |
| One empty-value convention and four set-level states (Section 3) | Tell missing data from no data |
| Persisted view state with Reset view, and the current view in the URL (Section 4) | Come back tomorrow to the same view; send a colleague a link to it |
| Row expand or a detail drawer | Inspect one record |

---

## 2. Columns

- **Default view**: before any scroll, click or setup, the table shows together the fields each job on Brief line 2 reads to decide: the state, what identifies the record, the values compared. Give them the width of a typical value. In a new build they come first, and a field that only serves investigation comes after them or starts hidden in the chooser. In a rebuild every reference column stays, in the reference's order when the decision fields fit by width at the Brief's desktop width. When they do not fit, move them forward in the default order and mark each moved column in the Reference Inventory as `changed: <the job that reads it>`; the column chooser can still put any order back. Only when the request asks for a faithful copy does the reference's order stay; the report then names the decision fields left out of sight. Width and height that no job uses go to data: more whole records, more decision fields and more panels in view, never by going below the type tiers and target sizes (`visual-hierarchy-and-layout.md` §7).
- **Header anatomy**: label, then its controls. A funnel icon means filter and nothing else; sort uses an up/down arrow. A header label is never clipped: it sets the floor of the column's minimum width.
- **Column chooser**: one row per column with a checkbox and Move up / Move down buttons (drag is optional on top). The identifier column stays visible. Reset restores the default set and order.
- **Sticky parts**: header row and identifier column stay in place while the body scrolls. A column of row actions stays in place too, at the trailing edge: the action a row is listed for (save a copy, open, approve) is in view before any sideways scroll.
- **Alignment**: every column is left-aligned, its header and its cells, numbers included. A table where some columns start at the left edge and others end at the right reads as inconsistent, and the header controls of a right-aligned column flip to the other side of its label. Give the table component no per-column alignment option, so no column drifts back. Numbers keep `tabular-nums`, so digits stay one width; dates and codes keep the source format.
- **Rows with children**: a parent row has a disclosure button before its identifier, and its children follow it, indented in the identifier cell by one small step per level (about 12px): the step shows the level, and a larger one pushes the identifier out of its column. A row without the button keeps the button's space, so identifiers of one level line up. The identifier column is wide enough for the deepest level: the indent never clips an identifier.
- **Space**: a table uses the full width it is given, and on an Operate page the shell gives it the viewport's width (`visual-hierarchy-and-layout.md` §7); reading-width caps belong to Read surfaces. A table panel grows with its rows up to a maximum height, then scrolls inside; set that maximum to the header plus a whole number of rows plus the horizontal scrollbar's height (measure it as the scroll container's `offsetHeight - clientHeight`), so no row is cut in half and no partial row shows under the scrollbar. An overlay scrollbar (shadcn `ScrollArea`, the SPA default in `spa-architecture.md` §3) measures 0 there and lies over the rows and the last column: give each bar a strip of its own beside the viewport (padding on the scroll area's root, as thick as the bar). With a `ScrollArea` the maximum goes on its viewport, as the header plus a whole number of rows: a `max-height` on the root does not limit a viewport whose height is `100%`, so the rows spill out of the panel and the horizontal bar lies across them. A table in a card that has a height of its own (a workspace card) takes no maximum: its scroll area fills the card's body (`height: 100%`, with `min-height: 0` on each flex item above it).
- **Wide tables in grid or flex layouts**: a grid or flex item's default minimum width is its content's width, so a table whose columns add up wider than the item pushes the whole page sideways. Give every grid or flex item between the page and the table's scroll container `min-width: 0`, so the table scrolls inside its panel. Do not hide the overflow with `overflow-x: hidden` or `clip` on the page or workspace; the evaluator flags that as `RT-LAY-02`.

### Column resize

- **Layout**: `table-layout: fixed` with a `<colgroup>` of one `<col>` per column, each width in px from state; the table is as wide as the sum and scrolls horizontally inside its panel. With the default auto layout, widths follow content, so a dragged width does not hold.
- **Handle**: a thin line at the right edge of each header cell, with a hit area at least 8px wide (a `::before`/`::after` proxy). Give it `role="separator"`, `aria-orientation="vertical"`, `aria-valuenow`/`aria-valuemin`/`aria-valuemax` in px, `aria-label="Resize <column>"` and `tabIndex="0"`, plus `cursor: col-resize` and `touch-action: none`.
- **Pointer**: `pointerdown` calls `setPointerCapture`; `pointermove` sets the width, at most once per frame; `pointerup` commits and persists. While dragging, set `user-select: none` on the page. The width follows the pointer with no transition: the compositor-only motion rule is about animation, not direct manipulation.
- **Keyboard and the SC 2.5.7 alternative**: on the focused handle, ArrowLeft/ArrowRight change the width by 8px, with Shift by 32px; Home sets the minimum; Enter fits the content. Double-click also fits the content. The column menu offers "Fit to content" and "Reset width", which also serve as the target-size alternative to the thin handle.
- **Minimum width**: measure it, do not hard-code it: the rendered width of the header label plus its controls and the cell padding, measured after fonts load. Status pills and dates add a floor of their own. Clamp pointer and keyboard changes to `[min, max]`; a maximum (for example 640px) is optional.
- **Cells**: `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`. A truncated value must be reachable in full without a mouse: a `title` alone does not reach keyboard or touch users. Either every row that has a truncated cell opens a row expand or detail drawer from the keyboard, showing every field in full, or the cell itself is focusable and shows the value in a tooltip on focus. The identifier column starts wide enough for its longest value, unless that pushes a decision field of the default view out of sight: then it starts at a typical value's width and cuts the middle, not the end (the head in a span that truncates, the tail in a span that stays whole). Identifiers that share a prefix differ at the end, and two rows never show the same text for different records.

---

## 3. Values & Data States

- **Empty value**: one cell renderer owns it and outputs `<span aria-hidden="true">—</span><span class="sr-only">Not set</span>` (or a field-specific phrase). Do not rely on `:empty::before` alone: generated content cannot carry its own accessible name, and a template that leaves a space or newline in the cell stops `:empty` from matching. Never fill an empty field with made-up data so the table looks complete.
- **Set-level states**: each replaces the `<tbody>` rows and keeps `<thead>`, so column labels and their filters stay usable. Centre the message in the visible part of the panel, not across the full table width: a message in a `colspan` cell of a table wider than its panel lands off-centre or off-screen. Render it below the scrolling table as a block as wide as the scroll container, or give it `position: sticky; left: 0` and the container's width.

| State | Shows |
| :--- | :--- |
| Empty set | Why it is empty, in the view's own terms ("No orders are due today"), and one action when there is one |
| No match | Which filters are active, and Clear filters |
| Load error | What failed and Retry; keep the last good rows, marked as stale, when there are any |
| Loading | The panel's title, toolbar and header row render at once; skeleton rows at the real row height fill the visible body: as many rows as its height holds (never a fixed count; render more than fit and let the body clip them) and every column across its width. Each bar is aligned as its column is, and bar lengths differ from row to row as real values do (a fixed repeating set, such as 85%, 60%, 75% and 45% of the cell, not random on each render); identical bars read as stripes, not as content. Columns not known yet get a bar in the header row, never guessed names, and still span the full width. A panel that sizes to its rows (§2) has no final height yet: its skeleton fills the panel's maximum height, and the panel settles to its real row count once, when the data lands; it does not keep empty space to stay still. `aria-busy="true"` on the table region. A refetch keeps the rows on screen and shows its progress on the control that started it, with no skeleton |

- **Counts and table controls**: they sit on the panel header's one line, never on a row of their own between the header and the column headers: the row count beside the title, Clear filters while a filter is active, the column chooser among the header's buttons. The count always carries its noun, the same noun across the app ("40 rows", and "13 of 40 rows" while filters are active).

---

## 4. View State That Persists

- **What persists**: column order, visibility and widths, per user and per view. Sort, filters, search and page are the current view: the URL holds them (below) and preferences do not, so no state has two homes. Open menus, hover and in-flight values do not persist.
- **Where**: in a product, in the user's preferences on the server, so the setup follows the user to another machine, with a copy in `localStorage` that the first frame draws from (`workspace-layout.md` §6). In a prototype or without a backend, in `localStorage` under a versioned key such as `<app>:<view>:v<schema>`.
- **The URL holds the current view**: search, filters, sort, page, the selected tab and the open row or drawer go in the query string, so a copied link opens the same view in a new tab, and Back in the same tab returns to the previous one. Every committed change (a filter, a sort, a page, a tab, a row opened from the list) pushes one history entry (`pushState`); moving to another record inside the open drawer replaces the current entry, so Back never steps through the records viewed. With no other change since the drawer opened, one Back closes it; after one (a sort, a filter), Back first returns to the view before that change. Text the user is still typing is not committed: a search the user submits keeps its draft in the input, leaves the URL alone while the user types, and pushes one entry on submit; a live search pushes one entry at the first change after the input gains focus and replaces that entry (`replaceState`) on the following changes. Either way Back returns to the view before the search; replacing the current entry from the first keystroke would overwrite that view. A URL without a param means that param's built-in default, the same for every user, so Back and a shared link never depend on what someone saved. Columns and widths stay in preferences only.
- **When the schema changes**: on load, drop unknown columns, add new ones at their default position, clamp widths to the current minimum, and fall back to the defaults when the stored value does not parse.
- **When to write**: on commit (pointer up, chooser closed), not on every pointer move.
- **Reset view**: restores the defaults for that view, with Undo in a toast instead of a confirmation dialog.

---

## 5. Jobs to Run in the Section 6 Review

Run them in the browser for every data table, whatever jobs Brief line 2 lists. A job runs when the table's data allows it; name each job left out and what rules it out (an empty table, no empty value, nothing truncated, nothing to scroll):

- Apply a filter, then press Back: the previous view returns. Run a search, then press Back: the view before the search returns. Apply a filter and a sort, then open the URL in a new tab: the same view opens.
- Hide a column and move another with the column chooser, reload: both changes stay. Reset view brings the defaults back.
- Drag a column narrower than its label: it stops at the minimum, and the label stays whole. Drag it wider, reload: the width stays.
- Resize a column with the keyboard only.
- Filter to no match: the header row stays, and Clear filters works. At the mobile width, the message stays centred in the visible panel, and the page does not scroll sideways.
- Find an empty value: it shows the empty mark, and its accessible text says it is not set.
- Look at the bottom edge of each scrolling table before and after scrolling to the end: no row is cut in half, no sliver of a row shows under the horizontal scrollbar, and no row lies outside the panel or below the bar.
- Before any sideways scroll, each row's actions are in view. Scroll a wide table to its rightmost column and back: the identifier stays visible, the last column and its controls are fully reachable, and no scrollbar or sticky column covers the values.
- Turn the wheel with the pointer over the middle of a table that has no rows left to scroll: the page scrolls.
- Reach the full text of a truncated value with the keyboard only.
- Look along each table's header row and first rows: every label and value, numbers included, starts at its column's left edge, and every header has its controls on the same side of its label.
- At the Brief's desktop width, before any scroll or setup: every decision field of the default view is in sight in its table, with typical values whole. Read the evaluator's chrome line for where the first data row starts, how many whole data rows are in view and in how many tables.
- Walk the reading jobs of `runtime-verification.md` §5 on each table.
- In a rebuild, compare with the reference panel by panel, at its viewport size and with as many records as it shows: for each panel, its whole records in view and its decision fields in view; then the panels in view. This job covers every view of records, whatever container it has now (table, list or cards): a table turned into a list is compared with the table it replaces. A panel that shows its empty state counts as in view: it tells the user there is nothing. Count from the screenshots, or run the collector on the live product; the evaluator's chrome line is a page total over the tables that hold a data row, so it does not stand in for the count of each panel. A panel below the reference's count is a finding even when the page total is higher, unless the report names the job that gains from it and what it gains. When the reference's viewport cannot be recovered (a photo of a screen, a cropped or scaled capture), compare what can be confirmed (fields, panels, reading order, what each panel shows), state that the counts were not compared, and draw no conclusion about which is denser.
