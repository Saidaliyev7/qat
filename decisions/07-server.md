# Decisions · Phase 7 — server rendering, resume, islands, edge, compress at scale

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: render modes, pwa, deploy adapters, delta navigation. Oldest first; every
entry is as it was written.

## 2026-10-20 · Phase 7 carry-over (source: the owner's Phase 7 message; closes the D157 open items)


- **D161 — A `load` key is reactive.** The key is a derived value: a change moves the load to the
  new key's entry and fetches once.
  - **Compiler (`.qx`):** the `key` of `load(fn, { key })` is a reactive region under B1, like
    `fn` (locals read as `x()`, any other identifier through `u(x)`). A function key stays as
    written. Any other key but a literal becomes a getter: `{ key: ['reviews', id] }` →
    `{ key: () => ['reviews', props.id] }`, and `{ key }` → `{ key: () => key() }`. Before, the
    array was evaluated once at setup: a prop was frozen there (the entry never changed while
    `fn` refetched into it), and an imported signal became `null` in the JSON. `.tsx` is
    unchanged (its reads are explicit).
  - **Runtime (`@qat/load`):** the key is called until it is not a function (a function key, a
    signal, the compiler's getter), and `keyOf` reads a signal anywhere in the key as its value,
    so `createLoad(fn, { key: ['user', id] })` with a signal `id` is reactive from plain JS too.
  - **Semantics, as tested:** exactly one refetch per key change (also when `fn` reads the same
    signal); the superseded request is aborted once its last subscriber leaves; the old key's
    entry keeps its data; the new key gets its own entry; loads sharing the new key share one
    request (dedupe). The `docs/load.md` example `key: ['reviews', id]` now works as written.
  - **Cost:** @qat/load 1,182 → 1,193 B (limit 1.5 kB). No other runtime byte changed; the
    js-framework-benchmark compiled output is byte-identical (it uses no `load`).
- **D162 — An arrow-wrapped source is an error, `QX-ARROW-SOURCE`, with the expression as its
  fix-it.** In `.qx`, `watch` and `derived` take the expression itself and the compiler makes
  the getter, so `watch(() => x, fn)` compiled to `() => () => u(x)` and never fired, and
  `derived(() => a + b)` held a function.
  - **Why reject, not accept:** one way per concept. Accepting both forms would make the
    getter a second spelling of the same thing in `.qx` and blur the line with `.tsx`, where
    the getter is the form. An error with a fix-it is what `className`/`onClick` get, and
    `qat check --json` carries the fix-it for agents.
  - **The fix-it:** the arrow's expression body, or the argument of a body that is a single
    `return`; any other function (a block, parameters, `async`) is called once in place:
    `watch((() => { … })(), fn)`, the same thing `migrate` writes for a `useMemo` block.
  - **The audit:** `effect`'s argument is the function itself and is printed as written (an
    effect returning a function returns its cleanup, legitimately); `load`'s function and a
    function key are printed as written, never wrapped again; `lazy` (with `on:`) is not built
    (D143) and is `QX-NOT-AVAILABLE`. Each has a corpus case.
  - **Open:** `watch(ref(x), fn)` watches the signal object (also never fires); not an arrow,
    so outside this rule.
- **D163 — The VS Code extension is packaged on every CI run, never published.**
  - **The manifest:** `packages/vscode` declares `engines.vscode` `^1.95.0`, `publisher` "qat",
    `repository`, `license` and a `LICENSE` file, plus a `package` script (`vsix` stays an alias).
  - **How it is packaged:** `package.mjs` runs `vsce package` in a staging folder whose manifest
    lists only what the extension ships, so no warnings are left. It starts vsce through node, not
    the `.bin` shim, which is a `.cmd` on Windows. Running `vsce package` by hand fails on purpose:
    in the root it reads the workspace manifest, and in the package it would walk the pnpm
    symlinks and drop the native binding. The README says so.
  - **CI:** the `vsix` job in `ci.yml` (Linux, macOS) uploads the `.vsix` as the run's artifact.
    `vsix:test` installs the package in a clean VS Code and passes.
  - **Open:** Windows packaging is untested here.

## 2026-10-20 · Phase 7a (source: the owner's Phase 7 message; qat-additions-prompt.md §6.2, §6.2.0, §6.2.1)


- **D164 — `@qat/vitals` is ≤ 650 B (owner; the spec's 300 B cannot hold the four metrics).**
  - **Measured:** 603 B gzip. The browser API names it cannot avoid (`largest-contentful-paint`,
    `PerformanceObserver`, `durationThreshold`, `visibilitychange`, `sendBeacon`,
    `hadRecentInput`, `interactionId`, …) take about 220–290 B by themselves.
  - **API:** `vitals({ endpoint, router? })`. The endpoint must be same-origin; it is checked at
    setup and there is no default. Nothing runs until `vitals()` is called.
  - **Route:** keyed by the route *pattern*, read through the router's `route()` signal passed as
    `router`. vitals imports no router and stays in layer 1. Without a router, the route is
    `location.pathname` with numeric and UUID segments written as `:id`.
  - **Metrics:** TTFB `responseStart`; LCP, the last candidate; CLS, the per-visit sum without
    input-driven shifts (session windows would cost +46 B); INP, the slowest interaction. A visit
    ends on a pattern change or when the page is hidden.
  - **Payload v1:** `{ v: 1, route, TTFB?, LCP?, CLS?, INP? }`, one `text/plain` beacon per visit,
    identifier-free, never retried. It is the data source for `qat budget` (Phase 8,
    docs/vitals.md).
  - **Tests:** examples/vitals-cases.
- **D165 — The first-party total (D3, 15 kB) measures what a typical app ships (owner).**
  - **Inside:** the core, router, store, load, form, head and federate.
  - **Outside:** opt-in packages (`@qat/vitals`, and, as they land, `@qat/resume`,
    `@qat/form/offline`, `@qat/router/speculate`). Each has its own size-limit budget and is
    reported apart, as the bridges already are.
  - **Measured:** 14,538 B with vitals outside (14,982 B with it inside).
- **D166 — `qat compress --pwa`: a route-aware service worker from compress's own route sets.**
  Without the flag the output does not change.
  - **Install:** the worker precaches the shell, `offline.html`, the manifest and its icons, the
    page's own assets, and the entry route's set. Each file is fetched with its SRI hash.
  - **Offline navigation:** a route whose whole set is cached gets the shell (matched with the
    router's own regex). Any other URL gets `offline.html`.
  - **Assets** are cache first, fetched with their SRI, so a tampered file is never cached.
  - **`load` GETs** follow the load's `stale`: within it the cache answers, after it the network,
    with the cache as the offline answer.
  - **Generated files:** the manifest comes from `index.html` metadata. An app's own
    `offline.html` or `<link rel=manifest>` wins. The registration is one inline script, hashed
    and nonced like the rest (strict CSP and SRI are tested).
  - **Size:** 3.64 kB gzip on the shop (≈ 1.8 kB logic; the rest is the precache and SRI data).
- **D167 — A load's `stale` reaches the worker through its request.** `@qat/load` sets
  `signal.qatStale` (+26 B; @qat/load 1,219 B). While a worker controls the page, the `--pwa`
  fetch hook sends it as `x-qat-stale`, so no cross-origin preflight is triggered, and the worker
  removes it before the request leaves. Rejected: extracting URLs at compile time (fragile), and
  caching every GET (it ignores `stale`).
- **D168 — Offline forms are `@qat/form/offline`, an opt-in entry (D165).**
  - **API:** `form(schema, { action, offline, name, onSubmitted, onFailed, queue })`. Submits
    POST the values as JSON; `f.queued` counts what waits; a 409 sets `f.error` with the
    server's message, and every other non-2xx goes to `onFailed`.
  - **The queue:** IndexedDB (`qat-form` v1). The lazy prompt's store adapter is not built (D143),
    so this is a minimal one.
  - **Replay** goes in order under the `qat-form` Web Lock, on `online` and at start from the
    page, and on Background Sync from the worker. Results go out on the BroadcastChannel
    `qat-form`.
  - **Size:** 2,092 B with the form core (limit 2.5 kB), outside the first-party total. It is kept
    out of the shared `qat` chunk, so routes that do not use it do not pay for it.
  - **Open:**
    - no idempotency key, so a lost response can be replayed twice;
    - worker-replay results with no page open are not kept;
    - the router's own route loads are not tagged with `stale`;
    - `qat-data` has no size or age limit;
    - federated remotes are not precached.
- **D169 — The server/client boundary is a set of `qat check` errors** (§6.2.0; no "use client").
  Every one is suppressible with `// qat-ignore CODE` or `package.json#qat.lint`.
  - **`QX-SERVER-DOM`:** a browser API in server-run code. Fix-it: wrap it in `mount()`.
  - **`QX-SERVER-INTERACTIVE`:** an interactive component (`on:`, `bind:`, `mount`, `idle`) on a
    server or static route. It is reported at the route's `mode`, with the fix-it `'island'`.
  - **`QX-SERVER-GLOBAL`:** a module-scope `store()`, `signal()` or `state()` that server-run code
    reads. It points at `store.scoped` and `provide()`. A read in a handler or `mount` is fine.
  - **`QX-CACHE-LEAK`:** a shared-cache load (`'static'` or a duration, since an edge cache is
    shared) that reads a `cache: 'user'` load. Fix-it: make it `'user'`.
  - **`QX-ROUTE-MODE`:** an unknown mode.
  - **`QX-ENV-PRIVATE`:** stays an error in every mode, until `compress` builds a server bundle
    that strips server-only code from the browser one. It is now also checked by `qat check`
    itself (it was dev/compress only).

  **What runs on the server** (docs/dev.md; the header of `packages/compiler/src/boundary.ts`):
  - On server/static/island routes, the server runs:
    - the route table, the page, its layouts and `catch:` pages, and their imports;
    - module top level, component setup and the markup's expressions;
    - `load` functions and keys, the route loads and guards;
    - callbacks called on the spot (`derived`, `untrack`, `watch`'s source, …).
  - `mount`, `unmount`, `idle`, `effect`, the `watch` callback, `on:` handlers and
    `typeof window` branches run in the browser only.
  - The check is lexical: a helper called from elsewhere is not followed.

  **The rest:**
  - **Where `mode` lives:** only on `page()`, as a string literal (default `client`).
  - **Island routes** render on the server, so every rule but the interactive one applies.
  - **The tests:** a 40-case matrix (5 rules × 4 modes × allowed/forbidden), 86 corpus tests in
    all, and CLI tests.
  - **Compiled output:** byte-identical for 33 files compiled four ways.
  - **Reachability:** the import walk is now the compiler's, shared with `qat check --unused`.
  - **`static()`:** cannot be an API name, since `static` is reserved in strict mode. The
    §6.2.0 rule about it is dormant until Phase 10b names that feature.
  - **Typed `href`s** may add `?…` or `#…` to a route path.
- **D170 — The core is trimmed to the app at build time (§6.2). Its units are modules plus
  build-time flags.**
  - **The units:** `dom.ts` is a barrel over `template`, `bind` (attr/prop/class/style), `events`,
    `content`, `branch`, `list` + `lis`, `render` and `selector`. Algorithms inside a kept module
    are gated by `__QAT_*__` flags (`src/flags.ts`); `packages/qat/units.json` is the catalogue.
  - **The builds:** `dist/` and `dist/min/` set every flag to its full value; `dist/units/` leaves
    them free.
  - **compress:** a scan pass reads every compiled module's runtime calls (and the arguments that
    pick an algorithm: `on`'s type and options, `list`'s key and index, `template`'s svg); then
    the build resolves `qat*` to `dist/units/` with those flags. What the reader cannot follow (a
    namespace import, a runtime function passed as a value, a computed event type) keeps everything
    it could reach. `dist/core.json` and `--analyze` show which units were kept and why;
    `--full-core` turns trimming off. Dev always loads the full core.
  - **Rejected:** a generated entry alone (it cannot remove algorithms inside kept functions),
    side-effect registration (it costs bytes in the full core), and shipping `src` (it loses
    property mangling, ≈ +200 B).
  - **Sizes:** full core 4,138 → 4,136 B, qat package 6,468 → 6,456 B (the event handlers share
    one `handle()`).
  - **Trimmed** (Rolldown, full core 4,060 B by that method):

    | app | trimmed core |
    |---|---|
    | static landing page | 1,572 B (target ≤ 2 kB) |
    | router-cases | 2,080 B |
    | plugins | 2,179 B |
    | benchmark | 3,105 B |
    | ui-gallery | 3,316 B |
    | shop | 3,650 B |
    | docs | 3,739 B |
    | federation shell | 3,765 B |

  - **The shop target (owner):** 3.5 kB becomes 3.65 kB. Its keyed `{for}` keeps the LIS (main
    §3); dropping the LIS and the fast paths would have reached 3.46 kB at the cost of row moves
    and the swap/clear fast paths.
  - **Federation:** `qat federate` writes `uses: [...]` into `qat.json`. A shell trims by the union
    of its remotes' uses, read at build time; an unreadable remote means the full core. A remote's
    own shared copy is always full. `checkUnits()` in the inline boot turns a remote that uses a
    unit the shell trimmed into a `QatFederationError` naming both, before the app starts.
  - **Tests:** every example's Playwright suite passes on its trimmed build
    (`scripts/e2e-trimmed.mjs`), and the benchmark apps ship the trimmed core. Rows 03 and 07 read
    over at 5 runs; at 15–90 runs they are noise (trimmed 1.001 vs full 0.996).
  - **Open:**
    - user Rollup plugins run twice (scan pass and build);
    - export-level units are never trimmed from shared federation copies;
    - compress (Rolldown) and size-limit (esbuild) measure the core differently (4,060 vs
      4,136 B).
- **D171 — Render modes: the server renders, the browser resumes, the DOM is never rebuilt
  (§6.2.0).** The design is `packages/server/DESIGN.md`.
  - **The modes** (owner): `'server'` and `'static'` render on the server, then ship and resume
    every component. `'island'` resumes only the components the compiler does not mark pure (no
    state, handlers, effects, loads or context, plain props); a pure one never runs in the
    browser. `'client'` is unchanged, and such routes never run on the server. `QAT_MODE` sets the
    default, for tests.
  - **String renderer:** `@qat/server` implements `Renderer` over light DOM-shaped nodes with an
    HTML serializer. Style attributes are left out (the strict CSP; the CSSOM sets them on resume).
    `define(…, { shadow: true })` is written as Declarative Shadow DOM.
  - **The server pass:** one synchronous pass in a per-request root, with `provide(LoadCache)`; a
    `store.scoped` store is per request. Setup and bindings run; `mount`, `effect` and `idle` never
    do. `<Head>` winners go into `<head>`.
  - **Resume:** a claim renderer takes the server node at each position instead of cloning. A
    failed claim clones fresh, so a client value that differs touches only its own nodes (tested).
    The router's first navigation runs as usual, with `postTask`/`startViewTransition` shadowed
    during the first pass, so the core and the router carry no resume code.
  - **What is serialized** (the owner's stop rule did not trigger): load results by positional id,
    route data by route-loader number, the matched chain's module URLs and the container id.
    Component state comes back by re-running setup. No node table and no ids on nodes:
    positions are the ids. The comment markers (`<!---->`, `<!--[-->…<!--]-->`, `<!--|-->`,
    `<!--,-->`, `<!--q:…-->`) are HTML, not state.
  - **Load options:** `cache: 'static' | '<n>ms|s|m|h|d' | 'user'` caches values, not HTML, since
    the pass is deterministic given its values; `'static'` is filled at build into `cache.json`.
    `then: 'user'`. `stream: 'critical'` blocks the first chunk; other loads stream as
    `<script type="qat/data" for id>` chunks in completion order.
  - **Prioritized resume:** `page(p, { resume: [...] })` resumes at component granularity. The
    rest gets `aria-busy` and resumes in ≤ 8 ms idle slices; an inline bootstrap queues and
    replays its events. Measured at 6× CPU: the listed search box is ready in about 5 ms at 50
    cards and about 10 ms at 4,000 (one pass: about 400 ms).
  - **Carried into SSR** (one test each): `<Head>`; `redirect` → 302 and `notFound` → 404;
    `{try}` → catch branch on the server, retry in the browser; parallel layout loads; a failed
    load → the catch page with a 500. The image pipeline does not exist yet, so there is no
    `<picture>` test.
  - **Adapter interface:** `createHandler({ app, template, … }) → (Request) => Promise<Response>`.
    The node side is `serveStatic` and `listen`. `qat compress` writes `dist/server/entry.mjs`;
    `qat preview` serves through it; `qat dev` renders server routes client-side and says so.
  - **Measured:**
    - the shop passes its full suite in server, static and island modes (23 passed each; the
      skipped tests are dev-only and `--pwa`);
    - Lighthouse 100/100/100/100 for the server-rendered home, on throttled mobile; its touch
      targets were enlarged to 24 px for it;
    - the compiled benchmark output is byte-identical; the core 4,136 B (unchanged);
    - router 2,878 B; `@qat/load` 1,369 B (the seed hook); first-party total 14,733 B.
  - **Sizes (owner, D165):** `@qat/resume` ≤ 2.5 kB (2,480 B). With `/later` it is ≤ 3.1 kB, and
    `/element` (DSD) ≤ 2.55 kB. All are opt-in, paid only by non-client routes. `@qat/server` is
    7.7 kB, server-only.
  - **Open:**
    - island mode does not run pure components but still ships their code (that needs
      cross-file pruning in the bundler);
    - positional load ids shift if the client creates a different set of loads;
    - loads inside shadow-DOM elements are not resumed;
    - `transition:` enter animations run on resumed elements.
- **D172 — `QX-SERVER-INTERACTIVE` is a warning (owner, with D171).** It is no longer an error,
  since server and static routes ship their components. It fires only where `mode: 'island'`
  would save JavaScript: the route reaches pure components that island mode would never run. The
  warning names them, and the fix-it sets `'island'`. `QX-SERVER-DOM`, `QX-SERVER-GLOBAL` and
  `QX-CACHE-LEAK` stay errors.
- **D173 — The docs site's total budgets grow with its pages.** Every `docs/*.md` is a chunk and
  an index entry, so each page past 19 adds 3 kB to the site-JS limit (120 kB at 19) and 2 kB to
  the search-index limit (40 kB). A route's first load (< 60 kB) is the fixed gate.

## 2026-10-21 · Phase 7b (source: the owner's Phase 7b message; additions §6.2.1)


- **D174 — 7a's second wave is built inside 7b (owner).** 7a was accepted before its second wave
  ran: speculative navigation, the edge and static adapters with `qat compress --static` (and the
  docs site's switch to it), progressive forms and federation SSR. They are built alongside 7b's
  items, and `phase-7` is tagged only when all of them are done.
- **D175 — The config policy (7b §11): there is no config file.**
  - **Behaviour options live in code:** `router(...)`, `page(...)`, `load(...)`, `federate(...)`.
  - **Small project settings** live in `package.json#qat`: `adapter`, `base`, `plugins`, `lint`,
    and `site` (the site's URL for `sitemap.xml`; added by the owner, 2026-10-21).
  - **One-off choices are CLI flags:** `--pwa`, `--static`, `--audience`, `--base`, `--lib`,
    `--compare`, `--sign`, …
  - **Standard ecosystem files are read as they are:** `.env*`, `browserslist`, `tsconfig.json`,
    `postcss.config.*`, `qat.federate.js` (the federation manifest, D-federation), `csp.json`
    (an output), `qat.shake.json` (a library's declaration).
  - **Rule:** a feature that seems to need `qat.config.*` stops and is reported to the owner
    instead.
- **D176 — Every machine-readable output carries `$schema` and `version`; the schemas are
  `@qat/schemas`.**
  - **The envelope:** `"$schema": "https://qat.dev/schema/<name>/v<n>.json"` and an integer
    `version`, written first by `stamp()`. Bare arrays and maps move under a key at v1
    (`check --json` → `diagnostics`, `explain --json` → `components`, `env --json` → `variables`,
    `cache.json` → `entries`), so the envelope never mixes with data.
  - **The 15 formats:** `qat.json`, `env.json`, `csp.json`, `audit.json`, `core.json`,
    `manifest.json`, `server/routes.json`, `server/cache.json`, `report.json`, `proof.json`,
    `check`, `unused`, `explain`, `variables`, and the vitals beacon. `snapshot` is reserved for
    Phase 8.
  - **Older versions are readable forever:** an unversioned file is v0; `readManifest()` upgrades
    step by step and refuses a newer version; a version is never removed. Readers in the runtime
    accept both forms.
  - **Signing:** `packages/toolchain/src/sign.js` signs ed25519 over the canonical JSON, with an
    in-file `signature`. `qat federate --sign` and `qat verify <file> [--key]` use it. Trust comes
    only from the key the verifier is given; the federation boot does not verify (byte budget).
  - **The vitals beacon** carries `$schema` and `version` too, as the owner's list requires:
    `@qat/vitals` 603 → 635 B (limit 650 B), +56 B per beacon. Earlier `v: 1` beacons stay
    readable.
  - **Tests:** every JSON file in the builds of the shop (client, server, static), ssr, docs and
    federation validates (`schemas-emitted.test.ts`); 114 schema tests check the small validator
    against Ajv.
  - **Open:** `qat migrate --json` and the MCP tool results are not versioned. External scripts
    reading `check --json` as an array break.
- **D177 — Audience builds, locale-split messages and semantic shaking are compile-time
  mechanisms (§6.2.1).** No runtime byte was added.
  - **Compiler facts:** every compile returns `meta.facts`: third-party calls with their
    constant arguments, `t()` keys, and links. What the reader cannot follow counts as a
    whole-package use.
  - **Audience:** `page(p, { audience: [...] })`; `qat compress --audience <name>` → `dist/<name>/`.
    - Pages the audience lacks are cut from the route table before anything compiles, and a
      layout goes when all its pages do. What only they reach is absent, not hidden (grep-proven,
      runtime units included).
    - `QX-AUDIENCE-LINK` reports a link from shipped code into a cut route; `qat check` reports it
      per audience and `compress` fails on it. `QX-AUDIENCE-VALUE` reports a non-literal list.
    - Each audience has its own SRI, CSP and audit files plus `audience.json`, which lists only a
      count of the removed routes.
    - An unknown `--audience` name is an error.
  - **Locales:** by convention `locales/<locale>.json`, with no setting.
    - Each chunk that asks for keys gets its own message file per locale, registered with its SRI
      through `__qat_i18n`. A non-literal key gives that chunk the whole dictionary.
    - `dist/i18n.json` maps routes × locales and lists missing keys (compile errors come with
      `qat/i18n`, Phase 9). `negotiate()` reads `Accept-Language`.
    - The test fixture: examples/bundle-cases.
  - **Shaking:** only libraries with `qat.shake.json`. Its flags are replaced inside that library's
    files only, and its call rules keep what the app's constant arguments need.
    `dist/shake.json` explains each flag. A library without the file is untouched.
  - **Open:**
    - viewport preloading loads message files early (active locale only);
    - `@qat/server` does not yet use `i18n.json`;
    - `--pwa` does not precache message files;
    - federation's shared packages are not shaken.
- **D178 — Speculative navigation is an opt-in entry the compiler imports (§6.2).**
  - **Opt-in:** `page(p, { load, speculate: true })`; the `load` must be idempotent.
  - **The router core pays 0 B** (2,878 → 2,877). For a table with `speculate: true`, the
    compiler rewrites `router(table)` to `__qat_speculate(router, table)` from
    `@qat/router/speculate` (1,444 B, outside the total, D165). Server builds never do this.
  - **The detached build:** `hold(fn) → [result, commit]` in `qat/schedule` (+33 B to the qat
    package, 6,489 of 6,500 B; 0 B in the core entry). Setup and bindings run at once; `mount` and
    effects wait for `commit()`. Rejected: a holdable `mountScope`, which was +22 B in the core.
  - **Using a held tree:** it is built under its layout's owner, so `inject` works, and used only
    when the page, the layout instance and the data match at the click. The navigation adopts the
    prefetch's `load`, so there is never a second load.
  - **The rules:**
    - at most 2 held trees, LRU;
    - dropped after 30 s, when the layout unmounts, or on `saveData`, 2g, `deviceMemory` ≤ 1 GB or
      critical CPU pressure;
    - never for `defer`, guarded, `prefetch: false` or non-client routes, so it does not overlap
      delta navigation;
    - no events and no effects before the commit.
  - **`<Head>`** picks its winners at mount (+4 B, 397/400), so a held page's title wins after
    its commit.
  - **Measured** (3,000-row page, preview build, median of 7): click → commit 16.5 ms speculated
    vs 41.6 ms normal; click → paint 64.6 vs 85.4 ms. The commit itself takes about 1 ms vs
    9–14 ms; the rest is the view transition's frame and the browser's paint.
  - **Open:**
    - a page whose layout is not on screen yet is not speculated (that needs the router's private
      outlet);
    - an `import()` of a loaded module costs about 15 ms on normal navigations (a router-core
      cache would cost bytes);
    - headroom is thin: the qat package has 11 B left, `@qat/head` 3 B.
- **D179 — `qat compress --base <path>` (7b §9) costs no router byte.**
  - **The setting:** `--base`, else `package.json#qat.base`, else `/`. A base is a same-origin path
    (`/shop/`) or `./` for relative URLs; anything else is refused with a fix.
  - **What gets the base:** every URL compress writes. That covers the entry, preloads,
    stylesheets, import-map SRI keys, the federation boot, the `--pwa` worker scope, manifest and
    offline page, and the server build. In HTML and CSS, only root-absolute URLs naming a file in
    `public/` are rewritten.
  - **The router:** `compileRoutes(…, { base })` prefixes the top-level table keys, `redirect()`
    literals, guard redirects and the `to.*` helpers, so the router has no base code. A relative
    build computes the prefix from the routes chunk's URL, on line 1.
  - **Also new:** `import.meta.env.BASE_URL`; `qat preview` reads the base from the build. A
    relative base with server-rendered routes is an error.
  - **Tests:** the shop's suite passes under `/shop/` (preview 30, server 23, static 23).
  - **The harness:** the official benchmark's `relative-assets.mjs` is deleted; the harness app
    sets `"qat": { "base": "./" }`.
  - **Open:**
    - hand-written `href="/x"` / `fetch('/x')` are not rewritten (use `to.*` and `BASE_URL`);
    - a relative base cannot serve deep links;
    - `qat dev` ignores the base.
- **D180 — The official benchmark has seven frameworks; the two React columns are two builds
  (D151).**
  - **The seventh:** the harness's own `react-compiler-hooks` at the pinned commit (React 19.0.0 +
    babel-plugin-react-compiler 19.0.0-beta, December 2024), unchanged, next to `react-hooks`
    (React 19.2.0). Every table names the build of each column.
  - **Installs:** every install the script runs uses `--ignore-scripts`, and all eight `@qat`
    packages are vendored (the 0.9.0-rc.1 tarball names had broken the earlier vendoring).
  - **Smoke** (1 iteration, busy machine, not results), weighted CPU geometric mean:

    | Solid | Qat | Svelte | Vue | React Compiler | React hooks | Angular |
    |---|---|---|---|---|---|---|
    | 1.09 | 1.14 | 1.14 | 1.14 | 1.44 | 1.48 | 1.75 |

    Size/first paint: Qat 1.00, the smallest.
  - The full idle-machine run stays the owner's (D155).
- **D181 — Toolchain gaps (7b §10), and `migrate --config` (§12).**
  - **`import.meta.glob`:** a transform-time expansion into plain imports, the same in dev and
    compress.
    - The default is lazy; `{ eager }`, `{ import }` and `?raw` are the options.
    - A non-literal argument is `QX-GLOB`.
    - It is typed by a generated `glob.d.ts`, written only when used.
  - **Workers:** `new Worker(new URL(…, import.meta.url))` (and `SharedWorker`) is its own entry, a
    hashed file with its own copy of qat, since it runs in its own realm.
    - Its SRI is recorded in `manifest.json` and the import map, and `csp.json` gains
      `worker-src 'self'`.
    - In dev a worker has no import map, so its bare imports are resolved on the server.
  - **The server target** is `dist/server/` (D171), which every adapter starts from.
  - **`qat compress --lib`:** `src/index` → ESM + `.d.ts` + `custom-elements.json`.
    - The manifest is the standard Custom Elements Manifest from `define()` (attributes,
      properties, `emits<…>()` events); its own `$schema`, not a qat.dev one.
    - Dependencies stay external; each component's `<style>` registers itself.
    - examples/lib-elements is consumed by a React 19 app (examples/lib-react) through Custom
      Elements, tested.
  - **`qat migrate --config webpack.config.js | vite.config.* | react-scripts`:** reads the config
    statically and never runs it. Each section is mapped, convention (delete it) or MANUAL.
    - **What it writes:** `index.html`, `package.json#imports` (and the `#name` rewrites), `.env`
      (PUBLIC_ names), script flags, `qat.base`/`qat.plugins` and `qat.federate.js`.
    - **The old file** is removed only when nothing is manual. `qat dev` now honours
      `package.json#imports`.
    - **Coverage:** Conduit (CRA, `--config react-scripts`) 14/14; a realistic webpack config
      (examples/migrate/webpack-dashboard) 26/29. Manual: the `@svgr` rule, Sentry's plugin and
      `performance`.
  - **Open:**
    - glob types merge the same relative pattern from two folders;
    - worker edits are not hot-updated;
    - `--lib` reads props of `function` components only;
    - `migrate --config` does not follow mutations after the literal and takes the production
      branch of a condition.
- **D182 — Progressive forms and federation SSR (§6.2.0; 7a gaps, D174).**
  - **Progressive forms** add no API.
    - **The markup:** on a server-rendered route the server writes
      `method="post" action="<page>?qat-form=<n>"` and each field's `name`/`type`/value.
    - **The no-JS path:** a native POST re-renders with the posted values and validates each
      field with HTML's constraint rules plus the schema's `validate` (one shared table of 49
      cases, checked against Chrome). Invalid → 422 with the errors. Valid → the form's own
      `f.submit(handler)` runs on the server; `navigate(to)` there becomes a 303, otherwise a 303
      back to the page. A cross-site `Origin` gets 403.
    - **With JS** the same nodes resume as the reactive form, keeping what was typed.
    - **Cost and packaging:** `@qat/form` +65 B (1,205 B); the server side is `@qat/server/form`,
      server-only. `docs/form.md` names this the default for public-sector forms.
  - **Federation in SSR** is declared in code: `remote(name, path, { ssr: 'import' | 'fragment',
    timeout })`. A remote's expose becomes `{ client, server, fragment, modules }` in `qat.json`.
    - **`'import'`:** the shell's server imports the remote's server module, bound to its own
      `qat`/`@qat/*` copies.
    - **`'fragment'`:** an ESI-style `<!--qat:remote:name-->` filled from the remote's
      `/__qat/fragment` within the timeout (default 1,000 ms).
    - **Fallback:** a late or failed remote renders in the browser.
    - **Resume:** a remote's route numbers carry its name (`'payments:0'`).
    - **Cost:** `@qat/federate` 1,954 B. Server code lives in `@qat/server/federate`.
    - **Tests:** examples/federation, one remote by import, one by fragment, a timeout fallback,
      client-only remotes.
  - **Resume fix:** a defined custom element's children are never claimed (+11 B).
  - **Open:**
    - no CSRF token, only the `Origin` check;
    - form ids are positions;
    - `@qat/form/offline` routes must stay client (not enforced);
    - fragments carry no cookies or shell context, and drop the remote's `<Head>`;
    - a redeployed remote is picked up only after a server restart;
    - `AsyncLocalStorage` needs `nodejs_compat` on Workers.
- **D183 — The docs site's size gates measure code; its content is reported (owner; replaces
  D173).** Every `docs/*.md` page is its own chunk (`{ slug, title, description, html }`), and a
  prerendered page's HTML holds its article, so Phase 7's docs growth failed gates meant for code.
  - **Gated:** the site's code (layouts, router, runtime, search, playground pages) < 45 kB gzip
    (35.4 kB when set). Each route's first load without its own content (its HTML document and
    docs chunk) < 60 kB: 33.6–38.9 kB.
  - **Reported, not gated:** the docs text (104.5 kB over 21 pages), the search index (49.2 kB,
    loaded on the first search) and each route's own content (7–30 kB).
  - Lighthouse stays 100 on all 25 pages in both schemes.
- **D184 — Deploy adapters, `qat compress --static`, the sitemap (7a §2; 7b §14).**
  - **The adapters,** chosen by `package.json#qat.adapter`:
    - **`node`** (the default): `dist/server/entry.mjs`; env from `process.env` at start.
    - **`edge`:** `dist/_worker.js` (a Cloudflare module worker over `env.ASSETS`) and
      `dist/server/fetch.mjs` (generic `{ fetch }`). Both are self-contained with no Node import
      (tested), and take their env from the platform at the first request.
    - **`static`:** files only, `--static` implied. `dist/<path>/index.html`, `404.html` from
      `'*'`, and `200.html` only when a route is left to the browser. Env from the build machine,
      with missing names logged.
    - Each adapter fills `#qat-env` before the app's modules run. Pages prerendered at build use
      the unfilled shell, so no build value ends up in a node or edge page.
  - **`--static`** prerenders every `'static'` route (and server/island ones under the `static`
    adapter) complete, with resume state: `createHandler({ prerender })`. Guarded routes and
    routes with params but no `paths` are skipped, and the reason goes into `dist/static.json`
    (schema `static` v1). `qat preview` serves a static build the way a static host does.
  - **Entries:** `page(p, { paths })` (a list or a function) is the one way to declare a route's
    entries. It is types-only in the router, 0 B at runtime.
  - **The sitemap:** `sitemap.xml` lists every param-less route plus the `paths` entries, never a
    guarded route or `'*'`, and only pages that answered 200. The site URL comes from
    `package.json#qat.site` (owner, D175) or `--site`. A `robots.txt` gets its `Sitemap:` line.
  - **The docs site** is built by `--static` with the `static` adapter (`mode: 'static'` routes,
    `paths` for docs pages). Phase 6's headless-Chrome prerender and `boot.js` are gone, which
    ends D153's no-hydration stopgap. verify-prerender passes on 25 routes, also failing if
    resume removes a body element; Lighthouse is 100 everywhere.
  - **Resume fix:** list rows with several root nodes. `@qat/resume` is at its 2,500 B limit
    after three equivalent rewrites in claim.ts.
  - **Open:**
    - the edge build has no progressive-forms or federation preamble (`node:async_hooks`), so
      no-JS POSTs are not answered on edge;
    - a federated shell gets no deploy step;
    - app plugins' emitted assets land in `dist/server` under node and edge.
- **D185 — The compress core (§6.2.1): exact route sets, content addressing, incremental and
  provable builds.**
  - **Per-route sets** replace the shared-chunk heuristic. Modules are grouped by route-set
    intersection; one under 3 kB minified is merged into its most common requester of the same
    set; `page()`/`lazy()` targets stay separate. `--analyze` shows each route's set and the rule
    that placed each module. A Playwright test checks that the network loads exactly a route's set
    and that every chunk of it is preloaded.
  - **Content addressing through the import map:** chunks import each other by module id, the map
    names the hashed files, so an edit re-addresses only the chunks containing it. On the scale
    app a returning visitor re-downloads after one edit:

    | edit | before | after |
    |---|---|---|
    | a leaf component | 99.4 % | **0.11 %** (1 file, 1.4 kB) |
    | the shared header | 99.4 % | **0.12 %** |
    | a store | 99.4 % | **0.12 %** |

    The price: `index.html` carries the map (81 kB gzip vs 61 kB), and total JS is +9 % (smaller
    chunks compress less well).
  - **Incremental `compress`:** a cache in `node_modules/.qat/compress`, keyed by content hash and
    compiler version, safe to delete; `--no-cache` turns it off. On the scale app:

    | build | time |
    |---|---|
    | clean | 3.17 s (3.06 s before 7b) |
    | nothing changed | 0.63 s |
    | one component changed | 0.69 s (0.57 s in a warm process) |

    **The < 0.5 s target is missed.** The hot spot: Rolldown links and minifies all 1,106 chunks
    again (about 0.29 s), and SRI, sizes, budgets, report.json and proof.json over 1,000 routes
    take another about 0.28 s.
  - **Deterministic output:** no timestamps, fixed order, content-only hashes, relative paths, and
    server bundles without debug regions. `scripts/ci/deterministic.mjs` builds twice in two fresh
    directories and diffs (empty), and CI does it on Linux and macOS and diffs across them.
  - **`dist/proof.json`:** the commit, the toolchain versions, the lockfile hash and every file's
    hash. `--sign key.pem` signs it with ed25519 (sign.js, D176); `qat verify` checks it.
  - **`dist/report.json`:** per route its set, sizes, runtime units, dependencies, i18n keys and
    env names. `--compare` (default: the last build's report) prints the diff, and
    `qat compare a b [--markdown]` diffs two reports. `--fail-on size|deps|budget` sets the exit
    code. A GitHub Action template posts the diff (template only).
  - **The dev overlay** and `__qat.explain()` show the current route's production set and size,
    updated on HMR.
  - **`--stream`** is deferred: the adapters write a finished `dist/`, and nothing consumes chunks
    route by route.
  - **Merge fix:** with per-route sets an entry's static imports are separate chunks. Their CSS is
    the first paint's, inlined into `index.html`; it had become a JS-loaded file.
- **D186 — Delta navigation, SSR at scale, and the resume and SEO diagnostics (7b §8, §14, §15).**
  - **Delta navigation:** after the first page, a link to another server-rendered page asks once
    with `Accept: application/qat-delta`. The server sends the route data the browser lacks, the
    loads of the part that renders anew, and that part's HTML when the layout changes. The browser
    applies it through the claim pass, and the view transition still runs.
    - `/users/1` → `/users/2` is about 260 B and touches only the changed texts and attributes.
    - Pages that cannot render answer 204 and fall back to a client render; `keep` and
      `speculate` pages never ask. A response with a per-user or uncached value is
      `private, no-store`.
    - **Packaging:** opt-in entries `@qat/resume/delta` (with resume 3,044 B) and the server-only
      `@qat/server/delta`. The node handler is wrapped by `withDelta` and `withSeedCheck`.
  - **The diagnostics:**
    - `QX-RESUME-LARGE-SEED`: a route's serialized seeds over 50 kB; it suggests deferred
      streaming, chunking or `cache: 'user'`.
    - `QX-RESUME-STRUCTURE`: a `cache: 'user'` load drives a structural `{if}`/`{switch}`, which
      must then render client-side.
    - `QX-SEO-CLIENT-ONLY`: crawler-invisible client-only content on a server or static route; it
      suggests server content or `stream: 'critical'`.
    - **Fixed on the way:** a load settled between the markup and the state went into the seed
      while the HTML showed its skeleton; it now streams.
  - **SSR at scale** (103k-line app; Node 22; Chrome median of 3):

    | metric | server | island | target |
    |---|---|---|---|
    | render, typical route, p50 / p95 | 13.1 / **26.4 ms** | 11.8 / **18.5 ms** | p95 < 50 ms ✔ |
    | resume, largest route, one pass | 64 ms | 83 ms | |
    | resume with `resume: ['.search']`, first pass | **19.5 ms** | **17.9 ms** | < 100 ms ✔ |
    | first interactive element at 4× CPU, one pass / prioritized | 366 / 177 ms | 363 / 171 ms | |
    | seed of the largest route, `/big` → after the warning's remedy | 200 kB → **9.7 kB** | same | ≤ 50 kB ✔ |
    | memory per request, 100 concurrent | ~1.1 MB | ~1.35 MB | |

    At 4× CPU the prioritized first pass waits for the route's 300-component module graph to
    arrive and run. That is the hot spot; splitting the header into a lazy chunk would be the
    remedy, not done.
- **D187 — A load settled when the state is written is a seed (fixes D186's "streams" change).**
  - **What was wrong:** the server DOM stays reactive until it is serialized, so a load that settles
    after the pass is already in the HTML. Streaming it made the browser start on `loading` against
    markup that showed the value, and rebuild the node. Federation SSR caught it.
  - **Also fixed:** the shell server shares `@qat/resume/delta` with remotes.
  - **Re-measured** (SSR at scale; results/phase-7b-ssr.json; Chrome, the machine warmer than for
    D186's run):

    | metric | result | target |
    |---|---|---|
    | typical route p95 render | 22.4 ms (island) | < 50 ms ✔ |
    | largest route, prioritized first pass | 62.5 ms (one pass: 105.6 ms) | < 100 ms ✔ |
    | first interactive element at 4×, prioritized | 268–282 ms | |
    | memory per request | ~1.2 MB | |

  - **Missed:** `/big/fixed`'s seed is 200 kB again (target ≤ 50 kB). Its remedy load settles from
    memory before the state is written, so it is a seed. Data that arrives over the network would
    stream. Making `stream: 'deferred'` stream even a settled load needs its markup to render the
    skeleton instead of the value. That is open, with the warning (`QX-RESUME-LARGE-SEED`) still
    printed for the route.
