# Overlays: Drawer by Default, Modal Only to Interrupt

An overlay takes the user away from the page they were working on. Choose the lightest surface that does the job: a branch task opens in a right-side drawer that keeps the page in view, and a centred modal is reserved for the few moments that must stop the user. This split is a rule of this skill, not a visual default, and it applies on existing design systems too (built from their own drawer and dialog components). Sizes and timings below are defaults; the accessibility rules stated as must or never stay binding. Sources: Carbon (create flows, modal), Fluent 2 (inline and overlay drawers), Oracle Alta (drawer type, closing and modality as separate choices), GitLab, VA and CMS drawer focus rules, the WAI-ARIA dialog pattern and the HTML `<dialog>` element.

---

## 1. Choose the Surface

| The task | Surface |
| :--- | :--- |
| Create or edit with more than two fields; a record's details or preview; advanced filters; properties, settings or configuration of something on the page | **Drawer** from the right (Section 2) |
| Confirm a high-risk action (delete, overwrite, an irreversible or bulk change); a warning that must block (session expired, permission revoked, a conflicting edit); a micro-task with one or two fields (rename, quick share) | **Modal**, centred (Section 3) |
| Look at one card or panel larger (a table, a chart, a log) | **Full-view overlay**: a modal `<dialog>` inset about 24px, with the same content, controls and state (`workspace-layout.md` §4); never an in-grid maximize that reflows the other cards |
| Change one value already shown on the page (a cell, a status, a title) | Inline edit or an anchored popover, no overlay |
| Pick from a short list, open a menu, show a hint | Popover or menu anchored to its trigger |
| A primary or long task: several steps or sections, more than about two screens of fields, work people spend minutes on or want to bookmark | **Full page** (its own route); a drawer that keeps growing becomes a page |
| Report a result, offer Undo | Toast (Section 4); never a decision the user must make |

- **Never**: a modal for a form with more than two fields, for details or for filters; a drawer for a confirmation or a blocking warning; a modal or drawer opened when the page loads without a user action.
- **Stacking**: one overlay at a time. The only stacks allowed are a confirmation modal above a drawer (discard changes, delete this record) and the app's maintenance dialog above whatever is open (`spa-architecture.md` §3, Errors). Never a modal over a modal or a drawer over a drawer; a drawer that needs a sub-task replaces its own content and offers Back. In a full-view overlay, a record's details open as a side pane inside the same dialog, beside the list, not as a drawer above it (below 768px the pane replaces the list and offers Back); Escape closes the pane first, then the overlay.
- **Prefer Undo to a confirmation**: an action that can be undone runs at once with Undo in a toast; confirm only what cannot be undone.

---

## 2. Drawer

### 2.1 Modal or non-modal

Whether the page behind stays usable is a separate choice from the drawer itself:

| Drawer use | Behaviour |
| :--- | :--- |
| **Preview or inspect** a selected record (mostly reading) | **Non-modal**: no scrim, the page stays usable. Selecting another row swaps the drawer's content; the selected row stays highlighted and visible beside the drawer; Previous/Next in the header and the arrow keys move between records without closing |
| **Create or edit** (a form) | **Modal**: scrim, the page behind is inert, focus stays in the drawer until it closes, so a half-filled form is not lost by a stray click |
| **Filters** | Non-modal when results update as filters change, with the live count in the footer; modal with Apply when applying is slow or costly |
| **Long-lived panel** on wide screens (inspector, properties beside a canvas or table) | **Inline**: the page narrows to make room instead of being covered; the user can resize it and it stays open across navigation |

### 2.2 Anatomy

- **Sticky header**: a title that names the object ("Edit order ORD-1042", "New view"), an optional status or subtitle, Previous/Next for records, and a close button with an accessible name ("Close"). It never scrolls away.
- **Body**: the only part that scrolls (`overflow-y: auto; overscroll-behavior: contain`), with the content's own padding; group long forms under headings rather than nesting cards.
- **Sticky footer**: present only when there are actions. The primary action and Cancel sit together at the end; a destructive action sits apart at the start or in the header's menu. Saving shows its progress on the button and keeps its label (`states-accessibility-and-detox.md` §4); batch work may offer "Save and next". A read-only preview has no footer.
- **Layout**: a flex column, header and footer `flex: none`, body `flex: 1; min-height: 0`, so only the body scrolls at any height.

### 2.3 Size and placement

- **Width** follows the content: about 400–480px for a form, 560–720px for a detail view, never more than about 60% of the viewport on desktop, so the page stays in view. A drawer's body never scrolls sideways: its content is laid out for the drawer's width. A list to pick from shows one record per row, the name with its secondary fields under it and the row's action at the trailing edge; a table that needs more columns than the drawer holds opens in the full-view overlay or on a page (Section 1). Full height, anchored to the right edge (the left edge in right-to-left layouts).
- **Resizable** detail and inspector drawers have a left-edge `role="separator"` handle with a keyboard alternative and a measured minimum width, and the chosen width persists.
- **Below 768px** a drawer becomes a full-screen sheet: the close control turns into Back, the footer stays above the on-screen keyboard and the safe area (`interactive-widget=resizes-content`, `env(safe-area-inset-bottom)`).
- **Fixed bars**: the drawer sits above a fixed dock or bottom bar, and toasts sit above the drawer.

### 2.4 Opening, closing and focus

- **Open**: move focus to the drawer's title (or the first field of a create form). For a modal drawer, use `<dialog>` with `showModal()`: the page behind becomes inert, `::backdrop` draws the scrim and Escape sends a `cancel` event. A non-modal drawer is an `<aside>` (or a `<dialog>` opened with `show()`) labelled by its title, with no focus trap.
- **Close** with the close button, Escape, and, for a modal drawer with no unsaved changes, a click on the scrim. Return focus to the element that opened it (the row, the button).
- **Unsaved changes**: a modal drawer with a changed form asks before it closes by Escape, scrim click, the close button or navigation ("Discard changes?" with "Keep editing" as the default), or keeps a draft the user gets back. Handle the dialog's `cancel` event for Escape; set `closedby="closerequest"` so the scrim does not close it silently. An unchanged form closes at once.
- **URL**: the open record or drawer is part of the URL (`?order=ORD-1042`), so a copied link opens it in a new tab, and Back closes it when the page opened it (`data-dense-operate.md` §4). Closing returns to the URL without it: `history.back()` only while the current history entry is the one that opening the drawer created (mark it in `history.state` when you push it; Previous/Next keeps the mark when it replaces the entry). When the drawer came from a link, or the user has changed the view since (a sort or a filter pushed a newer entry beside a non-modal drawer), remove the param from the current URL with `history.replaceState`. So closing never leaves the app and never undoes another change. Previous/Next replaces the current entry, so Back never steps through the records viewed (`data-dense-operate.md` §4).
- **Motion**: slide in from the right with `transform: translateX(100%)` to `0` in about 200–250ms with ease-out, close a little faster, fade the scrim. Under reduced motion, fade only. Prevent layout shift when the page stops scrolling (`scrollbar-gutter: stable`).

---

## 3. Modal

### 3.1 Confirmations

- **Title**: a question that names the action, the object and the count ("Delete 3 orders?").
- **Body**: the consequence in plain words: what is lost, what else goes with it, and that it cannot be undone.
- **Buttons**: verb plus object for the action ("Delete orders"), styled as destructive, and "Cancel". Initial focus goes to Cancel, so Enter or a reflex press does not destroy anything; Escape cancels.
- **Very high risk** (deleting a workspace, an account or a large irreversible batch): the user types the object's name to enable the action.

### 3.2 Blocking warnings

- Say what happened and the way forward ("Your session expired. Sign in again to keep working; your changes are saved.").
- Only explicit buttons close it: `closedby="none"`, no scrim click and no Escape when ignoring it would lose work or break the page.

### 3.3 Micro-tasks (one or two fields)

- A small modal (about 400–480px wide) with its field focused, and for a rename, the current name selected.
- Enter submits, Escape cancels, errors show inline under the field; success closes the modal and shows the result in place, with a toast only when the result is not visible.

### 3.4 Every modal

- Native `<dialog>` with `showModal()`, `aria-labelledby` on its title, and focus returned to the trigger on close.
- Its height stops at the viewport with a margin; a long body scrolls inside, with the buttons kept in view.
- At 393px wide, the modal keeps side margins (or becomes a bottom sheet) and stacks its buttons full width, primary on top.

---

## 4. Toast

A toast reports what happened and offers at most one way back (Undo) or one next step; it never asks for a decision (Section 1).

- **Place it by what it reports.** A toast about a change made on the page alone, with no request behind it (a card closed, the layout reset, text copied), shows at the bottom centre, near the hand that made the change. A toast about a request or a step of a multi-step flow (saved, submitted, published, deleted, approved, an error from the server, the next item to review) shows at the top centre, just under the sticky app bar: the bottom of the screen is where a drawer footer, a fixed bar or a short window hides it. Its top offset follows the app bar's height at every breakpoint (one CSS variable that a media query changes when the bar takes two rows), so a toast never covers the bar. With sonner: `position="top-center"` on the Toaster with `offset={{ top: "calc(var(--appbar-h) + 12px)" }}` and a `mobileOffset` to match, and one shared option object (`{ position: "bottom-center" }`) on every page-only toast, Undo toasts included.
- **Dark fill, in both themes.** A toast uses an inverse fill with light text (the tooltip's surface), also in the light theme: a white toast with dark text reads as part of the page. It has no border; the fill and its shadow set it apart. Colours on it are made for the dark fill: status icons and the action's tone get their own lighter tokens (for example `--inverse-success`, `--inverse-brand`), at 3:1 for icons and 4.5:1 for text, the description included (sonner's light theme sets a dark description colour, so run it with `theme="dark"` or override that colour).
- **Countdown on a toast with an action.** A toast with an action (Undo, Open next) stays one fixed time (about 6s, one shared constant passed as each such toast's duration) and shows it: a 3px bar in the inverse brand tone along its bottom edge shrinks from full width to nothing, right to left, over that time, and pauses while the toasts are hovered, as the toast's own timer does. When an update adds the action to a toast that is already up, the bar starts then, as the timer restarts. A toast without an action has no bar: nothing is lost when it goes, and moving bars on a stack are noise. Draw the bar only under `prefers-reduced-motion: no-preference`: sonner turns every toast animation off with `!important` when motion is reduced, and a bar drawn as an animated background then fills the whole toast.

---

## 5. Jobs to Run in the Section 6 Review

Run all of them in the browser for every overlay the page has:

- Open a record's details from a table row: the row stays visible and highlighted; move to the next record without closing; Escape closes and focus returns to the row.
- Open an edit drawer, scroll a long form: the header and footer stay in place and only the body scrolls. No drawer scrolls sideways, and each row's action in a drawer's list is in view. Change a field and press Escape, then click the scrim: each time you are asked before your change is lost.
- Tab through a modal drawer or modal: focus never reaches the page behind.
- Open a drawer from the page and press Back: it closes. Copy an open drawer's URL into a new tab: the same drawer opens, and its close button closes it without leaving the page.
- Start a delete: the confirmation names the object and the count, focus starts on Cancel, and Escape cancels.
- At 393px: a drawer fills the screen and its footer stays above the keyboard; a modal fits with its buttons stacked.
- Close a card or copy a value, then save a record: the first toast shows at the bottom centre, the second at the top centre under the app bar, both on the dark fill. On a toast with Undo the bar runs out as the toast leaves and stops while hovered; with reduced motion on, the toast shows no bar and its fill stays dark.
- List every overlay on the page with the task it serves; any modal holding more than two fields, details or filters (a full-view overlay with its detail pane is not one), and any stacked overlay other than a confirmation above a drawer or the maintenance dialog, is a finding.
