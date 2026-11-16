# Decisions · Phase 4 — federation, migrate, init and the toolchain

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: bridges, HMR, dev, compress, env. Oldest first; every
entry is as it was written.

## 2026-10-19 · Phase 4 federation budget (source: project owner, answering a stop-for-decision)


- **D60 — `@qat/router` ≤ 2.7 kB** (was 2.6 kB, D44; 2,598 B before this change). `remote()` in
  the route table needs the router to load a table lazily. Options offered, measured: generic
  lazy child tables in the router, `layout(c, () => import('./admin/routes.js'))` under a
  `'/admin/**'` key, with `remote()` in `@qat/federate` built on it (2,668 B, +70 B — chosen);
  `remote()` exported by the router itself (2,701 B, +103 B); keep 2.6 kB by having `federate()`
  fetch every remote's routes module at boot (0 B; boot then waits on every remote). The lazy table
  loads after the route's guards run (a rejected visitor fetches nothing), replaces the route in
  place under its prefix, and renders below the layout's outlet.

## 2026-10-19 · Phase 4 federation (sources: main spec §8, fix prompt B7, the owner's Phase 4 message)


- **D61 — `qat.federate.js` is the convention** (the one file federation adds; no config file
  otherwise): `{ name, exposes, remotes, shared, framework, overrides }`, or a function of
  `{ env, mode }` returning that (so a shell can read `PUBLIC_QAT_OVERRIDE_TOKEN`). `name` is a
  lowercase identifier: it becomes the import prefix (`payments/routes`).
- **D62 — What is shared.** `qat` and every `@qat/*` dependency (a bridge included, since
  `federate()` imports it by name) are always shared and singletons; `shared: [...]` adds others.
  `@qat/federate` itself is not shared: its boot is inlined, `remote()`/`expose()` are bundled.
  A federated build keeps shared packages out of the app's chunks and builds each entry point of
  each once into `assets/shared/` (other shared specifiers stay imports), so `qat/deep` and `qat`
  of one party are always one build.
- **D63 — `qat.json`**: `{ name, framework, exposes: { './x': file | { file, props, events } },
  shared: { pkg: { version, imports: { specifier: file } } } }`, files relative to the manifest.
  Exposes are mapped as `<name>/<path>`.
- **D64 — The boot.** `@qat/federate/boot` imports nothing; `qat dev` and `qat compress` inline it
  (an IIFE) in index.html in place of the entry's module script, then import the entries in
  document order. No modulepreload in a federated shell (its modules wait for the map). A
  `QatFederationError` is printed on the page and nothing starts. A remote whose manifest fails is
  reported and left out; its routes fail through the router's `catch`.
- **D65 — Version rules** (B7 made concrete): the compatibility key is the major, or `0.minor`
  below 1.0. Singletons: one key across all parties or the error; the highest version of it for
  everyone. Non-singletons: the shell's key for every party on it (else the highest key);
  other keys get `scopes` per remote directory. A shell copy already in an import map (`qat dev`)
  is not remapped (a later map cannot), but versions are still checked.
- **D66 — `remote(name, path)`** is `layout(outlet, () => expose(name, path))` on the router's lazy
  child tables (D60); a remote's `routes.js` exports a bare table (compileRoutes now compiles
  `export default { … }` tables too).
- **D67 — `@qat/bridge-react`.** Remote side: `adapter(Component, { createElement, createRoot })`
  (React passed in, so the bridge imports no React); `qat federate` generates it per expose for
  `framework: 'react'` and builds with React's JSX, nothing shared. Shell side (719 B): a Custom
  Element `<remote>-<expose>` per expose; declared `props` are properties and kebab-case
  attributes, declared `events` arrive as `on<Event>` props and leave as `CustomEvent(detail)`;
  React's root is kept across a move and unmounted on removal. Props must be declared in the
  manifest (a Custom Element cannot intercept unknown properties).
- **D68 — `@angular/elements` (evaluated, not built).** It already does the shell half of our
  contract: `createCustomElement(Cmp, { injector })` maps inputs to properties/attributes and
  outputs to `CustomEvent(detail)`, so a `bridge-angular` shell side is a few lines (or none — the
  remote can define its elements itself, with our tag naming). The cost is the build: Angular needs
  its AOT compiler (ngtsc), which Rolldown does not run. Estimate: **2 days** if Angular remotes are
  built by the Angular CLI (an entry that bootstraps `createApplication()` and defines the
  elements) and `qat federate` only writes `qat.json` from that output (`framework: 'angular'`) and
  the e2e; **4–5 days** if `qat federate` must compile Angular itself through a Vite plugin
  (`@analogjs/vite-plugin-angular`) on the adapter. Each Angular remote carries Angular itself,
  zoneless, ≈ 45–60 kB gzip.
- **D69 — Test harness.** The version tests rewrite the shell's document with Playwright's
  `page.route`; a fulfilled document has no IP address space, so Chrome's Local Network Access
  check blocks its fetches to localhost. `examples/federation/playwright.config.js` runs Chrome
  with `--disable-features=LocalNetworkAccessChecks`; nothing in the product depends on it.

## 2026-10-19 · Phase 4 addition: HMR across federation (source: project owner, "Scope addition to Phase 4 — HMR across federation")


- **D70 — Dev manifest.** A remote's `qat dev` serves `/qat.json` in dev form: exposes at its
  per-file URLs, `dev: true`, `hmr: "ws://host:port/__qat/hmr"` (the dev socket's path for every
  app is now `/__qat/hmr`), and `imports`: its own packages (its import map minus the shared
  ones), which `federate()` puts in `scopes` for that origin — so a remote's non-shared
  dependencies resolve on a shell page that has never heard of them. CORS on every response.
  Re-read on each request (a changed `qat.federate.js` is served at once).
- **D71 — One client per page, many sockets.** A remote's modules import `/@qat/hmr.js` from its
  own server; that instance hands `hot`/`overlay` to the first client on the page
  (`globalThis.__qat_hmr_client`), so there is one registry and one swap mechanism over the one
  runtime. The client connects to its own server and to each dev remote's `hmr`; messages carry
  `{ remote, kind, file, files, affected }` and resolve against the socket's origin. B10 keys of a
  remote's files are `<remote>:<path>#<name>`. In a production shell (`--shell`) the remote's own
  client is the first, so the remote still hot-swaps.
- **D72 — Update kinds across apps** follow additions §2.2 unchanged. A remote `routes.js` (a bare
  table) re-executes and the router's dev hook (`__table`, stripped from builds) replaces that
  table's routes in place, reusing each level whose path, depth and module are unchanged, then
  re-matches: the current page instance is kept. A full reload states its reason in the overlay
  after the reload (sessionStorage): `payments: qat.federate.js changed — exposes and shared
  packages are part of the import map, which cannot change in place`.
- **D73 — Remote URL overrides in dev.** `qat dev --remote payments=http://localhost:5174` (a base
  URL gets `/qat.json`) and `PUBLIC_QAT_REMOTE_PAYMENTS` in `.env.development`; `--remote` becomes
  that variable, and `federate()` reads it only when `import.meta.env.DEV` (stripped from builds).
- **D74 — `--shell` and `overrides`.** `qat dev <remote> --shell <url>` opens the shell with
  `?__qat_override=<token>&__qat_remote=<name>=<dev manifest>` (`--token`, else the remote's
  `PUBLIC_QAT_OVERRIDE_TOKEN`; `--no-open` prints it). `federate({ overrides: { token } })`
  accepts it only on a token match, keeps it in localStorage (`qat:override`) until
  `?__qat_override=off`, and only for remotes the shell already has; without `overrides` nothing
  is read. The token is a switch, not a secret (it is in the page): documented as a staging-build
  setting. The floating panel (remotes, dev/built, host, override/env) is in dev builds only
  (`import.meta.env.DEV`); `@qat/federate` with all of this: 1,798 B of 2 kB.
- **D75 — Other frameworks** keep their own tooling's HMR; the bridge re-passes props when an
  element is defined again (no cross-framework swap).

## 2026-10-19 · Phase 4 migrate (sources: main spec §11, additions §3 and §5.3, the owner's Phase 4 message)


- **D76 — `qat migrate` is a codemod on the oxc AST**, re-printing the source with rules applied
  (nested rewrites compose; untouched code keeps its text and comments). It rewrites in place:
  JSX files become `.tsx` (default) or `.qx` (`--to qx`), a file whose JSX is gone (`main.jsx`)
  becomes `.js`, relative imports get the new names with extensions (the browser needs them),
  index.html's entry is updated. `--dry` writes nothing; `--json` prints the report.
- **D77 — Coverage** is counted per React construct met (an import, a hook call, a setter call,
  an event or `className`, a conditional, a `.map`, a styled component and each of its
  interpolations, a route, a provider…): converted automatically or left as `// TODO:qat` with the
  original. examples/migrate/react-checkout (11 files: hooks, react-router, react-query, zustand,
  styled-components, context, a reducer, a custom hook, forwardRef): **117/121 (97%) to .tsx,
  100/104 (96%) to .qx**, every output compiling with no diagnostics. Left by hand: two `NavLink`
  active classes, `forwardRef` (a Qat parent's ref gets what the child `expose()`s), and a styled
  interpolation that reads the theme.
- **D78 — Conversions that are not one-to-one in §11**, chosen to keep behavior:
  `useReducer(r, init)` → `state(init)` + `dispatch = (a) => s.set(r(s(), a))`;
  `useMutation({ mutationFn, onSuccess, onError })` → an object with `mutate()` and a
  `<name>Pending` state; `useQuery` destructuring → reads of `load()` fields (`isLoading` →
  `loading`, `refetch` → `reload`) with `queryKey` as a key *function* (it re-keys when its state
  changes); `createContext(d)` → a token object `{ default: d }` and `inject(T) ?? T.default`;
  `<Ctx.Provider value={{…}}>` → `provide(Ctx, { get k() { return … } })` (live getters);
  `<Routes>` → a generated `routes.js` with that component as the root layout and its
  `<qat-outlet />` in place (an optional `:param?` is two routes); zustand `create` → `store()`
  (non-function fields are state, functions calling `set` are actions rewritten as writes, the
  others derived), selectors → the store's own signal/computed/action. User names that collide with
  Qat's (`state`, `ref`, …) are renamed (`stateValue`, `forwardedRef`).
- **D79 — Custom hooks follow the closure rule**: a project function named `use…` is converted to
  the runtime API (`signal`, `computed`, `effect`), its parameters become accessors (read as
  calls), it returns its signal, and every call site passes `() => value`. Without this a
  migrated `useDebounce(query, 200)` would capture the value once.
- **D80 — styled-components / emotion**: the template becomes a class rule (in `<style>` for .qx,
  in `<File>.css` imported `with { scope: 'component' }` for .tsx); each interpolation that is a
  function of props becomes a custom property bound per element with that element's props
  substituted, and props only the styles read are dropped from the element. The fix prompt's
  `style:--var` is written as `style={{ '--x': … }}`: a JSX attribute name cannot start with `--`,
  and the object form compiles to the same one binding per property (`setProperty`).
- **D81 — `--audit` verdicts**: the §11 dictionary first (react, react-router, react-query/swr,
  zustand/redux, styled/emotion, react-hook-form/formik, helmet, classnames/clsx, transition libs,
  prop-types, vite/plugin-react → replaced by); known React frameworks and renderers (next, gatsby,
  remix, react-native, expo, r3f) → no equivalent; otherwise the package's own metadata when
  installed (a `react` dependency or peer → keep via bridge-react), else its name
  (`@mui/*`, `react-*`, …) → keep via bridge-react; the rest → works as is.
- **D82 — `navigate(to, { replace })` from `@qat/router`** (the app's router, the last one
  created): what `useNavigate()` migrates to, and the way to navigate from code that does not hold
  the router. +18 B (router 2,687 B of 2.7 kB). No semantic change to existing APIs.
- **Compiler fix (D56 note):** a `.tsx` component returning an array (`return [<h1 />, <p />]`, as
  docs/tsx.md shows) was not recognized as a component; `returnsJSX` now accepts arrays. Test:
  `packages/compiler/test/tsx/run.test.ts`.

## 2026-10-19 · Phase 4 init (source: the owner's Phase 4 message; D46)


- **D83 — `qat init [dir] [--shell | --remote <name>]`** writes package.json (`qat`, `@qat/router`;
  `@qat/toolchain` as the dev dependency; scripts dev/compress/preview/check), index.html,
  src/main.js, src/routes.js, src/pages/home.qx and 404.qx, src/global.css, .gitignore — and no
  config file (no tsconfig either: `qat check` uses one only if the project has it). The
  federation "inline bootstrap from qat init" is realized as: `--shell` writes `qat.federate.js`
  and `qat dev` / `qat compress` inline the boot from it into index.html (D64), so the inlined
  code always matches the installed `@qat/federate` instead of being a copy frozen at init time.

## 2026-10-19 · Phase 4 toolchain (sources: main spec §9, additions §2 and §5.3, fix prompt B10/B11, the owner's Phase 4 message)


- **D84 — `qat dev`.** A node `http` server, no bundle: per-file transforms cached by mtime;
  node_modules through an import map injected before any module (`/@modules/<pkg>/…` for ESM;
  CommonJS pre-bundled once by esbuild with named-export wrappers into `node_modules/.qat/deps`,
  re-done when the lockfile or the package set changes); `?import` turns CSS, JSON and assets
  imported from JS into modules; `--proxy prefix=url` (repeatable); single-page fallback to
  index.html; CORS on every response. Cold start on examples/shop: 12–15 ms (target < 100 ms,
  asserted in `packages/toolchain/test/dev.test.ts`).
- **D85 — HMR mechanism.** The compiler's dev output (`hmr: true`) wraps each named component in
  `hot.c(url, name, impl, signature)` and each `state` in `hot.s(name, initializerKind, make)` /
  module state in `hot.m`; plain `.js` modules get `export const x = store(…)`/`signal(…)`
  instrumented as `hot.store`/`hot.signal` (keyed by file and export name). A swapped instance
  lives between two stable comment markers: the swap disposes its owner (effects, `watch`, loads,
  listeners — the normal unmount path), removes its DOM, and runs setup again in a new owner whose
  mount hooks run after insertion; the old wrapper identity stays, so parents, the router and
  `keep` caches hold the same function. A store keeps its signals; its actions and derived read
  the live definition (derived recompute on swap). The server decides the kind from the previous
  and new transform (only the `_hot$css` call differs → `style`), walks importers up to the first
  module that can absorb a change (a hot component module, `routes.js`, a module whose exports are
  all instrumented store/signal), and versions the chain (`?t=`) so re-executed boundaries import
  the new code. The router's dev hook (behind `import.meta.env.DEV` and the dev client's flag,
  stripped from builds) swaps a re-executed table into the live router, reusing each level whose
  path, depth and module are unchanged. Layouts re-rendered by a swap refill their outlet through
  a host hook (`Symbol.for('qat.hot')`). Focus (by id) and scroll are restored.
- **D86 — HMR latency.** Files the page uses are also watched directly (kqueue): the recursive
  watcher (FSEvents) batches quick successive writes into ~40 ms. The §2.4 matrix waits for network
  idle before each edit, since right after a load the router's viewport prefetch is still
  evaluating page modules on the main thread; measured from the file write to the applied update:
  4–18 ms on examples/shop, 6–14 ms over two hops across federation. A kept page that is not in the
  document when its component is swapped keeps its old version until the next swap.
- **D87 — Package builds define `import.meta.env.DEV` as false** in `dist/min` (what size-limit
  measures and what compress inlines), so dev-only branches cost 0 B; `dist/` keeps them for
  `qat dev`. Router min with the dev hooks present in `dist/`: 2,687 B.
- **D88 — `qat compress`.** Rolldown with a `qat` plugin (the compiler with `extractCss`, the route
  compiler, env checks, CSS and asset loaders); `qat` and `@qat/*` in one `qat` chunk; CSS per chunk
  keyed by the chunk's modules (file names are not final in `renderChunk`), the entry route's CSS
  inlined, a lazy chunk's loaded next to it via `import.meta.url`; `manifest.json`;
  `--sourcemap [hidden]`; `--analyze`; `--out`, `--mode`. examples/shop: 15 chunks, 0.1–0.4 s,
  initial route JS 10.42 kB gzip (≤ 15 kB); 10k lines / 100 routes: 0.35–0.5 s (< 5 s).
- **D89 — Env.** `.env`, `.env.local`, `.env.<mode>`, `.env.<mode>.local`; the browser sees
  `MODE`, `DEV`, `PROD` and `PUBLIC_*` only; `QX-ENV-UNKNOWN` (a name no file defines) and
  `QX-ENV-PRIVATE` (a non-public name in client code) are compile errors in `.qx`, `.tsx`, `.ts`,
  `.js` and `routes.js`; `env.d.ts` is generated; dev prepends `import.meta.env = {…}` to a module
  that reads it, compress defines the values.
- **D90 — Plugins.** `package.json#qat.plugins` (D61's sibling convention): Vite plugin factories
  with options. The adapter gives Vite plugins a resolved config with `createResolver` (resolving
  `exports` with custom conditions — Tailwind's `style`), honors `apply`/`enforce`/hook filters,
  `configureServer` (connect-style middlewares), `transformIndexHtml`, and `addWatchFile` (a
  stylesheet built from sources is rebuilt when they change). Bare specifiers a plugin resolves are
  served as `/@id/<id>` in dev. In compress the same plugins run in Rolldown; CSS ids are left to
  the CSS pipeline so CSS plugins see CSS in both. `@tailwindcss/vite` imports `vite`, so the
  example installs it as the peer; qat never runs it. Verified: Tailwind v4 and unplugin-icons, in
  dev (including a class added while running) and from dist/.
- **D91 — Stylesheets (additions §5.3).** `sass-embedded`, `postcss` and `tailwindcss` are
  optional peers, resolved from the project's own node_modules only (not `NODE_PATH`), with an
  error naming the package or the missing `postcss.config.js`; `<style lang="…">` and `@apply` are
  preprocessed before the compiler scopes the block, in dev and compress alike; a preprocessing
  error is an overlay (`QX-STYLE-PREPROCESS`). Lightning CSS reads the project's browserslist.
  Scoping stays D22 (the attribute on each selector's last compound).
- **D92 — Fix found on the way:** CSS of lazy chunks was not in `manifest.json` (and the entry's
  inlined CSS was also written as a file); both fixed with tests. The shop gained a small `Likes`
  counter on the home page (the HMR matrix's subject).

## 2026-10-20 · Owner review of Phase 4 (source: project owner, "Phase 4 accepted")


- **D60–D92 approved.**
- **D93 — `@qat/bridge-react` budgets:** shell side ≤ 1 kB, remote side ≤ 300 B (size-limit).
  `bridge-angular` gets the same budgets.
- **D94 — The compiler stays TypeScript for v1; no Rust port.** Measured: bundling already runs in
  Rust (Rolldown); the TS compiler builds 10k lines in 0.35–0.5 s and starts `qat dev` in 15 ms,
  inside the Rust-phase targets. A port would add 15–20k LOC, a second implementation to keep in
  sync, and weeks before launch, for no measured gain. Rust is reserved for hot spots proven by
  the Phase 5 scale tests (ported alone, via napi, and only if profiling shows the compiler rather
  than I/O). The in-browser playground runs the TS compiler directly (no WASM). Messaging: "Rust
  bundler, TypeScript compiler". This replaces CLAUDE.md §9's Phase 5 plan and §12 Phase 5.
- **D95 — HMR known limits** (documented in docs/dev.md): the dev import map cannot remap a newer
  remote `qat` minor; the override token is a switch, not a secret (staging builds only). The
  hidden kept page showing its previous version is fixed in Phase 5.
- **D96 — The benchmark is re-run at the end of every phase**, even when the core is unchanged.
- **Spec gap, still open:** the owner says `qat-main-prompt.md` is in the repository root; it is
  not on disk (checked 2026-10-20). §12 Phase 6 and the Phase 7–12 roadmap are to be read from it.
- **D97 — `@qat/load` "+3 B" explained: no change.** The minified `load` built from the `phase-3b`
  tree is byte-identical to today's (`cmp`), with the same esbuild 0.28.2; the one build-script
  change since (the `import.meta.env.DEV` define, D87) does not touch it. The file measures
  1,154 B in size-limit (its gzip) and 1,152 B in `scripts/size-packages.js` (gzip level 9). The
  1,151 B in D59 was written in the same commit as the code and was measured on an intermediate
  state of that commit, before its last edit. Reports use size-limit's figure from now on:
  **1,154 B**, unchanged since phase-3b.
