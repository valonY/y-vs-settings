# Default SPA Stack and Architecture (New Web Apps)

This reference sets the stack and the structure of a new single-page app, built after the user approves its static preview (`static-preview.md`). It is a default: the user's request, the project's `AGENTS.md` or architecture documents, and an existing codebase override it. Brief line 1 names the stack in use, the choices this reference leaves open, and any change with its reason.

---

## 1. Stack

| Concern | Package |
| :--- | :--- |
| Build and dev server | `vite` 8 or later, with `@vitejs/plugin-react` |
| UI | `react`, `react-dom` |
| Language | `typescript` 7 or later, `strict: true`; type-check with `tsc --noEmit` |
| Routing and URL state | `@tanstack/react-router` with `@tanstack/router-plugin` (file-based routes, typed search params) |
| Server state | `@tanstack/react-query` |
| Client state | `jotai` or `zustand`: one of them per project, named on Brief line 1, never both |
| Styling | `tailwindcss` 4 or later with `@tailwindcss/vite`; cascade rules in `surfaces-and-materials.md` |
| Components | `shadcn` CLI on that Tailwind setup, plus the packages the CLI adds; restyle the generated source per `library-selection.md` §3 |
| Forms | `react-hook-form` |
| Motion | `motion` (`motion/react`), with the root inside `<MotionConfig reducedMotion="user">` |
| Shader effects | `shaders` (`shaders/react`), only on Persuade or Experience surfaces, with the guardrails in `library-selection.md` §4 |
| Lint and format | `oxlint`, `oxfmt` |

- **Versions**: install each package at its npm `latest` dist-tag. Never use a prerelease tag or version (`alpha`, `beta`, `rc`, `next`, `canary`, or a version with a `-` suffix). Check with `npm view <package> dist-tags` before installing. If `latest` is below a minimum in the table, stop and report it. `oxfmt` is the one exception the user chose: install its `latest` even while its project still calls it beta (a 0.x version).
- **Dependency gate**: this table names these packages for the gate in `library-selection.md` §1, so a new SPA installs them without asking again. Any other package still goes through the gate.

---

## 2. Folders

```text
src/
  main.tsx               creates the QueryClient and the router, and mounts the app
  routes/                TanStack Router file routes: read params and compose features
  features/<feature>/    one folder per product area (for example orders, workspace)
    components/          React components of this feature
    api.ts               fetch functions, query-key factory, query and mutation hooks
    state.ts             this feature's client state (Jotai atoms or a Zustand store), when it has any
    types.ts             this feature's types
    index.ts             the only file other folders import from this feature
  components/ui/         shadcn components (generated, then restyled)
  components/            shared app components: shell, menus, empty and error states
  lib/                   API client, formatting, small pure helpers
  mocks/                 sample data while there is no backend
```

---

## 3. Rules

- **Dependency direction**: `routes` import `features`; `features` import `components/ui`, `components` and `lib`. A feature imports another feature only through its `index.ts`. `components/ui`, `components` and `lib` import no feature. Route files hold no fetch code and no business logic.
- **One home per kind of state**:

| State | Home |
| :--- | :--- |
| Server data: lists, records, counts | TanStack Query; never copied into Jotai, Zustand or `useState` |
| What a link must reproduce: filters, sort, page, selected record, open drawer, expanded card | Route search params, checked in `validateSearch` |
| UI settings the user keeps: layout, columns, saved views, theme | Jotai or Zustand, persisted as `data-dense-operate.md` and `workspace-layout.md` §6 say |
| One component's passing state | `useState` or `useReducer` |
| Form fields, validation and unsaved changes | React Hook Form |

- **Data access**: components call their feature's hooks, never `fetch`. Query keys come from one factory per feature (for example `orderKeys.list(filters)`). Mutations update optimistically, roll back on error, and offer Undo where `overlays-drawer-and-modal.md` §1 prefers it.
- **Without a backend**: the fetch functions in `api.ts` read `mocks/` after a short delay, so loading, empty and error states are real. Moving to the real API changes only `api.ts`.
- **Loading and errors**: each route has a `pendingComponent` and an `errorComponent`; a query's error and empty states render where its data would be.
- **Code splitting**: routes split automatically (the router plugin's `autoCodeSplitting`); heavy parts such as shaders and charts load lazily.
- **Scroll areas**: every scroll container the app creates (a table panel, a list, a drawer or sheet body, a menu, the sidebar) is a shadcn `ScrollArea` (`components/ui/scroll-area`), so scrollbars look the same on every platform. Native scrollbars return only where the user's request asks for them. The document's own scroll stays native, and so do native controls such as `<textarea>`. The viewport stays keyboard-scrollable as `states-accessibility-and-detox.md` §2 says: `tabIndex="0"` and an `aria-label` when it holds no focusable element. Its bars lie over the content; a table gives them room as `data-dense-operate.md` §2 says.
- **Types**: no `any`; data from outside the app (API responses, search params, `localStorage`) is checked where it enters.

---

## 4. From Preview to SPA

- The approved preview is the reference: keep its Reference Inventory, action map, states and behaviours. A change from it needs the user's OK.
- The preview's sample data moves to `mocks/` with the same shape. Its Preview state menu is not carried over.

---

## 5. Checks

`tsc --noEmit`, `oxlint`, `oxfmt --check` and `vite build` pass. Then run the static audit (`SKILL.md` Section 5) on the changed files and the runtime check (Section 6) on the dev server URL.
