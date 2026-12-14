# Default SPA Stack and Architecture (New Web Apps)

This reference sets the stack and the structure of a new single-page app, built after the user approves its static preview (`static-preview.md`). It is a default: the user's request, the project's `AGENTS.md` or architecture documents, and an existing codebase override it. Brief line 1 names the tier, the stack in use, the choices this reference leaves open, and any change with its reason.

---

## Tiers: Lite and Pro

One question decides the tier: does the app have more than one page?

| Tier | When | What it gets |
| :--- | :--- | :--- |
| **Lite** | One view: a tool, a form, a single dashboard. Tabs and panels inside the view are state, not pages | The base of the stack and the folders the view fills. A package or a folder joins when the view needs it |
| **Pro** | Pages with their own URLs, or a request that says the app will grow them | Everything in Sections 1 to 5 |

Sections 1 to 5 describe Pro. Lite differs in these points only; every other rule holds in both:

- **No router**: no `@tanstack/react-router`, and no `routes/`, `pages/` or `layouts/`. `App.tsx`, beside `index.tsx`, is the view, and the kind folders a page would own (`components`, `hooks`, `utils` and the rest) sit at the root. The rules for route files, loaders, `pendingComponent`, route changes and route code splitting do not apply; each region still shows its own loading, empty and error state.
- **URL state without a router**: what a link must reproduce stays in the query string. `AppRuntime` reads and writes it through the History API (`URLSearchParams`, `pushState` or `replaceState`, `popstate`), checks it where it enters, and is the only module that touches `history` and `location`.
- **Packages when used**: the Lite column of the stack table. A row marked "when used" installs without a question once the view needs it; a row marked "on request" installs only when the user's request names it.
- **Copy**: no i18n unless the request asks for it, so copy stays in the components (§3, Copy through keys).
- **Tests**: no test runner unless the request asks for tests; once it does, §2 says where they go.
- **Growing into Pro**: Lite's folders are a subset of Pro's. Add the router, move `App.tsx` into `pages/<Page>/`, add `routes/` and `layouts/`; nothing else moves.

---

## 1. Stack

| Concern | Package | Lite |
| :--- | :--- | :--- |
| Package manager and runner | `bun`: `bun install` and `bun add` to install, `bunx` to run a package without installing it (the `shadcn` CLI, a one-off tool); configuration in `bunfig.toml`, lock file `bun.lock` | yes |
| Build and dev server | `vite` 8 or later, with `@vitejs/plugin-react` | yes |
| UI | `react`, `react-dom` | yes |
| Language | `typescript` 7 or later, `strict: true`; type-check with `tsc --noEmit` | yes |
| Routing and URL state | `@tanstack/react-router` with `@tanstack/router-plugin` (file-based routes, typed search params) | no |
| Server state | `@tanstack/react-query` | when used: the view reads server data |
| Client state | `jotai` or `zustand`: one of them per project, named on Brief line 1, never both | when used: state shared across the view, or persisted |
| Styling | `tailwindcss` 4 or later with `@tailwindcss/vite`; cascade rules in `surfaces-and-materials.md` | yes |
| Components | `shadcn` CLI on that Tailwind setup, plus the packages the CLI adds; restyle the generated source per `library-selection.md` §3 | yes |
| Forms | `react-hook-form` | when used: a form with validation |
| i18n | `i18next` with `react-i18next`, also in a single-language app; left out only when the user's request says no i18n | on request |
| Tests | `vitest` for unit tests, `@playwright/test` for end-to-end tests (§2, Tests) | on request |
| Motion | `motion` (`motion/react`), with the root inside `<MotionConfig reducedMotion="user">` | when used: a transition CSS cannot do |
| Shader effects | `shaders` (`shaders/react`), only on Persuade or Experience surfaces, with the guardrails in `library-selection.md` §4 | as in Pro |
| Lint and format | `oxlint`, `oxfmt` | yes |

- **Versions**: install each package at its npm `latest` dist-tag. Never use a prerelease tag or version (`alpha`, `beta`, `rc`, `next`, `canary`, or a version with a `-` suffix). Check with `bun info <package> dist-tags` before installing. If `latest` is below a minimum in the table, stop and report it. `oxfmt` is the one exception the user chose: install its `latest` even while its project still calls it beta (a 0.x version).
- **Dependency gate**: this table names these packages for the gate in `library-selection.md` §1, so a new SPA installs them without asking again: all of them in Pro, each as its Lite column says in Lite. Any other package still goes through the gate. `ux-audit.ts` reports a project that has the router without `i18next`, `vitest`, `@playwright/test` or `motion` (`UX-STACK-01`).

---

## 2. Folders

```text
src/
  index.tsx              mounts the app inside the providers from context/
  index.css              the Tailwind entry; imports the files in styles/
  styles/                global styles: theme tokens, base rules
  assets/                images and fonts the code imports
  routes/                route registration: TanStack Router file routes; each registers one page from pages/, checks its search params and names the queries the page needs
  pages/                 the pages; they make up the routes
    <Page>/              a page, or a group whose PascalCase sub-folders are pages too (Compose/ComposeList, Compose/ComposeDetail)
    NotFound/            the 404 page, rendered by the root route's notFoundComponent
    Maintenance/         the page shown while the service answers that it is under maintenance (§3, Errors)
  layouts/               the shells the routes share: top nav bar, sidebar, outlet
  components/
    ui/                  shadcn components (generated, then restyled)
    <Component>/         a shared app component: index.tsx plus its own components, hooks, utils and typings
  context/               one folder per context: the app's own contexts and third-party providers (TanStack Query, the router, UI)
    AppRuntime/          required: the app's access to URL search and to storage persistence
  stores/                client state kept in the project's store library (Jotai or Zustand)
  hooks/
    request/             the React layer over the requests: query options, query and mutation hooks
    <useHook>/           a hook too large for one file: index.ts plus its own utils
    <useHook>.ts         a hook that fits in one file
  client/                the request builder: exports one request instance (api); middleware, interceptors and auth live here
  services/              one module per backend resource: its requests on that instance, getOrders = () => api.get("/orders"), its query-key factory and its types
    <resource>/utils/    the mappers that check and shape this resource's responses
  mocks/                 the same functions as services/, answered from sample data through the same mappers, for an app without a backend
  errors/                the app's error types and their handling: HTTP errors, and the business errors wrapped from them with their messages
  constants/             option lists, column definitions, route paths
  locale/                the i18next setup and the message catalogs, one per language
  utils/                 small pure helpers: formatting, parsing, the storage adapter
  typings/               global declarations only (.d.ts): env, asset modules, library augmentation; it exports nothing
  ...                    infrastructure files (for example routeTree.gen.ts)
```

- **Only what has content exists**: create a folder of this tree, at the root or inside a page, when the app has something to put in it. `Maintenance/` exists when the service has a maintenance answer, `locale/` when the app uses i18n.
- **A component or a context is a folder, never a single file**: `components/DataTable/index.tsx`, `context/Theme/index.tsx`. The folder also holds what only this unit uses: its own `components` (private sub-components), `hooks`, `utils` and `typings`. `components/ui/` is the one exception: it keeps the files the shadcn CLI generates.
- **Hooks, utils and stores may be single files** (`utils/format.ts`, `hooks/useDebounce.ts`). A hook too large for one file becomes a folder with `index.ts` and its own `utils`. Once a folder holds more than one kind of them, each kind gets its own sub-folder.
- **Pages nest**: inside `pages/`, a PascalCase folder is a page and a lower-case folder is one of the kinds below. A page folder holds its sub-pages (a group such as `Compose/` holds `ComposeList/` and `ComposeDetail/`) and what only it and its sub-pages use: `components`, `hooks`, `utils`, `constants`, `context`, `stores`, `mocks`, `typings`. What two pages share moves up to their nearest common parent, not straight to the root.
- **A page has no `apis/` folder as a rule**: its requests are defined in `services/`. An `apis/` folder in a page means the page has a request that needs special handling there; it is the only place besides `services/` that calls `client`. The page's own `hooks/` adapts it as `hooks/request/` adapts a service, and the page's `mocks/` answers in its place under the same env flag.
- **Types live with their owner**: a resource's request and response types with its service, a component's or page's own types in its `typings`. The root `typings/` declares globals only and holds no business type, so no type reaches a file without an import.
- **Names**: pages, components and contexts are PascalCase, the same as what they export; hooks are `useXxx`; the kind folders are lower-case.
- **No barrel files**: no `index.ts` that only re-exports other modules. Import from the module itself.
- **Tests**: unit tests run on `vitest` and sit in a `__tests__/` folder inside the unit they test (`components/DataTable/__tests__/index.test.tsx`, `utils/__tests__/format.test.ts`), so they move with it. End-to-end tests run on `@playwright/test` and sit outside `src/`, in `e2e/` at the project root, one folder per page or flow (`e2e/Compose/create-product.spec.ts`). The stack and these folders say how and where tests go; whether any are written is for the user's request to decide. A `/gdd` item is such a request: `with-gdd.md` says which tests it gets and when they are written.
- **shadcn aliases**: set the aliases in `components.json` to these folders (its `utils` and `lib` entries point into `utils/`), so the CLI creates no `lib/` folder.

---

## 3. Rules

The rules in `~/.claude/rules/` (code style, one implementation per job, complexity and function-length limits, the format, lint and type-check gate after every round, test cases before a commit) bind every file written here. They load when a matching source file is read or edited; in a new project, read them before writing the first file.

- **Dependency direction**: one way. `constants`, `utils`, `locale` → `errors` → `stores` → `client` → `services` → `mocks` → `hooks`, `context` → `components` → `layouts` → `pages` → `routes`. A folder imports only from the folders before it, and from one beside it when that forms no cycle; `styles` and `assets` are imported anywhere. Only `services/` and a page's `apis/` call `client`. A page imports nothing from a page outside its own folder. The shared folders import no page. A route file holds the route's options and none of the page's logic: the page as its component, `validateSearch`, `loaderDeps`, a `loader` that starts the page's queries with the options from `hooks/request/`, and the `pendingComponent` and `errorComponent` (Loading and errors, below).
- **One home per kind of state**:

| State | Home |
| :--- | :--- |
| Server data: lists, records, counts | TanStack Query; never copied into Jotai, Zustand or `useState` |
| What a link must reproduce: filters, sort, page, selected record, open drawer, expanded card | Route search params, checked in `validateSearch`. Read them with the router's own hook first (`getRouteApi("<route id>").useSearch()`): it keeps the types the route checked. Go through `AppRuntime` only where no route hook fits, such as a shared component used on several routes. A page never imports its route file (the route file imports the page) |
| UI settings the user keeps: layout, columns, saved views, theme | A Jotai or Zustand store in `stores/` (the page's own `stores/` when only that page uses it), persisted through the storage adapter in `utils/` as `data-dense-operate.md` and `workspace-layout.md` §6 say |
| A value fixed for a subtree's lifetime, or the inner wiring of a compound component | A context: `context/`, or the unit's own `context`. A value that changes often or persists goes to a store |
| One component's passing state | `useState` or `useReducer` |
| Form fields, validation and unsaved changes | React Hook Form |

- **AppRuntime**: `context/AppRuntime/` gives components the URL search and the storage capabilities (`localStorage`, `sessionStorage`). It reads and writes search through the router, never through `window.location`, so the router stays the one source of the URL. It reads and writes storage through the storage adapter in `utils/` (versioned keys, a parse check, a fallback); a store, which runs outside React and cannot read a context, persists through the same adapter.
- **Data access**: a service is a plain request definition and can be called without React: it imports no React and no TanStack Query. `hooks/request/` adapts it to React: per resource it exports the query options, and the query and mutation hooks built on them. Components and pages reach the server only through `hooks/request/` (a page's `apis/` through that page's own `hooks/`), never through `fetch`, `client`, a service or a mock. Query keys come from one factory per resource (for example `orderKeys.list(filters)`), exported by the service that defines the resource's requests; the query options and every invalidation take their keys from it. A service runs each response through its mappers (`services/<resource>/utils/`), where the response is checked and shaped, so the hooks receive the app's own shape. Mutations follow the feedback rule in `SKILL.md` (Feedback & discoverability): only a change that is likely to succeed (a layout change, a favourite, a rename) applies optimistically, with rollback or Undo; a business action such as approve, submit or cancel shows its result after the server confirms it.
- **Mocks**: `mocks/` stands beside `services/` and their request functions are never used together. Each mock module exports the same request functions as its service, typed against the service's types so the two cannot drift. Its sample data has the shape of the raw response and passes through the service's own mappers, so the mapping runs without a backend too; a mock imports a service's mappers, keys and types, never its request functions. It answers after a delay of about 600ms and fails with the types from `errors/`, so loading, empty and error states are real, and the loading state stays long enough to see and to capture (progress is due past about 400ms, `states-accessibility-and-detox.md` §4). `hooks/request/` chooses between the two in one module, from an env flag read as `import.meta.env.<FLAG>`; every hook takes its request functions from that module. Query keys come from `services/` in both cases. Moving to the real API changes only the flag.
- **Copy through keys**: every string the UI shows (labels, messages, placeholders, `aria-label`s, validation and error text) comes from a key in `locale/`, also when the app has one language; no string literal for the user sits in a component. A catalog groups its keys by the page or shared component that owns them. Data from the server or from `mocks/` is not copy and takes no key. Without i18n (the user's request rules it out, or a Lite app has no request for it), there is no `locale/`: copy stays in the components, and the messages in `errors/` are plain text.
- **Errors**: `client` turns every failed response into a type from `errors/`: the HTTP error, or the business error wrapped from it, with a message (a `locale/` key) that says what went wrong and what to do. Route `errorComponent`s, error states and toasts render those types, never a raw response. `client` imports no page and no router. Maintenance is the whole app's state, not one route's error, so no `errorComponent` handles it (a child route's boundary would catch it before the root's): on a maintenance answer `client` sets a flag in `stores/` and throws the error type as for any failure, and while the flag is set the entry (`index.tsx`) shows the maintenance view (`pages/Maintenance/`; in Lite `components/Maintenance/`) as a modal `<dialog>` (`showModal()`, with no close on Escape or on the scrim). The top layer puts it above any open drawer or modal, which a `z-index` cannot do, and makes everything beneath inert; it is the one dialog that opens above another overlay. Nothing unmounts, so a form the user was filling keeps its values. Its Retry button sends one read request that needs nothing on screen (the session or status request; else the first read the app makes on start): on first entry no query is mounted, and a refetch of the active queries would send nothing. Only the success of that request clears the flag: a request sent before the maintenance answer can still succeed afterwards and proves nothing. Then the dialog closes and the app loads again what failed meanwhile (`router.invalidate()` in Pro, the failed queries in Lite). Every other error stays with the query or the route it belongs to.
- **Loading and errors**: each route has a `pendingComponent` and an `errorComponent`; a query's error and empty states render where its data would be. A `loader` waits only for a query that decides whether the page can be entered at all (the record exists, the user may see it). It starts every other query without waiting (`queryClient.prefetchQuery`), so each region loads, fails and recovers on its own and the slowest never holds the others back. A search param that changes what a query fetches is declared in `loaderDeps` and enters the query key from that same value; without it the loader does not run again when only the search changes. Set the router's `defaultPendingMs` to 400: its default of 1000ms shows the `pendingComponent` later than the progress rule allows (`states-accessibility-and-detox.md` §4). The `pendingComponent` is the skeleton of the route's own layout, with the same regions at their final sizes, never a line of text or a centred spinner. A query that decides which regions exist (the list of panels, tabs or sections) does not hold back the layout either: draw the regions from what the client already has (the saved layout, else the default one), each at its place and size with its own skeleton (`states-accessibility-and-detox.md` §4). Never put one placeholder card in their place.
- **First paint**: an inline script in the `<head>` of `index.html` applies the display settings the user keeps (the theme, the sidebar state and any other that changes the first frame), read from `localStorage`, as attributes on `<html>` before the first paint; with no stored theme, the system colour scheme decides. An inline `<style>` there gives the page the theme's background, so no white frame shows while the script loads. After mount, the nav shell renders without waiting for data, and each region shows its own loading state.
- **Route changes**: the top nav bar and any sidebar the routes share belong to the root route and stay mounted; only the outlet changes. Routes preload on intent (`defaultPreload: "intent"`). A change of path cross-fades through a view transition: opacity only, 200ms at most (`::view-transition-group(root) { animation-duration: 180ms }`), and one step under reduced motion or when a keyboard shortcut made the change (`interaction-motion-and-gestures.md` §1). A change of search params alone (a filter, a sort, a drawer) never transitions the page: give `defaultViewTransition` a `types` function that returns `false` when `pathChanged` is false. `ux-audit.ts` reports a router created without `defaultViewTransition` (`UX-ROUTE-01`). A jump inside a page (a chip or a link that goes to a card or a section) scrolls there smoothly, in one step under reduced motion, lands clear of the sticky bar (`scroll-margin-top`) and moves focus to the target.
- **Rules in the shared component**: a rule every instance must meet is built into the shared component, not repeated at its call sites. The empty-state component requires a title and a reason and takes one action; the project's `ScrollArea` wrapper takes the viewport's label and `tabIndex`, reserves the scrollbar strips and puts a maximum height on the viewport, not on the root (`data-dense-operate.md` §2).
- **Code splitting**: routes split automatically (the router plugin's `autoCodeSplitting`); heavy parts such as shaders and charts load lazily. Left alone, the bundler puts every module the entry imports into one chunk, the framework together with the app's shell. Give the framework every page runs (React, the router, the query client) a chunk of its own (Vite 8: a group in `build.rolldownOptions.output.codeSplitting`), so a release of the app does not make the browser fetch it again; the entry chunk then holds the entry, the root route, its layout and what those import. Do not group a whole UI library by its package: the primitives only one route uses would then load on the first page. A chunk-size warning from the build is a finding: list what the chunk holds, move out what its first frame does not run, and report the rest. Never raise `chunkSizeWarningLimit` to silence it.
- **Scroll areas**: every scroll container the app creates (a table panel, a list, a drawer or sheet body, a menu, the sidebar) is a shadcn `ScrollArea` (`components/ui/scroll-area`), so scrollbars look the same on every platform. Native scrollbars return only where the user's request asks for them. The document's own scroll stays native, and so do native controls such as `<textarea>`. The viewport stays keyboard-scrollable as `states-accessibility-and-detox.md` §2 says: `tabIndex="0"` and an `aria-label` when it holds no focusable element. Its bars lie over the content; a table gives them room as `data-dense-operate.md` §2 says. A scroll area inside the page sets no `overscroll-behavior`: once it cannot scroll further in the wheel's direction, the page scrolls (`contain` is for an overlay's body, `overlays-drawer-and-modal.md` §1).
- **Types**: no `any`; data from outside the app (API responses, search params, `localStorage`) is checked where it enters.

---

## 4. From Preview to SPA

- The approved preview is the reference: keep its Reference Inventory, action map, states and behaviours. A change from it needs the user's OK.
- The preview's sample data moves to `mocks/` with the same shape. Its Preview state menu is not carried over.

---

## 5. Checks

`tsc --noEmit`, `oxlint`, `oxfmt --check` and `vite build` pass. Then run the static audit (`SKILL.md` Section 5) on the changed files and the runtime check (Section 6) on the dev server URL.
