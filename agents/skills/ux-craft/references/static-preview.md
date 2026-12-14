# Static HTML Preview (Before the SPA)

For a new Web app or page, Build mode first delivers a preview: one HTML file that opens with a double-click and shows the proposed UX working on sample data. The user tries it and approves or changes it before the SPA is built (`spa-architecture.md`). Skip the preview when the user asks to skip it, when the work changes an existing UI (Polish), and for native targets. When the user asks only for the preview, it is the whole deliverable.

---

## 1. The File

- **One file**: a single `.html` file with its CSS in `<style>` and its code in classic `<script>` elements. No `type="module"`, no `import`, no CDN, no network fonts and no `fetch`: browsers block module scripts and `fetch` on `file://`, and the preview must work offline from a double-click.
- **Assets**: icons are inline SVG; fonts follow the offline single-file font policy in `visual-hierarchy-and-layout.md`; images, when the design needs them, are inline SVG or small data URIs.
- **Sample data**: inline, in the shape the real API will have (field names, formats, realistic lengths), with enough rows to scroll and filter. Sensitive values are replaced as the Reference Inventory rule in `SKILL.md` says.
- **Code**: plain JavaScript, one named class per concern (table, workspace, drawer, store), following the abstraction rules of the global `AGENTS.md`, so the SPA can follow the same split. Settings the SPA will keep (layout, columns, views, theme) persist in `localStorage` under a versioned key.
- **Where**: the folder the user names, else the working directory, as `<page>-preview.html`. Report its absolute path.

---

## 2. What Must Work

- **Every action on the action map** does on the sample data what it will do in the SPA: it opens its drawer, modal, menu or overlay, and it filters, sorts, creates, edits, or deletes with Undo. There are no dead buttons. An action that needs a real system (an upload, a sign-in, an external service) shows the UI it leads to, then a toast that says the step is simulated.
- **The behaviours of every reference the page uses**: for example, workspace drag, resize and expand, column choose and resize, saved views, overlays, keyboard paths, focus handling and reduced motion.
- **Motion** as Brief line 4 states it, with CSS transitions and the Web Animations API; no library.
- **Viewports**: the layout at desktop width, at 1024px and at 393px.
- **States**: every state on Brief line 5 can be seen. A floating button labelled "Preview" in a bottom corner, outside the product's own chrome, opens a menu that switches the page into each state (for example empty, loading, error, long text, no permission). The choice is written to the location hash (`#state=empty`), so a link opens that state. The button is a review control, not part of the product, and the SPA does not carry it.

---

## 3. Checks and Approval

- Run the static audit (`SKILL.md` Section 5) on the HTML file and the runtime check (Section 6) on its `file://` URL. If the browser tool refuses `file://`, serve the folder locally for the check only.
- Report the path and a short list of what to try. Ask the user to approve the preview or say what to change; change it and ask again. With no one to ask, stop after the preview and report it.
- Build the SPA only after approval. The approved preview is then the SPA's reference: its Reference Inventory, action map, states and behaviours carry over (`spa-architecture.md` §4).

---

## 4. Jobs to Run in the Section 6 Review

- Open the file from disk with the network off: everything renders, and no request leaves the page.
- Press every visible action and every menu item: each one responds, and none is dead.
- Switch every state in the Preview menu; reload with that hash: the same state opens.
- Change the layout or a view setting, then reload: it is kept.
