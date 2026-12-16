# Workspace Layout: Cards the User Places Freely

This reference covers pages built from cards or panels that people work in over time: dashboards, consoles, monitoring workspaces, admin home pages, and equally a record's detail page or a form made of several cards. On such a page the content belongs to the user, so the user puts each card where they want it in two dimensions, at the size they want, and the page keeps that arrangement. Swapping cards in a fixed order or toggling Full/Half widths is not enough: that is a list, not a free layout. It should feel like GridStack: grab a card by its header, the other cards make room and float up while you drag, and the card settles where the placeholder shows. The tables inside the cards follow `data-dense-operate.md`.

On an Operate surface (Brief line 1) the capabilities in Section 1 are the default for every page with two or more working cards, not only the home page. On a Read, Persuade or Experience surface they apply only when the user's request asks for them: cards there stay where the layout puts them. Drop one only when Brief line 2 says why, page by page; "it is a form" or "it is a detail page" is not a reason. A page that drops free placement still keeps Fold on every card and Expand on each card that holds a table, a record's details, a diagram or a long form, and is not locked to the viewport's height (`visual-hierarchy-and-layout.md` §7). The visual values are defaults: the user's request, the brand, a Reference Inventory or an existing design system overrides them. The accessibility rules stated as must or never stay binding.

---

## 1. Baseline Capabilities

| Capability | What the user can do |
| :--- | :--- |
| Free placement | Drag a card by its header to any cell of the grid, beside, above or below any other card, and do the same with the keyboard |
| Free resize | Drag a card's edges or corner to any width in grid columns and any height in grid rows |
| Fold | Fold a card to its header line and open it again; the cards below move up |
| Expand | Open one card in a full-view overlay above the grid, and close it again; the grid does not change |
| Close and restore | Close a card; bring it back from the card count in the app bar |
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
- **Pointer**: `pointerdown` on the handle calls `setPointerCapture`; after a 4px move threshold the drag starts. The card lifts (raised shadow, `scale(1.02)`) and follows the pointer freely through `transform`, one to one. Until the drop its own cell stays as it was and the layout state is not written: a card that takes the snapped cell and keeps its `transform` runs ahead of the pointer by the same distance again, and a state write on every move re-renders every card. A placeholder shows the grid rectangle where the card will land (the pointer position snapped to cells). It is a fill of the brand colour at 20% opacity with the card's radius: it has to read at a glance beside full cards, so never make it fainter. Cards in the way move aside and the others float up, with a FLIP `transform` of 150–200ms, while the pointer is still down, not only on drop. Near the top or bottom edge of the viewport the page scrolls. `pointerup` settles the card into the placeholder with the same timing, commits and persists. Escape cancels and returns every card to where it was.
- **Keyboard**: on the focused handle, Space or Enter picks the card up; arrow keys move it one cell in any direction (cards in the way move as with the pointer); Space or Enter drops it; Escape cancels.
- **Announcements**: a polite live region says where the card went ("Open orders moved to column 7, row 4").
- **Building it**: in a React app, build the grid with `react-grid-layout`, also when the drag comes only from this reference's default; it installs without a further question (`library-selection.md` §1.2). It brings what a hand-built grid most often gets wrong: a card that tracks the pointer one to one, the placeholder, collisions, compaction and the other cards' animation. Its default placeholder is red at 20% opacity, which reads as an error: restyle it as the Pointer rule above says, and import the library's stylesheet into a cascade layer, or the restyle loses to it (`surfaces-and-materials.md` §3.1). Do not set `isBounded`: in version 2 it also limits a card's height by where the card sits, so a card low on a long page drops to one row as soon as the user resizes it, and cannot be made taller again. A library the user names is used instead. Build the grid by hand, with Pointer Events and pointer capture, only when the user rules out a new dependency or no such library fits the stack; any other grid-layout package goes through the gate.

---

## 4. Resize, Fold, Expand, Close

- **Free resize**: handles on the right edge, the bottom edge and the bottom-right corner change `w` and `h` cell by cell while dragging, with the same collision rule as a drop and the same placeholder for the cells the card will take.
- **Tables inside**: a card that holds a table snaps its height so the table shows whole rows (`data-dense-operate.md`).
- **Minimum size**: no card can be made smaller than its header plus a usable body. The header keeps its title and all its buttons on one line; under it a table card shows its header row and at least three rows, and any other card about three lines of its content. Measure these, do not hard-code them, and give them to the grid as each card's minimum width and height (`minW`, `minH`): without them a card shrinks to one grid row, shorter than its own header. The handles and the keyboard both stop at this minimum; only Fold reduces a card to its header.
- **Handle semantics**: each resize handle is a `role="separator"` with `aria-orientation`, `aria-valuenow`/`aria-valuemin`/`aria-valuemax` and `tabIndex="0"`. On the focused card handle, Shift with an arrow key changes `w` or `h` by one cell.
- **Fold** hides the card's body and leaves its header line: where screen space is short, the user decides which cards take room. A chevron button in the header, after the grip and before the title, toggles it; the header itself starts a drag, so the header is not the toggle. The button is a disclosure (`states-accessibility-and-detox.md` §1) named "Fold <card>" or "Unfold <card>", and it sits beside the card's heading or inside it: a heading inside a button loses its heading role. "Expand" names the overlay only. The folded card takes only the header's rows in the grid, so the cards below move up, and unfolding gives back the height it had (with `react-grid-layout`, set the item's `h` and keep the former one). A folded card has no body to size: while it is folded its handles change its width only, and no resize or drag stores the folded height as the card's size. Unfolding always shows the body, at the former height and never under the card's minimum size; a card that opens to its header alone looks empty or broken. The folded header still says what is inside (the row count, or how many fields the user has filled, leaving out values the form set itself) and keeps Expand and Close. The height changes in 200ms at most, in one step under reduced motion. A card starts folded only when the default layout says so (a block of optional fields), and a folded card opens by itself when a field in it has an error, with focus on that field.
- **Expand** opens the card in a full-view overlay (`overlays-drawer-and-modal.md` §1), not by filling the grid: a modal `<dialog>` inset about 24px from the viewport edges on every side (full screen below 768px), at that size whatever the card holds and never shrunk to the content's height, with the same content, controls and state (sort, filters, column widths, scroll position). The Expand button is in the card header in every state of the card, empty and loading included, so the header does not change as data arrives. Escape or the collapse button closes it and returns focus to the expand button. The grid underneath does not change, and the open card is in the URL (`?expand=<card>`), so a copied link opens it in a new tab, and Back closes it when the page opened it; closing follows `overlays-drawer-and-modal.md` §2 and never leaves the app.
- **Header controls**: the header ends with Expand and then Close, each an icon button named after the card ("Expand Open orders", "Close Open orders") with a tooltip that names the action ("Expand", "Close"), as every icon-only action on the header has (`visual-hierarchy-and-layout.md` §7). Before them, with the card's other actions, come its rare business actions on what it shows (edit or duplicate the order, export its rows, delete it), counting only those the record's state allows: an action the state rules out is left out, not listed disabled. One such action is a button: an icon button with a tooltip and an accessible name, or a short text button when no icon says it. Two or more go in a "⋯" menu, which holds only those. A menu of one item is a button in disguise and costs a click. A step of a main job stays a visible button (`visual-hierarchy-and-layout.md` §7). No menu holds what the card already does directly: Move, Width, Fold, Expand or Close.
- **Close** removes the card from the grid and keeps its settings. A toast says the card closed, offers Undo, and names where it comes back: the card count in the app bar (`visual-hierarchy-and-layout.md` §7), which now reads one fewer ("7/8"). Its menu lists the cards of the workspace on screen, a record's detail page included, under a label that says so ("Cards on this page"), each with a switch and its count; switching a card on places it at the first free spot. That menu also holds create or import a card and Reset layout. The page has no toolbar and no row of chips above its cards (`visual-hierarchy-and-layout.md` §7).

---

## 5. Adapt to the Viewport

- **Breakpoints**: for example 12 columns from 1200px, 6 columns from 768px, 1 column below. Each breakpoint has its own layout.
- **Derived until edited**: a breakpoint without its own saved layout derives one from the next wider layout: scale `x` and `w` to its column count, clamp `w` to the minimum, then place cards in `y`, `x` order and resolve collisions. Below 768px every card is full width, stacked in that order.
- **Edited stays edited**: when the user moves or resizes a card at a breakpoint, save that breakpoint's layout separately; the other breakpoints keep theirs.
- **On touch**: drag starts after a long press (about 300ms) on the header, so the page still scrolls.
- **No overlap and no page-level horizontal scroll** at any width; a wide table scrolls inside its own card.

---

## 6. Keep and Reset

- **What persists**: each card's rectangle per breakpoint, folded cards and closed cards, per user and per page.
- **Where**: in a product, in the user's preferences on the server, with a copy in `localStorage` that the first frame draws from; on a machine with no copy yet, the default layout shows first and the saved one replaces it once, when it arrives, unless the user has already changed the layout: then the user's layout stands and is the one saved. In a prototype or without a backend, in `localStorage` only. The key is versioned, such as `<app>:<page>:layout:v<schema>`. On load, drop unknown cards, place new ones at the first free spot, resolve any overlap, and fall back to the default when the stored value does not parse.
- **When to write**: on drop, on resize end and on menu changes, not on every pointer move.
- **While it loads**: the grid draws every open card at its saved place and size at once (the default layout when nothing is saved), before the cards' definitions or data arrive. Each card's frame and header are real; a title not known yet is a bar of a title's width; the body is the skeleton of its own content and fills the body's width and height at any card size (for a table, `data-dense-operate.md` §3, also when its columns are not known yet). The page never shows one placeholder in place of the grid.
- **Reset layout**, in the card count's menu, restores the default for every breakpoint, with Undo in a toast.

---

## 7. Jobs to Run in the Section 6 Review

Run all of them in the browser. Make each drag with real pointer input (with `ego-browser`: `page.cdp` and `Input.dispatchMouseEvent`, as `mousePressed`, several `mouseMoved`, then `mouseReleased`); the keyboard job below does not stand in for a drag job:

- Drag a short card under another card that sits beside a tall card: it lands there, and no card overlaps.
- Drag a card by its grip onto a spot taken by another, and take a screenshot before releasing: the card follows the pointer, the other card has already moved aside, animated, and the placeholder shows the landing cells in the brand tint, not in the library's red. After the drop, the card sits in new cells and no card has empty space above it. Do it again starting on the header text. Escape during a drag puts everything back.
- Drag the top card down past the middle of the card below it: the lower card moves up, and the dragged card lands under it.
- Move a card one cell at a time with the keyboard only, and read in the live region where it went; Tab order follows the new visual order.
- Resize a card from its corner to an odd size (for example 5 columns by 7 rows); shrink it to its minimum: the header stays whole and part of the body still shows; then make it taller again. Repeat on the lowest card of the page.
- Narrow the window to 1024px and to 393px: cards reflow without overlap and the page does not scroll sideways; change the layout there, widen again: the desktop layout is unchanged.
- Fold a card: only its header line stays, with its count, and the cards below move up. Unfold it: it has its former height. Fold it again, drag its corner down and then up as far as it goes, and unfold: the body shows. Reload a folded card: it is still folded. Submit a form with an error in a folded card: the card opens with focus on the field.
- Expand a card: it opens in an overlay above the unchanged grid, with the same sort, filters and scroll; Escape returns focus to its expand button; Back closes it.
- Close a card on every workspace page, a record's detail page included: the toast offers Undo and names the card count, which drops by one; bring the card back from its menu.
- Hover and then focus every icon-only button on a card header, the full-view overlay's included: each shows its tooltip.
- Open the actions of every card: a card with one business action shows it as a button, a "⋯" holds two or more, and no item sits disabled because of the record's state.
- Reload: every breakpoint keeps its layout. Reset layout brings back the default.
- Scroll to the end of the page: no fixed bar covers the last card.
