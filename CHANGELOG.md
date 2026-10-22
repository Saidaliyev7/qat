# Changelog

Every publishable package (`qat`, `@qat/*`, `create-qat`) is released with one version. The
history below runs from Phase 1 to Phase 6c; each decision it mentions is in
[DECISIONS.md](./DECISIONS.md) under its number. Numbers are measured and their sources are listed
in [docs/why.md](./docs/why.md).

## Unreleased

### Breaking

- **`qat check --json` prints an object, not an array** (D176). The output is now
  `{ "$schema": "https://qat.dev/schema/check/v1.json", "version": 1, "diagnostics": [...] }`; each
  diagnostic keeps its shape (`{ file, line, col, code, severity, message, fix? }`). Every
  machine-readable output Qat writes carries `$schema` and `version` the same way.
  - **To adapt:** read `JSON.parse(out).diagnostics` instead of `JSON.parse(out)`, or
    `readManifest(json, 'check').diagnostics` from `@qat/schemas`, which reads both versions.
  - **For one minor version:** `qat check --json=0` prints the old bare array, with a deprecation
    notice on stderr. It is accepted through 0.9.x and removed in 0.10.0.
  - **The upgrade ledger:** this is the first entry of `@qat/toolchain`'s `upgrade-ledger.json`
    (schema `upgrade-ledger` v1 in `@qat/schemas`), with the codemod id
    `0.9/check-json-envelope` reserved for `qat upgrade` (Phase 11).

## 0.9.0-rc.1 — launch polish (Phase 6c, not yet published)

The first release candidate. It adds six fixes to 0.9.0-next.0, each with a test, and nothing
else. The tarballs are built and checked locally; nothing is published (D116).

- **`load(() => …)` reads signals as values** (D157). An imported signal, a `query()` signal or a
  `state` read inside a load's function is unwrapped as in `derived`/`effect`, so
  `load(() => api.user(id))` refetches when `id` changes and aborts the previous request. This
  costs no runtime bytes.
- **`reload()` shows that it is loading** (D158). `loading` is true for the whole reload, retries
  included, and `pending()` counts it. The previous `data` stays visible; `reload({ clear: true })`
  clears it.
- **The router never leaves a rejection unhandled** (D156). A rejecting guard or route `load`
  (also one that rejects before the page's module arrives) and a skipped view transition go to
  `onError`, then `console.error`.
- **Same-document `#hash` links are the browser's** (D156). Skip links and in-page anchors are no
  longer intercepted, and a hash-only history step does not re-render. `href="/path#id"` to
  another route is still routed and scrolls to the id.
- **Route changes are announced** (D159). A visually hidden `aria-live="polite"` region reads the
  new page's title after each navigation. Focus still moves to the page.
- **`qat check` is clean on the examples, and CI keeps it so** (D160). There were two rule fixes:
  block heads keep their signal unwraps in the type-check shadow, and `spellcheck`, `draggable`
  and `translate` accept their keyword values.

**Sizes:**
- `@qat/router` is 2,864 B. Its budget was raised to 2.9 kB for the three router fixes (D156).
- `@qat/load` is 1,182 B (from 1,153 B).
- The other runtime packages are unchanged.

## 0.9.0-next.0 — first prerelease (not yet published)

The first version with a number other than `0.0.0`, packed for the `next` dist-tag. Nothing has
been published: the tarballs are built and checked locally (D116).

**What is in it:** everything from Phase 1 to Phase 6a below, in 16 packages:

- the runtime: `qat`, with `@qat/router`, `@qat/store`, `@qat/load`, `@qat/form`, `@qat/head`,
  `@qat/federate`, `@qat/bridge-react`, `@qat/bridge-angular`
- the tooling: `@qat/compiler`, `@qat/language`, `@qat/toolchain` (the `qat` command),
  `@qat/typescript-plugin`, `@qat/eslint-plugin`, `@qat/prettier-plugin`
- `create-qat`, for `npm create qat my-app`

**New in this release step:**

- Every package is at `0.9.0-next.0`. `qat init`, `npm create qat` and `qat migrate
  --write-package` write `^<version of the installed toolchain>` for the Qat packages, so a new app
  depends on `^0.9.0-next.0` (they wrote `^0.0.0` before).
- Every package carries the MIT `LICENSE`; the runtime sources carry an SPDX header (the built
  files are byte-identical: the minifier drops it).
- `create-qat`'s bin is executable in the repository too (packing already set the mode).
- Fixed: a federation shell with no remotes yet (`npm create qat my-shell -- --shell`, before a
  remote is added) built a `dist/index.html` that could not resolve `qat`: the boot, which writes
  the import map of the shared packages, was only inlined when the shell had remotes. It is now
  inlined whenever the shared packages are left out of the bundle.
- `scripts/release-pack.mjs` packs every package into `release/<version>/` and refuses a tree
  whose packages are at another version; `scripts/release-verify.mjs` installs the tarballs into a
  fresh project outside the repository (`npm create qat` from the `create-qat` tarball) and runs
  `qat check`, `qat compress`, `qat dev` and `qat preview` in Chrome; the release workflow runs
  both before anything could be published.
- Governance files: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `ROADMAP.md`
  (generated by `scripts/roadmap.mjs`), issue templates, and `docs/why.md`.

**Known limits:** a prerelease and its release compare as equal in federation's version check
(`0.9.0-next.0` and `0.9.0` are the same `0.9` line); Windows CI has not been run (D139).

## Phase 6a — launch readiness (2026-10-20)

**Security.** Template bindings write values, never markup: text is text nodes, attributes and
properties are values, styles go through the CSSOM (a strict `style-src` allows them, D134).
`innerHTML={…}` is the one way to insert HTML and a dynamic one is a `QX-HTML` warning; dynamic
`href`/`src`/`action`/… refuse `javascript:` and `vbscript:` at no runtime cost (D135).
`qat compress` writes SRI `integrity` on every script and stylesheet plus an integrity import map
for lazy chunks, a `csp.json` with hash and nonce policies, and an `audit.json` of every bundled
package (D132). Route budgets: `page(p, { budget: '30kb' })` fails the build when exceeded (D133).
docs/security.md and docs/browsers.md (the support matrix).

**Accessibility.** `QX-A11Y-*` compile diagnostics with fix-its: missing `alt`, buttons and links
without a name, clickable non-interactive elements, unlabeled controls, positive `tabindex`; one
`qat-ignore` syntax for every lint. `@qat/ui` passes axe (WCAG 2.1 AA). After a client-side
navigation the router moves focus to the new page (D142).

**For agents.** `qat init` writes `AGENTS.md` and a `CLAUDE.md` that includes it, generated from
the docs and the compiler (D136). `qat mcp`, an MCP server with `check`, `compile`, `explain`,
`migrate_audit` and `docs_search` (D124). `qat explain` prints a component's reactive graph
(D125); in `qat dev`, `window.__qat.explain(element)` returns the component, file, line, state
with its last updates, props and owners, at 0 B in builds (D137). The language server shows
reactive-impact inlay hints and hover (D138).

**Migrate.** `--keep-unconverted` runs what still holds React as a React island
(`@qat/bridge-react/island`, 246 B) so a converted app runs at once (D122); `--ai` puts each
remaining TODO to the connected agent through `qat mcp` (D123). Route guard wrappers and
`HashRouter` are converted (D120). `tsconfig.json` is migrated for Qat (D141). On Conduit: 98%
converted, then no TODO left.

**Tools.** `@qat/prettier-plugin` (D128), `@qat/eslint-plugin` (D129), `npm create qat` (D130), the
complete VS Code grammar and a self-contained `.vsix` (D131). `qat check --unused` reports
unreachable components, unread stores and signals, unheard events, unimported exposes and
unmatched global CSS, and never deletes (D140). TypeScript 7: `qat check` and `qat dts` use its
native compiler, about twice as fast on the scale app (D121).

**Speed.** The first dev page of the 103k-line scale app: 870 → 216 ms on later starts, measured
the same way (182 ms in the page itself) (a compiler
profile fix, `modulepreload` for the route, a compile worker pool, a disk cache, optional HTTP/2;
D119). The playground loads the compiler on the first edit, with the parser's WASM as its own
streamed file (D118).

**Platforms.** CI for Node 22/24 × TypeScript 6/7 × Linux/Windows, Node 22.12 and Bun (D139);
`/` in every generated path on Windows.

## Phase 5 — scale (2026-10-20)

- Measured on a generated 103,472-line app: dev cold start 12 ms, HMR 18/38 ms, `compress` 2.8 s,
  `check` 22 → 11.1 s after two TypeScript-side fixes (flattened tag attribute types, worker-thread
  type checking). No Rust port: the profile pointed at TypeScript's checker, not the compiler (D98).
- `@qat/compiler/browser`: the compiler in the browser, with oxc's WASM parser; examples/playground
  (D99).
- A block can be a component's result: `return <If …>` / `return ({if (…)}…{/if})` (D100).
- `qat migrate` validated on an app we did not write (RealWorld Conduit): 87% → 96%, with coverage
  that also counts what it missed (D101–D102); `--write-package` (D103).
- HMR: hidden kept pages refresh when shown; a route page whose signature changed re-renders in
  place (D104).
- `@qat/bridge-angular`: Angular remotes built by the Angular CLI behind the bridge contract (D105).
- Env across builds and deployments: runtime variables read at page load, so one build serves every
  environment; precedence rules; `qat env`; federation env passed explicitly (D108–D113).
- The toolchain is type-checked JavaScript; CLI arguments are parsed per command (D106–D107).

## Phase 4 — toolchain, federation, migrate (2026-10-19)

- `qat dev`: no bundle, per-file transforms, an import map over `node_modules` (CommonJS
  pre-bundled once), `--proxy`, an error overlay; cold start on examples/shop about 15 ms (D84).
- HMR that keeps state: components swap in place, styles swap alone, stores keep their signals,
  route tables swap with the page kept; 4–18 ms on the shop (D85–D86).
- `qat compress` on Rolldown: route chunks, one shared `qat` chunk, CSS per chunk, the entry route's
  CSS inlined, `manifest.json`, `--analyze`; `qat preview` (D88).
- Env files with `PUBLIC_*` names in the browser and compile errors for unknown or private names
  (D89); Vite/Rollup plugins from `package.json#qat.plugins` (D90); Sass, PostCSS and Tailwind
  `@apply` inside `<style>` (D91).
- `qat init` with no config file (D83).
- Federation without a build step: `qat.federate.js`, `qat.json`, one import map with `qat` as a
  singleton (`QatFederationError` on a major mismatch), `remote()` route tables, React remotes
  through `@qat/bridge-react`, HMR across apps (D60–D75).
- `qat migrate`: React → `.tsx` or `.qx` (hooks, react-router, react-query, zustand,
  styled-components, context, reducers, custom hooks); 97% on the sample checkout (D76–D82).
- `navigate()` from `@qat/router` (D82).

## Phase 3 and 3b — router, store, load, form, head (2026-10-19)

- `@qat/router`: nested layouts, route `load` with abort and parallel chains, `keep`, guards,
  redirects, `query()` and `params()`, prefetch on hover and viewport, view transitions, scroll
  restoration, typed routes (`routes.d.ts`, `to.*` helpers, `href` checking) (D44, D48).
- `@qat/store` — `store()` as a convention over signals, `persist`, devtools log, per-tree stores
  with `store.scoped` — and `@qat/load` — a keyed cache, stale-while-revalidate, dedupe, `mutate`,
  `retry`, `refetchOnFocus`, `pending()` (D49, D59).
- `@qat/form` on native constraint validation (D51); `<Head>` in 393 B (D50).
- Scheduling: `defer`, `transition` and `chunked` lists (D47); `<VirtualList>` in `@qat/ui` (D53).
- Compile-time checks of classes and design tokens against the project's stylesheets, Tailwind
  included; `class:size={…}` variants (D45).
- Async errors from event handlers and store actions reach `onError`; `watch` with `debounce` and
  `throttle` (D58).
- Compound components (`<Tabs.Tab>`); examples/shop end to end with Playwright.

## Phase 2b — types and the `.tsx` surface (2026-10-19)

- Type checking for `.qx` through a shadow TSX on Volar: `qat check` with TypeScript, `qat dts`,
  `qat lsp`, a tsserver plugin and the VS Code extension (D30–D34).
- Standard `.tsx` as a second authoring surface, compiling to the same output as `.qx` (D37–D42).
- Compile-time constants fold into templates; binders take plain values (D35).
- `state<number | null>(null)` stays a plain signal (D36).

## Phase 2 — the `.qx` compiler (2026-10-19)

- The `.qx` language: macros (`state`, `derived`, `load`, `effect`, `watch`, `mount`, …), blocks
  (`{if}`, `{for}`, `{switch}`, `{try}`), `on:` with modifiers, `bind:`, `class:`, `style:`, scoped
  `<style>`, several roots; readable ESM output with source maps (D12–D28).
- Diagnostics with fix-its and `qat check --json` (D26); the closure-rule lint (D14).
- Component events (`emits`/`emit`), children and slots (D15–D16); `render(App, root, { onError })`
  and error routing (D17–D18).
- The benchmark rewritten in `.qx` with the same memory as the raw-API version (D28).

## Phase 1 — the runtime core (2026-10-19)

- Signals, `computed`, `effect`, `watch`, `untrack`, `batch`, `root`, ownership and the lifecycle
  guarantees as tests.
- Deep reactive state over plain objects and arrays, with Map and Set in their own entry
  (`qat/deep/collections`) (D9, B4).
- Templates cloned from one `<template>`, event delegation, keyed lists by longest increasing
  subsequence, a swappable renderer interface, `define()` for custom elements (Phase 1
  decisions 12–15).
- Entry points by function, so an app pays for the syntax it uses (D1–D3); `selector()` for
  one-of-N selection (Phase 1 decision 20, D4).
- Within 5% of Solid on the in-repo js-framework-benchmark harness (D10).
