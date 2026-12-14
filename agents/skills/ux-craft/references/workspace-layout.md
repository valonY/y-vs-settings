# Workspace Layout: Cards the User Places Freely

This reference covers pages built from cards or panels that people work in over time: dashboards, consoles, monitoring workspaces, admin home pages. On such a page the content belongs to the user, so the user puts each card where they want it in two dimensions, at the size they want, and the page keeps that arrangement. Swapping cards in a fixed order or toggling Full/Half widths is not enough: that is a list, not a free layout. It should feel like GridStack: grab a card by its header, the other cards make room and float up while you drag, and the card settles where the placeholder shows. The tables inside the cards follow `data-dense-operate.md`.

The capabilities in Section 1 are the default for any page with two or more working cards. Drop one only when Brief line 2 says why (for example, a fixed two-card form step). The visual values are defaults: the user's request, the brand, a Reference Inventory or an existing design system overrides them. The accessibility rules stated as must or never stay binding.

---

## 1. Baseline Capabilities

| Capability | What the user can do |
| :--- | :--- |
| Free placement | Drag a card by its header to any cell of the grid, beside, above or below any other card, and do the same with the keyboard |
| Free resize | Drag a card's edges or corner to any width in grid columns and any height in grid rows |
| Expand | Open one card in a full-view overlay above the grid, and close it again; the grid does not change |
| Close and restore | Close a card; bring it back from Customize Layout or its chip |
| Keep and reset | The arrangement survives a reload; Reset layout restores the default |
| Adapt | Each viewport width has a layout without overlap or horizontal page scroll |

---

## 2. Grid Model

- **Model**: each card has a rectangle on the grid: `x` and `w` in columns of a 12-column grid, `y` and `h` in rows of a fixed row unit (for example 40px). Two cards never overlap. This is what lets a short card sit under another one beside a tall card, which a list of spans cannot express.
- **Render**: cards positioned absolutely and moved with `transform` (what `react-grid-layout` does), so a card animates from one cell to the next. CSS Grid with explicit placement (`grid-column: <x + 1> / span <w>; grid-row: <y + 1> / span <h>`) jumps when a cell changes; a hand-built grid that uses it adds a FLIP animation to every move.
- **Collisions and gravity**: when a drop or resize would overlap other cards, first let a card whose middle the dragged card has passed move into the space the dragged card left, when it fits: the card below moves up, a card beside it in the same row changes sides. (Without this the card below is only pushed further down, gravity then returns the dragged card to where it started, and no card can move down.) Push the other cards in the way down just far enough, repeating for the cards they now overlap. Then compact vertically: every card floats up until it meets a card above it or the top, as GridStack does by default, so moving or closing a card never leaves a hole. Keeping gaps where the user left them (GridStack `float: true`) is a product option, not the default.
- **Reading order**: after every drop, reorder the cards in the DOM by `y`, then `x`, so Tab order and screen-reader order follow what people see.
- **Default layout**: the product's own arrangement (from the Reference Inventory), written as rectangles.
- **Space**: use the full viewport width; reading-width caps belong to Read surfaces.
- **Fixed bars**: a fixed or floating bar adds its own height (plus the safe-area inset) to the workspace padding on its side, so no card hides behind it.

---

## 3. Drag to Place

Build both the drag and its keyboard alternative (WCAG 2.2 SC 2.5.7); one does not replace the other.

- **Handle**: the whole card header starts a drag, the grip included. Its other buttons, links and inputs do not: a press on those does what it always did. A grip icon at the start of the header marks it; it starts a drag like the rest of the header and is also the keyboard handle (`<button aria-label="Move <card>">`), so a filter such as `closest("button")` must let the grip through. On a fine pointer the header shows `cursor: grab`, and `grabbing` while dragging; the header text is `user-select: none`. A grip-only handle is too small to find: people try to grab the header.
- **Pointer**: `pointerdown` on the handle calls `setPointerCapture`; after a 4px move threshold the drag starts. The card lifts (raised shadow, `scale(1.02)`) and follows the pointer freely through `transform`, one to one. Until the drop its own cell stays as it was and the layout state is not written: a card that takes the snapped cell and keeps its `transform` runs ahead of the pointer by the same distance again, and a state write on every move re-renders every card. A placeholder shows the grid rectangle where the card will land (the pointer position snapped to cells); cards in the way move aside and the others float up, with a FLIP `transform` of 150–200ms, while the pointer is still down, not only on drop. Near the top or bottom edge of the viewport the page scrolls. `pointerup` settles the card into the placeholder with the same timing, commits and persists. Escape cancels and returns every card to where it was.
- **Keyboard**: on the focused handle, Space or Enter picks the card up; arrow keys move it one cell in any direction (cards in the way move as with the pointer); Space or Enter drops it; Escape cancels. The card menu also offers Move up, down, left and right.
- **Announcements**: a polite live region says where the card went ("Open orders moved to column 7, row 4").
- **Building it**: in a React app, build the grid with `react-grid-layout`, also when the drag comes only from this reference's default; it installs without a further question (`library-selection.md` §1.2). It brings what a hand-built grid most often gets wrong: a card that tracks the pointer one to one, the placeholder, collisions, compaction and the other cards' animation. A library the user names is used instead. Build the grid by hand, with Pointer Events and pointer capture, only when the user rules out a new dependency or no such library fits the stack; any other grid-layout package goes through the gate.

---

## 4. Resize, Expand, Close

- **Free resize**: handles on the right edge, the bottom edge and the bottom-right corner change `w` and `h` cell by cell while dragging, with the same collision rule as a drop. The card menu offers shortcuts (Full, Half, Third width) on top, not instead.
- **Tables inside**: a card that holds a table snaps its height so the table shows whole rows (`data-dense-operate.md`).
- **Minimum size**: the card header with its title and all its buttons stays on one line, and a table card shows its header row and at least three rows: measure it, do not hard-code it.
- **Handle semantics**: each resize handle is a `role="separator"` with `aria-orientation`, `aria-valuenow`/`aria-valuemin`/`aria-valuemax` and `tabIndex="0"`. On the focused card handle, Shift with an arrow key changes `w` or `h` by one cell.
- **Expand** opens the card in a full-view overlay (`overlays-drawer-and-modal.md` §1), not by filling the grid: a modal `<dialog>` inset about 24px from the viewport edges (full screen below 768px), with the same content, controls and state (sort, filters, column widths, scroll position). Escape or the collapse button closes it and returns focus to the expand button. The grid underneath does not change, and the open card is in the URL (`?expand=<card>`), so a copied link opens it in a new tab, and Back closes it when the page opened it; closing follows `overlays-drawer-and-modal.md` §2 and never leaves the app.
- **Close** removes the card from the grid and keeps its settings; Customize Layout lists every card with a switch to bring it back, placed at the first free spot.

---

## 5. Adapt to the Viewport

- **Breakpoints**: for example 12 columns from 1200px, 6 columns from 768px, 1 column below. Each breakpoint has its own layout.
- **Derived until edited**: a breakpoint without its own saved layout derives one from the next wider layout: scale `x` and `w` to its column count, clamp `w` to the minimum, then place cards in `y`, `x` order and resolve collisions. Below 768px every card is full width, stacked in that order.
- **Edited stays edited**: when the user moves or resizes a card at a breakpoint, save that breakpoint's layout separately; the other breakpoints keep theirs.
- **On touch**: drag starts after a long press (about 300ms) on the header, so the page still scrolls; the move items in the card menu stay available.
- **No overlap and no page-level horizontal scroll** at any width; a wide table scrolls inside its own card.

---

## 6. Keep and Reset

- **What persists**: each card's rectangle per breakpoint and closed cards, per user and per page.
- **Where**: in a product, in the user's preferences on the server, with a copy in `localStorage` that the first frame draws from; on a machine with no copy yet, the default layout shows first and the saved one replaces it once, when it arrives, unless the user has already changed the layout: then the user's layout stands and is the one saved. In a prototype or without a backend, in `localStorage` only. The key is versioned, such as `<app>:<page>:layout:v<schema>`. On load, drop unknown cards, place new ones at the first free spot, resolve any overlap, and fall back to the default when the stored value does not parse.
- **When to write**: on drop, on resize end and on menu changes, not on every pointer move.
- **While it loads**: the grid draws every open card at its saved place and size at once (the default layout when nothing is saved), before the cards' definitions or data arrive. Each card's frame and header are real; a title not known yet is a bar of a title's width; the body is the skeleton of its own content and fills the body's width and height at any card size (for a table, `data-dense-operate.md` §3, also when its columns are not known yet). The page never shows one placeholder in place of the grid.
- **Reset layout** restores the default for every breakpoint, with Undo in a toast.

---

## 7. Jobs to Run in the Section 6 Review

Run all of them in the browser. Make each drag with real pointer input (with `ego-browser`: `page.cdp` and `Input.dispatchMouseEvent`, as `mousePressed`, several `mouseMoved`, then `mouseReleased`); the keyboard job below does not stand in for a drag job:

- Drag a short card under another card that sits beside a tall card: it lands there, and no card overlaps.
- Drag a card by its grip onto a spot taken by another, and take a screenshot before releasing: the card follows the pointer, the other card has already moved aside, animated, and the placeholder shows the landing cells. After the drop, the card sits in new cells and no card has empty space above it. Do it again starting on the header text. Escape during a drag puts everything back.
- Drag the top card down past the middle of the card below it: the lower card moves up, and the dragged card lands under it.
- Move a card one cell at a time with the keyboard only, and read in the live region where it went; Tab order follows the new visual order.
- Resize a card from its corner to an odd size (for example 5 columns by 7 rows); shrink it to its minimum: the header stays whole.
- Narrow the window to 1024px and to 393px: cards reflow without overlap and the page does not scroll sideways; change the layout there, widen again: the desktop layout is unchanged.
- Expand a card: it opens in an overlay above the unchanged grid, with the same sort, filters and scroll; Escape returns focus to its expand button; Back closes it.
- Reload: every breakpoint keeps its layout. Reset layout brings back the default.
- Scroll to the end of the page: no fixed bar covers the last card.
