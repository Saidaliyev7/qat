# Decisions · Phase 6 — launch: tools, security, accessibility, docs, benchmarks

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: mcp, lint and format plugins, the editor, releases. Oldest first; every
entry is as it was written.

## 2026-10-20 · Phase 6 decisions carried out before 6a (source: the owner's Phase 6 message)


- **D118 — The playground compiler: the parser's WASM in its own file, the compiler loaded on the
  first edit.**
  - **Files:** `dist/browser/qat-compiler.js` is 367 kB (100 kB gzip); `dist/browser/oxc-parser.wasm`
    is 1,471 kB (485 kB gzip), exported as `@qat/compiler/browser/oxc-parser.wasm`. They replace
    one 2.33 MB file (774 kB gzip) with the WASM inlined as base64, which gzip could not undo.
  - **Loading the parser:** the parser is compiled while it downloads, with
    `WebAssembly.compileStreaming(fetch(url))`, and the compiled module is handed to oxc's runtime.
    The runtime instantiates it itself with its own imports, so `instantiateStreaming` cannot be
    called directly; `compileStreaming` is the streaming half of it. The browser caches the file
    and its compiled code. A server that does not send `application/wasm` gets the buffered path.
  - **Override:** `globalThis.__QAT_PARSER_WASM__` (a URL, bytes or a `WebAssembly.Module`) points
    the compiler at the parser elsewhere; the Node test uses it to hand over the bytes.
  - **Page:** `examples/playground` serves the sample's output compiled into the page and loads the
    compiler on the editor's first focus or edit.
  - **Measured** (Chrome, cold cache, gzip on the wire): the page is 4.4 kB before the first edit.
    The first compile comes 37 ms after the first edit unthrottled, and 704 ms on Fast 4G
    (9 Mbps, 60 ms). A second visit takes both files from the cache (tested).
- **D119 — The first dev page: profile, then preload, a pool, a disk cache, HTTP/2 (no bundling).**
  The remedy order of D115, measured at each step on the scale app (`/p500`; 870 ms in Phase 5,
  Playwright `goto` → `<h1>`):
  - **The compiler.** A profile put 41% of a compile in the AST walk. Child lists are now computed
    once per compile (`settle()` once the tree is final: after parsing and `.tsx` lowering), and
    sorted only when out of order. The parser hands over its AST without JSON (oxc's raw transfer,
    in Node). `checkEnv` skips files that never mention `import.meta.env`. 300 components:
    539 → 315 ms on one thread; the full corpus is unchanged.
  - **`modulepreload` for the first page.** The route table's entries now list their layouts
    (`RouteInfo.layouts`). Dev matches the URL, collects the static import closure of the entry,
    the layouts and the page (and the runtime that compiled components import), and puts one
    hint per module after the import map. A federation shell gets none: its import map is made
    at boot and must come first. The server starts compiling the set as soon as the page is
    requested.
  - **A compile worker pool** for projects of 50+ components per worker, at most 4. On this
    machine: 1 worker 317 ms, 2 → 168, 4 → 132, 8 → 174; past four, each compile slows from
    1.05 to 3.9 ms. Workers start after `listen`, so the time to `ready` is unchanged. The
    results are identical (tested).
  - **A disk cache of compiled components**, `node_modules/.qat/transform/<sha1>.json`, keyed by
    the compiler build (its path, size and mtime), the options and the source. A `.tsx` whose
    stylesheet is imported `with { scope: 'component' }` is not cached: its output depends on
    another file. `qat dev --force` clears the cache; past 20,000 entries it starts over.
  - **HTTP/2:** `qat dev --https` uses `node:http2` over TLS, with `allowHTTP1` for the `ws` HMR
    socket. The certificate is given, or kept in `node_modules/.qat/dev-cert`, made once with
    openssl (mkcert can write a trusted one there).

  Result (in page / with driver):

  | Start | HTTP/1.1 | HTTP/2 |
  |---|---|---|
  | Later starts | **182 / 216 ms** | 189 / 226 ms |
  | First start on a machine | 385 / 419 ms | 368 / 418 ms |

  The target (< 300 ms) is met on later starts. The first start stays an open issue: compile
  about 130 ms, render 70 ms, module evaluation the rest. Dev stays unbundled.
- **D120 — Migrate: route guard wrappers and `HashRouter` are dictionary entries.**
  - **Guard wrappers:** a component that renders `<Route {...rest}>{children}{cond && <Redirect to>}</Route>`,
    used only as a route inside `<Switch>`, becomes `guard(() => !cond, page(…), { redirect })`
    at each use, with the use's props substituted into `cond` and the wrapper's definition
    removed.
    - Condition names imported in the layout's file are imported into routes.js, and the entry
      counts as automatic.
    - A name local to the layout component is written as is under a `// TODO:qat` naming it, and
      counts as left. A guard runs before any component, so no mechanical rewrite can reach a
      component's local.
  - **`HashRouter`:** counted as automatic. Links `/#/x` become `/x`, and the entry gets
    `if (location.hash.startsWith('#/')) history.replaceState(…)` before `render`, so old URLs
    and bookmarks keep working.
  - **Conduit:** 291/303 (96%, 12 left) → 293/299 (98.0%, 6 left: 5 guard values and 1 `NavLink`)
    to `.tsx`; to `.qx` 293/300 (97.7%, 7 left). The totals shrink because the wrapper
    definitions no longer count their inner `<Route>`/`<Redirect>`.
    `benchmarks/migrate/realworld-phase6-*.json`.

## 2026-10-20 · Phase 6a (source: the owner's Phase 6 message)


- **D121 — TypeScript 7: the native compiler for `qat check` and `qat dts`; `qat lsp` as the editor
  path.** TypeScript 7's package has no JavaScript compiler API (its main export is the version).
  - **Detection:** `typescriptMajor(root)` resolves `typescript/package.json` from the project.
  - **Check on 7.x:** `qat check` opens the native API server (`typescript/unstable/sync`) on a
    virtual config. It holds the project's options (tsconfig.json over the defaults, written back
    to JSON), with each `.qx` listed as `<name>.qx.tsx`. The file-system callbacks serve the
    shadow from memory, and `import './x.qx'` resolves to it (TypeScript adds `.tsx` to an
    unknown extension). Diagnostics map back through the shadow's mappings; a position in
    generated code is dropped, as Volar drops it. No worker shards: the native checker is
    parallel itself.
  - **Declarations on 7.x:** the API server cannot emit, so `qat dts` runs the project's TS 7
    `tsc` on a mirror (`node_modules/.qat/dts-mirror`: shadows written out, other sources, JSON
    and `.d.ts` copied) and places the same files as before.
  - **Classic API everywhere else:** Volar, the LSP and the 5–6 check use `src/ts.ts`: the
    project's TypeScript when it has the classic API, else `typescript-6` (`npm:typescript@6.0.3`),
    which `@qat/language` now depends on. The `typescript` peer is optional. The server ignores
    an editor `tsdk` without `typescript.js` (a TS 7 tsdk).
  - **Tests (`packages/language/test/ts7.test.ts`):**
    - the Phase 2b corpus (100 files) gives the same file, line, column and code under 6 and 7,
      with more than 90% of the messages identical
    - `qat dts` writes the same files under both
    - the LSP suite runs in a TS 7 workspace too (with a TS 7 `tsdk`)
  - **Editors:** TypeScript 7's language service is native (`tsc --lsp`) with no plugin API, so
    `@qat/typescript-plugin` stays for 5.x–6.x. Under 7, `.ts`/`.tsx` files see `.qx` types
    through `qat dts` declarations, and `qat lsp` is the primary path.
  - **Scale app `qat check`:** TS 6 9.0 s (Phase 5: 11.1 s; the D119 compiler gains) against
    TS 7 4.6 s, with the same result: 0 errors in 1,301 files.
- **D122 — `qat migrate --keep-unconverted`: what still holds React runs as a React island.**
  - **What is bridged:** after conversion, a component file that still contains React (unresolved
    constructs) or a `// TODO:qat` keeps its original as `<name>.react.<ext>`, with a
    `/** @jsxImportSource react */` pragma. Its migrated name becomes a wrapper:
    `export const X = island(React_X, { createElement, createRoot })`, with `render` and
    `unmountComponentAtNode` for React 17, chosen from package.json. Its TODOs are kept as
    comments. Exceptions: the layout holding the routes (it hosts the outlet), the entry, and
    modules with no component export.
  - **What comes along:** the island's local imports that had React constructs get `.react` copies
    of their originals, recursively. A module with none (a store, types, services) is shared, so
    an island reads the app's one store.
  - **`island()`** (`@qat/bridge-react/island`, 246 B of a 300 B budget; qat not counted)
    renders into `<qat-island style="display:contents">`. One effect spreads the props: reading
    every getter subscribes to each. Callbacks pass as they are; Qat children are not passed. It
    unmounts with its owner.
  - **The toolchain:** `*.react.tsx`/`*.react.jsx` are compiled with React's automatic JSX
    (esbuild) in `qat dev` and `qat compress`. `qat check`'s compiler pass skips them; TypeScript
    checks them through their pragma. `qat compress` defines `process.env.NODE_ENV` as
    `"production"`.
  - **Guards and packages:** an unwritten guard value becomes an open guard with one console
    warning, so the app runs. `--write-package` keeps React and the packages the islands import,
    and still adds the Qat replacements.
  - **On Conduit (RealWorld)**, run end to end in Chrome with the API stubbed locally:
    - the header (NavLink) runs as a React 17 island; everything else is Qat
    - the home page renders the stubbed feed and tags, with no errors
- **D123 — `qat migrate --ai` goes through the running `qat mcp`.** `qat mcp` listens on a local
  socket (`node_modules/.qat/mcp.sock`; a named pipe on Windows).
  - **The flow:** `qat migrate --ai` sends it each `// TODO:qat` with its context: the file, the
    island's React original, the dictionary section of docs/README.md and the project's AGENTS.md.
    The server asks the connected agent through MCP `sampling/createMessage`. The CLI shows the
    proposal as a line diff, applies it on `y` (or `--yes`), and runs `qat check` at the end.
  - **Requirements:** the client must support sampling, else a message says so. Nothing is sent
    anywhere but the agent the user connected.
  - **Tested** with a scripted MCP client that answers sampling.
- **D124 — `qat mcp`: MCP over stdio, by hand (no SDK).** JSON-RPC 2.0 lines.
  - **Protocol:** `initialize` (negotiating 2024-11-05 … 2025-11-25), `ping`, `tools/list`,
    `tools/call`, plus requests to the client.
  - **Tools:** `check` (`checkAll` plus federation env, as `toJSON` rows; `types: false` for
    compiler-only), `compile`, `explain`, `migrate_audit`, `docs_search` (docs/*.md sections
    ranked by word hits, headings counting double). The toolchain package ships `docs/`, copied at
    `prepack`.
  - **Stateless:** every call reads the files as they are.
  - **Setup:** documented as one line each for Claude Code and Cursor.
- **D125 — The reactive graph is the compiler's (`compile(…, { graph: true })` → `meta.graph`).**
  It comes from the compile's own scope analysis: the bindings with a `state`/`derived`/`load`/
  `prop` role, and their value references (types are not references).
  - **Each reference is classified** by its nearest meaningful ancestor: text in an element, an
    attribute, a block head (`{if}`, `{for}`, `{switch}`), a `derived` initializer, an
    `effect`/`watch`, a prop of a child component, a handler (`on:` or a function that runs
    later), or a read once at setup.
  - **Summary:** `graphSummary()` counts nodes, derived values, components and effects.
  - **Uses:** `qat explain` prints the graph; the LSP inlay hints and the devtools (Phase 8) use
    the same data.
- **D126 — `<qat-outlet>` fills itself: the layout provides its level, the compiler injects it.** A
  layout's outlet used to be found once, in its first render, by `querySelector`. An outlet
  inside a block that renders later stayed empty; Conduit's layout does this
  (`{!loading && …}`).
  - **Now:** the router's level wrapper `provide`s `Symbol.for('qat.outlet')` (the slot below), and
    the compiler compiles an empty `<qat-outlet>` to the element plus
    `insert(el, inject(Symbol.for('qat.outlet')))`. It works wherever and whenever the outlet
    renders, and after a hot swap, so the dev re-fill hook is gone. `remote()`'s outlet inserts it
    by hand.
  - **Sizes:** router 2,687 → 2.65 kB; `@qat/federate` 1,891 → 1.92 kB.
  - **HMR in dev:** a route page's props carry `Symbol.for('qat.route')` (dev only: it compiles
    away), so HMR keeps treating it as an instance without a parent.
- **D127 — What running a real app in `qat dev` found (Conduit, a create-react-app project).**
  - **Package scanning:** `browser` maps, empty `main`, directory `main`s and folder `exports`
    (`./x/`) are not entries; `@types/*` are skipped. Without `exports`, `jsx-runtime`,
    `jsx-dev-runtime` and `client` at a package's root are entries.
  - **CommonJS wrappers:** they read `__esModule` modules through the namespace (their exports,
    maybe no default).
  - **Pre-bundling:** a pre-bundle that fails on a Node-only package retries without it, in one
    batch, so dependencies stay shared (two Reacts break hooks), and names what it skipped.
  - **ESM served as is:** `process.env.NODE_ENV` is defined there too.
  - **`public/`:** served at the root in dev, as `qat compress` copies it.
  - **Migrate and create-react-app:** migrate moves CRA's `public/index.html` to the root with the
    entry's module script.
  - **Compiler:** imports never used as values are elided in TypeScript files, TypeScript's rule
    without `verbatimModuleSyntax`. Previously `import { Props }` could reach the browser and fail.
  - **HMR client:** a component whose result is a function renders it reactively instead of as
    text.
- **D128 — `@qat/prettier-plugin`: formatting through placeholder TSX.**
  - **How:** the compiler's scanner finds `.qx` syntax (`layout()` in `@qat/compiler`): block
    tags, `|modifiers`, adjacent roots and `<style>`. Each becomes TSX of the same width, Prettier's
    own TypeScript printer formats the result, and the placeholders map back. So the output is
    what Prettier gives a `.tsx` with the same options, and the plugin reads `.qx` exactly as the
    compiler does. `prettier` is a peer dependency (`^3.9.10`).
  - **Canonical layout:**
    - block content one level inside the tags
    - `{else}`, `{else if}` and `{catch}` at the level of the opening tag
    - `{case}` and `{default}` one level inside `{switch}`
    - heads formatted on one line
  - **`<style>`:** formatted in place with Prettier's CSS printer (SCSS and Less for `lang`);
    `sass` is left as written.
  - **Tests:** a 78-file corpus round-trips byte-identical, and every file compiles. Idempotence
    holds on 89 inputs under 3 option sets; each output compiles to the same program as its
    input (the TypeScript ASTs are compared).
- **D129 — `@qat/eslint-plugin`: a second front end, not a second engine.**
  - **The rule:** one rule, `qat/check`. It reports the compiler's `check()` diagnostics for a
    `.qx` (or a `.tsx`/`.jsx` that imports `qat`) and for the components it imports by relative
    path, so the cross-file checks are covered.
  - **Fixes and severity:** the compiler's fix-it is the ESLint fix; its other fix-its are
    suggestions. Severity comes from the diagnostic through a processor, with the rule's level
    as a ceiling. `qat.lint` from package.json applies.
  - **Not in ESLint:** TypeScript (190–370 ms a file) and the async stylesheet checks stay in
    `qat check` and the LSP.
  - **Tested** on ESLint 9 and 10.
- **D130 — `npm create qat` is `qat init` without a global install.** `create-qat` depends on
  `@qat/toolchain`, calls `init()`, passes `--shell`/`--remote <name>` through, and prints the
  next steps for the package manager that ran it.
- **D131 — The editor packages.**
  - **The TextMate grammar** (497 lines) covers blocks in children and as a root, with the heads
    as TypeScript. It also covers the macros, the directives with their modifiers (an unknown
    modifier is invalid), and `<style>` as CSS or SCSS. It is tested against the real
    TSX/CSS/SCSS grammars.
  - **The `.vsix`** is self-contained and per platform. A staging folder holds the bundled
    server, the TS plugin as one CommonJS file, and oxc-parser with the host's native binding;
    `vsce --target` packages it, so the pnpm workspace does not leak into it. darwin-arm64: 1.35 MB.
  - **`vsix:test`** installs it into a freshly downloaded VS Code 1.142.0 with empty extension and
    user-data folders. The installed extension then passes the editor e2e suite: diagnostics,
    fix-its, hover, definitions and completion.
  - **Electron:** oxc's raw transfer (D119) is off there. VS Code's V8 refuses its buffer, which
    had silently cost the language server its diagnostics. The compiler checks
    `process.versions.electron`; the extension's own shim remains as a second guard.
- **D132 — `qat compress` writes SRI, `csp.json` and `audit.json` (`src/secure.js`).**
  - **SRI:** `integrity` (sha384) goes on every script, stylesheet and module-preload link that
    index.html references to `/assets/…`. The other `.js` files go into an import-map `integrity`
    section, placed before any module load, which covers lazily imported routes. Federated shells
    get no such section: their import map is built at boot, so the page's own references only.
  - **`csp.json`:** `policy`/`directives`: `'self'`, the sha256 of each inline script (import map
    included, JSON excluded) and of each inline style, `object-src 'none'`, `base-uri`,
    `form-action 'self'`, `frame-ancestors 'none'`, remote origins for a federated shell, and
    never `unsafe-*`. `nonce` is the same policy with `'nonce-__QAT_CSP_NONCE__'`, which every
    inline script and style in index.html carries. Filling `#qat-env` (JSON) changes no hash.
  - **`audit.json`:** every package in the bundle from the chunks' module ids (the nearest
    package.json), with version, license, chunks and module count.
  - **Tested:** the shop's e2e suite runs the build under its own policy, sent as a real header,
    through a whole purchase with zero violations, and a tampered lazy chunk is refused.
- **D133 — Route budgets.** `page(p, { budget: '30kb' })` (types only in the router: 0 B) is read
  by the route compiler (`RouteInfo.budget`, in bytes; `parseSize` reads `kb`/`kB`/`mb`/bytes).
  `qat compress` counts a route's initial JS as gzip of the closure of static imports from the
  entry chunks, the route's layouts and its page chunk. Over budget, the build throws, naming the
  route, the sizes and the files. `--analyze` prints every route with its budget.
- **D134 — Styles through the CSSOM, never an inline `style` attribute.** A strict `style-src`
  blocks inline style attributes: `setAttribute('style')` is refused, and a template's style
  attribute is reported as a violation. So the compiler emits:
  - for a static `style="…"` (or a static string expression): `el.style.cssText = '…'`, outside
    the template
  - for a dynamic `style={…}` (string or object): `prop(el.style, 'cssText', …)`
  - for a static `style={{…}}` property: `setProperty`, as before

  This changes compiled output only; the runtime is untouched.
- **D135 — The security review (main §12 Phase 6): escaping, the HTML path, URLs.**
  - **Escaping:** every binder writes values. Text children are text nodes, attributes and
    properties are values, and styles go through the CSSOM (D134). This is audited by a test that
    runs a script/onerror/attribute-break-out payload through each binder
    (`packages/compiler/test/corpus/security.test.ts`).
  - **The HTML path:** it is `innerHTML={…}`, not `raw(html)`. `raw` is already deep state's
    unwrap (additions §1, SPEC-FIX §2, which outrank the main prompt), and one word has one
    meaning. A dynamic `innerHTML` is a `QX-HTML` warning, so each one is visible in `qat check`.
  - **URLs:** a dynamic `href`, `src`, `action`, `formaction`, `poster`, `cite` or `xlink:href`
    goes through a helper hoisted once per module (`_url$`). It refuses `javascript:` and
    `vbscript:`, ignoring case and control characters, as `about:blank#blocked`. This adds 0 B to
    the runtime; core stays at 4,138 B and the qat package at 6,468 B, against no headroom. The
    raw runtime API (`attr()` by hand) is not checked.
  - **Found on the way:** `idle(fn)` compiled to a bare `requestIdleCallback`, which Safari lacks.
    It is now `(globalThis.requestIdleCallback ?? setTimeout)`.
  - **Docs:** `docs/security.md`, and `docs/browsers.md` (the support matrix: what each feature is
    used for, its minimum versions, and what happens without it).
- **D136 — `qat init` writes `AGENTS.md` and a `CLAUDE.md` that includes it (`@AGENTS.md`).**
  - **Contents:** the dictionary (the table from docs/README.md), the reserved names (the
    compiler's `RESERVED`), one way per concept, writing state directly, the closure rule, the
    JSX differences, blocks for control flow, `load` for async, no config files, the two surfaces,
    and `qat check --json` / `qat explain` / `qat mcp`.
  - **Generated, not copied:** it is built from the docs and the compiler, so it cannot drift.
  - **Rewriting:** `qat init --agents` rewrites both files in an existing project, as `qat upgrade`
    will (Phase 11).
- **D137 — `window.__qat.explain()` lives in the dev client (`qat dev` only, 0 B in builds).**
  - **What it reads:** the HMR client already tracks every component instance (its record, nodes,
    parent) and its state by name. It now also keeps the instance's props, the component's file
    and line (a fifth argument of the dev wrapper call: dev output only), and each signal's last
    five updates (a dev-only effect per state).
  - **`explain(el)`:** the instance whose node holding `el` is deepest in the document, with
    component, file, line, signals (`{ name, kind, value, lastUpdates }`), props and owner chain.
  - **`explain()`:** the route and its params (the router's dev hook), the module stores and
    signals, and the load cache. That comes from a dev-only `__qat_dev_load()` in `@qat/load`,
    which reads its own fields (they are mangled in the build).
  - **Checked:** the shop's e2e suite tests both in dev, and checks that the built `dist/` has no
    `__qat` and no trace of explain.
- **D138 — Reactive-impact inlay hints and hover in the language server.**
  - **Source:** the hints come from the compiler's graph (D125), from the same compile that gives
    the `.qx` file its diagnostics, so no extra compile.
  - **Hint:** after each `state`/`derived`/`load` name, "n derived · n nodes · n components ·
    n effects", or "nothing updates with it".
  - **Hover:** on the declared name, the readers with their lines. Handlers are marked "read when
    it runs" and setup reads "read once".
  - **`.tsx`:** opt-in (`qat.inlayHints.tsx`), compiled once per version, and only for files that
    import `qat`.
  - **Latency, in a real VS Code** on the scale test's 2,045-line `.qx` (median / p95 of
    completion after an edit):
    - **First version:** +62 ms median (139 → 201 ms), p95 545 ms.
    - **Fix 1:** the graph's line/column lookup scanned the file per reference; now line starts
      are computed once and searched.
    - **Fix 2:** a just-edited document's hints wait 120 ms, cancelable, so completion runs
      first.
    - **Now:** hints on 121–141 ms against off 138–142 ms, so no measurable cost (the target was
      ≤ 50 ms). p95 is 183–419 ms in both, on a loaded machine. Stores (`store()` in plain
      modules) get no hint yet: the graph covers components.
- **D139 — CI, the platforms and paths.**
  - **The workflows:**
    - **`ci.yml`:** Node 22/24 × TypeScript 6/7 × ubuntu/windows, plus a Node 22.12.0 test job,
      the shop's e2e (Linux) and a Bun smoke job.
    - **`release.yml`:** `workflow_dispatch`, `publish` false by default. It packs into
      `release/<version>/`, builds the `.vsix`, and publishes with `--provenance --tag next` only
      when asked.
    - **`docs.yml`:** a template with the host unset.

    actionlint and shellcheck report nothing.
  - **TypeScript 7 means a user project:** its jobs link the lockfile's `typescript@7.0.2` into
    the shop and check it (`scripts/ci/ts7.mjs`, diagnostics equal to TS 6's); the repository
    always builds with TS 6.
  - **Node 22.12:** pnpm 11 itself needs 22.13, so CI installs on 22 and runs the tests on
    22.12.0. A `this:` parameter is now erased by the compiler itself, not by Node's stripper.
  - **Run locally:**
    - macOS on Node 22.22/24.22, with TS 6 and TS 7: everything passes.
    - Linux in Docker (`node:22`/`node:24`, arm64): everything passes, except 3 Chrome tests,
      because no Chrome is built for linux/arm64.
    - Linux amd64, emulated, with Chrome: everything passes, shop e2e included.
    - Windows: not run.
  - **Paths (`paths.js`/`paths.ts`, tested with `path.win32`):** diagnostics' `file`, manifest
    and import-map keys and generated specifiers use `/` everywhere. Dev and preview guard paths
    with `inside()`, which also closes a sibling-prefix hole (`/app2` beside `/app`) on POSIX. A
    tsconfig was ignored on Windows (`C:/` against `C:\`).
  - **The MCP socket:** `node_modules/.qat/mcp.sock` while the path fits in 100 bytes, else
    `<tmpdir>/qat-mcp-<sha256>.sock`; the pipe on Windows uses the same hash. It hung on Node 24
    with a long path.
  - **Bun 1.4.3:** `qat dev`, `qat compress` (byte-identical output) and `qat check` work, with
    worker threads, esbuild, rolldown and HMR. There is no raw transfer and no TypeScript stripper
    (TypeScript the compiler does not erase itself gets QX-TS-UNSUPPORTED). Its recursive
    `fs.watch` on macOS names the top directory only.
- **D140 — `qat check --unused`: dead code at the app level, never deleted.**
  - **Reachability:** from index.html's module scripts, the route tables' pages, layouts and
    `catch:` targets (split points), and a remote's exposes, over static and literal dynamic
    imports.
  - **What it reports:**
    - **components:** unreachable or imported nowhere (`certain`); imported but never rendered as
      a tag (`likely`: a value passed to `<Dynamic>` or lazy)
    - **plain-module `store()`/`signal()`/`computed()` exports:** imported nowhere, or imported
      and never read (`certain`)
    - **`emits` events:** no use listens with `on:x` (or `bind:` for `update:x`)
    - **exposes:** the nearest workspace's shells for this remote import none of `remote()`,
      `expose()` or `'name/x'` (`certain`); no shell in the workspace (`likely`)
    - **global CSS rules:** none of a rule's classes appear in any markup (`likely` when a
      `class={…}` builds names)
  - **Exclusions:** React islands (`*.react.*`) are left out.
  - **Results:** the shop, the federation apps and the migrated Conduit report nothing; a
    fixture with each kind reports each.
- **D141 — What finishing Conduit taught migrate and the checker.**
  - **`tsconfig.json`:** migrate sets `jsx: preserve`, `jsxImportSource: qat`, `module: esnext`,
    `moduleResolution: bundler`, `allowImportingTsExtensions` and `noEmit`. An old `target`
    becomes `es2022`, and `useUnknownInCatchVariables: false` is set for a project written for
    TypeScript before 4.4, where a catch variable was `any`. Islands keep React's JSX through
    their pragma. On Conduit this took the migrated source from 164 type errors to 0.
  - **`--write-package`:** raises `typescript` below 5 to `^6.0.3` (`raised` in the report).
  - **Types:**
    - `JSX.Element` (the global) maps to `QatNode`.
    - `React.ChangeEvent<T>` maps to `InputEvent & { target: T; currentTarget: T }`.
    - Qat's `Handler` type is bivariant, as React's EventHandler is (types only), so a handler
      typed for its own event is accepted by `on:input` and `on:change`.
    - The mount in TypeScript gets `getElementById(…)!`.
  - **External stylesheets:** when index.html links a stylesheet from elsewhere (`https:`, `//`),
    `qat check` skips QX-CLASS-UNKNOWN and QX-TOKEN-UNKNOWN. Their classes cannot be read, and
    the error had failed every check of such an app (152 errors on Conduit).
  - **`--ai` details:** on a project already converted, it goes straight to the TODOs (test files
    may still import React). Each file's TODOs are read again after every answer, because one
    answer can resolve several. Migrate never converts a `*.react.*` island original.
  - **Conduit, all the way:** 296/302 converted (98%), 1 bridged, 2 proposals applied through
    `qat mcp` sampling. The proposals were written by Claude as the connected agent, through a
    relay MCP client in this session. Afterwards no TODO and no island remain, and the app runs.
- **D142 — Accessibility (main §12 Phase 6c, additions §6.1).**
  - **Compile-time checks** (`packages/compiler/src/a11y.ts`, `.qx` and `.tsx`), firing only when
    certain (a dynamic child, a component, a custom element, a `<slot>` or a spread counts as
    possibly accessible), each with a fix-it:
    - `QX-A11Y-ALT` (error): `<img>` without `alt`
    - `QX-A11Y-NAME`: a button or link without an accessible name
    - `QX-A11Y-CLICK`: `on:click` on a non-interactive element without a role and a key handler
    - `QX-A11Y-LABEL`: a form control without a label
    - `QX-A11Y-TABINDEX`: `tabindex` > 0
  - **Suppression:** `qat-ignore` is now one syntax for every lint: the code or the lint name,
    several in one comment, on the same line or the line above. `qat.lint` configures them.
  - **On the existing apps:** the checks found unlabeled inputs in the shop and the migrate sample
    (fixed). They do not fire on `qat/ui` (tested).
  - **`qat/ui` under axe:** `examples/ui-gallery` copies the components as `qat add` will, and
    asserts zero WCAG 2.1 AA violations per state on dev and preview. axe found
    `scrollable-region-focusable` in `<VirtualList>`. Fixed: the list is focusable, a named
    `role="list"`, and its rows carry `aria-posinset`/`aria-setsize`.
  - **Focus on route change** (router 2,647 → 2,699 B of 2,700, paid by compacting existing code;
    core unchanged): after a client-side navigation, focus goes to the new page's last
    `[autofocus]`, `h1` or `qat-outlet` in document order (`tabindex=-1` if needed). It does not
    move on the first load, for `query()` writes, or while the user types in a field still on the
    page. The `aria-live` announcement does not fit (smallest version: +121 B) and is deferred
    until the router budget is reviewed; the focused `h1` is what screen readers read.
- **D143 — Phase placement (owner item 7): nothing of additions §6.2–§6.5 or the lazy prompt is
  built in Phase 6a.**
  - **Not built:** `--pwa`, `@qat/vitals`, offline forms, prioritized resume (§6.2); snapshots,
    replay and `qat budget` (§6.3); `qat api`, `@qat/policy`, i18n, `custom-elements.json`,
    `migrate --map`, `check --impact`, golden tests (§6.4); `qat upgrade` (§6.5: `qat init
    --agents` only rewrites AGENTS.md); component `lazy()` and skeletons (the lazy prompt).
  - **Built, and within §6.1:** route budgets (`page(p, { budget })` with `--analyze`) are §6.1's.
    `qat budget`, which joins them with field data, is §6.3's and is not built.
  - **Still to come:** the §6.1 Agent Benchmark leaderboard page is part of 6b (item 11).
- **D144 — The classic TypeScript is resolved on first use (`src/ts.ts`, a lazy proxy).** The
  `.vsix`'s bundled language server gets TypeScript from the editor (`tsdk`) and ships no
  `typescript` package. D121's `ts.ts` resolved it at import, so the installed extension's server
  crashed on start: no diagnostics, while completion through the TS plugin still worked.
  `vsix:test`, run again after the Phase 6a merges, caught it, and it passes now.
- **D145 — One version for every package, read from the toolchain (2026-10-20).** Every
  publishable package carries the same version (0.9.0-next.0). `qat init`, `npm create qat` and
  `qat migrate --write-package` write `^<toolchain version>` for every Qat package; before this
  they wrote `^0.0.0`. Changesets enforces it with one fixed group (`qat`, `@qat/*`,
  `create-qat`), in prerelease mode with the tag `next`.
- **D146 — The release gate is an install into a fresh project.** No tarball is published unless
  `scripts/release-verify.mjs` passed on it in the same workflow run. The script installs the 16
  tarballs through `create-qat` into a directory outside the checkout, then runs check, compress,
  dev and preview in Chrome. The packs are in `release/0.9.0-next.0/` (1,292 kB packed in all);
  nothing is published (D116).
- **D147 — The boot follows the externals.** `qat compress` inlines the federation boot whenever
  shared packages are left out of the bundle. Before this, it was inlined only when the shell had
  remotes, so a shell with no remotes yet built a page that could not load `qat`.
- **D148 — License headers cost nothing.** Runtime sources carry
  `// SPDX-License-Identifier: MIT`. It is not a legal comment, so the minified output is
  byte-identical (checked by sha256). Every package ships `LICENSE`. A test checks the header.
- **D149 — The Agent Benchmark is agent-agnostic, and the operator drives the agent.**
  - `scripts/run.mjs` prepares the run folders and scores them; the agent works in between.
  - `scripts/drive.sh` is the Claude Code driver, and the operator starts it in a terminal. Each
    run is one headless `--restricted` session in its folder, so its file tools are confined to
    the folder and settings files are ignored. Each session has a cost cap and a time cap.
  - `scripts/audit.mjs` checks the transcripts for any read of hidden material.
  - In-session subagents were rejected for the measurement. A probe showed they receive this
    repository's CLAUDE.md (the Qat spec) and start inside the repository. React runs would then
    see the Qat spec, the AGENTS.md ablation would be meaningless, and the hidden tests would be
    within reach.
  - Having the build session launch headless agents itself was blocked by the session's safety
    classifier. The owner chose to run the driver.
  - Batches are additive, so runs can start before every task is written. The ablation's 20
    tasks (every fifth by id) are chosen once all 100 exist.
- **D150 — Phase 6 closes without the long measurements (owner, 2026-10-20).** The owner asked to
  close the phase within about an hour, and chose that the long-running measurements come after
  the `phase-6` tag:
  - **Agent Benchmark model runs:** about 440 sessions, 6–10 hours at 8 in parallel. The operator
    starts `scripts/drive.sh` (D149). Until then, the leaderboard page shows "results pending".
  - **Agent Benchmark tasks:** the tasks verified by the close are committed. Tasks still
    unwritten are listed in the report, and the batch picks them up when they land (batches are
    additive). The ablation waits for all 100 tasks.
  - **Official js-framework-benchmark:** the full run on an idle machine comes later. The setup,
    the run script and the smoke results are committed; our own harness stays the CI gate.
  These items are open issues of `phase-6`, not part of its definition of done as delivered.
- **D151 — Published benchmark numbers come from the official harness.** They come from krausest
  js-framework-benchmark at a pinned commit (`3ab4ceaf`, 2026-10-17).
  - **Running it:** `bash benchmarks/official/run.sh` on an idle machine (Node 24, for the Angular
    CLI). Qat is vendored from `pnpm pack` tarballs and built with `qat compress`.
  - **The frameworks:** Solid, Svelte 5 (runes), Vue 3, React 19 (`react-hooks`) and Angular 22
    (`angular-cf-signals-nozone`).
  - **The table:** it uses the official results app's statistics: median-based factors, the
    official CPU weights, and the memory and size geometric means shown apart. The default is
    headless Chrome, and the run records it; `--headed` matches the official setup.
  - **The CI gate:** `benchmarks/js-framework-benchmark` stays our gate.
  - **Smoke run** (1 iteration, machine under load; not results): weighted CPU geometric mean Qat
    1.03, Svelte 1.07, Solid 1.11, Vue 1.21, React 1.51, Angular 1.65. The full run is pending
    (D150).
  - **Open issue:** `qat compress` writes root-absolute `/assets/…` URLs, so the harness copy
    rewrites them to relative ones (`relative-assets.mjs`). A base-path option is a toolchain
    follow-up.
- **D152 — The launch recording is measured live.** `launch/record.mjs` runs the story in a temp
  dir: create → compress, then the React checkout built with Vite, then `qat migrate` →
  compress, then commit and push to a local bare repository. Every number on screen comes from
  that run. The session is replayed as a terminal page and recorded by Playwright to
  `launch/out/qat-demo.webm` (43 s, 1.6 MB).
  - **Measured** (gzip, every JS/CSS/HTML file):

    | step | size | Lighthouse (mobile) | migrate coverage |
    |---|---|---|---|
    | new app | 6.4 kB | — | — |
    | React checkout | 104.0 kB | 100 | — |
    | after migrate | 12.0 kB | 100 | 97% (118/122) |

  - **The video shows no Lighthouse win,** because both builds score 100. It shows the bytes
    instead (8.6× smaller) and a slightly better LCP (1.51 → 1.36 s).
  - **Open issues:**
    - `qat migrate --write-package` removes `vite` and `@vitejs/plugin-react` from package.json
      but leaves `vite.config.js`. Harmless, since `qat compress` ignores it.
    - `qat preview` does not compress responses (`vite preview` does), so the Lighthouse
      comparison favours React.
- **D153 — The docs site is a Qat app over `docs/*.md`, prerendered, with no hydration.**
  - **The site:** `examples/docs` renders the markdown at build time through a local
    `qat.plugins` entry (markdown-it and highlight.js run at build time only). Virtual `~docs`
    modules carry the page index, the page chunks, the search JSON, the playground engines and
    the data files.
  - **Prerender:** headless Chrome writes 23 pages. Until Phase 7 there is no hydration: the app
    renders next to the static copy and removes it on its first `mount` (CLS 0); without JS the
    static page stays usable.
  - **Lighthouse** (mobile, simulated throttling, `qat preview`, Lighthouse 13.5.0): 100 on all
    four categories on 21 pages, in light and dark. `/scale` scored 99 on accessibility (heading
    order); that is fixed in the docs, but the page has not been measured again. The gate is ≥ 95
    in both color schemes, recorded in `examples/docs/results/lighthouse.json`.
  - **Playgrounds** (`/play`, `/play/migrate`): each runs in a Web Worker. Before the first edit a
    page loads 36.6 / 37.6 kB. The engines load on the first edit: compiler 103 kB, migrate
    99 kB, parser `.wasm` 485 kB. First compile on Fast 4G: 758 / 743 ms. Migrate runs in the
    browser (`dist/browser/qat-migrate.js`), with the same output as Node (tested).
  - **`qat preview`** serves a directory's `index.html`, gzips text and `.wasm`, and sends
    `charset=utf-8`. The SRI import map now goes after `<meta charset>`, and `integrity` no
    longer lands after a `/>`.
  - **Open issues:**
    - `qat check` on the site reported 32 errors; it is clean since D160, and CI checks it.
    - A playground needs `'wasm-unsafe-eval'` in the CSP.
    - There is no sitemap until a host exists.
- **D154 — The Agent Benchmark ships 57 verified tasks; four Qat bugs the task authors found are
  fixed.**
  - **The tasks:** 3 exemplars, crud 17, form 15, route 12, migrate 10. Each one fails on the
    template and passes with both references; `qat check` is clean on every Qat reference.
    a11y, style, data and the rest of each category are not written yet (D150).
  - **Fixed:**
    - `bind:value|checked|files` together with `on:<same event>` on one element: the second
      handler replaced the first in the delegated slot. Now the binding listens directly, at no
      runtime cost.
    - `@qat/form` `setError()` now sets `aria-invalid`.
    - The router: a link to a route that redirects (`redirect()` or a guard) replaced the page it
      came from in the history; it now pushes. Paid within 2.7 kB.
    - AGENTS.md says that a `query()` signal is read as `page()` in code, also inside `load`.
  - **Open issues:**
    - Signals are not auto-unwrapped inside `load(() => …)` (compiler).
    - A load that rejects before the page module arrives is an unhandled rejection; so is a
      skipped view transition (router, no bytes left).
    - `load().loading` is false during a reload that already has data.
    - A skip link `<a href="#main">` is intercepted by the router.
    - The template has no `@qat/head`.
    - AGENTS.md does not mention `routes.route()`, which an active link needs.

## Phase 6c — launch polish (owner, 2026-10-20: Phase 6 accepted, D145–D154 approved)


- **D155 — Measurements deferred until every phase is complete (owner).** Two items wait until
  every phase is done:
  - the Agent Benchmark model runs (`scripts/drive.sh`, D149);
  - the 43 tasks still to write (a11y 12, style 10, data 15, and 6 more).

  The official js-framework-benchmark full run is the owner's to start
  (`bash benchmarks/official/run.sh`, D151). Until then, the leaderboard shows "results pending"
  and `docs/why.md` keeps its placeholders.
- **D156 — `@qat/router` may grow to 2.9 kB (owner; first set at 2.75 kB); silent rejections
  are never traded for bytes.** A rejected guard or route `load` goes to `onError` (then `console.error`), never to an
  unhandled rejection, and so does a skipped view transition. The bytes pay for that, for
  same-document hash links left to the browser, and for the route-change announcement.
  - **Measured** (size-limit, gzip): before 6c, 2,700 B. Error routing plus hash links reach
    2,771 B, already over 2.75 kB. With the live region, which costs about 90 B after golfing, the
    router is 2,861 B.
  - **The owner chose 2.9 kB, with everything in the router.** Every app announces route changes,
    including tests, apps on any server, and SSR later. A toolchain-injected element (2,800 B) was
    rejected: an app served without Qat's HTML would not announce. Rule:
  every rejection the router creates has a handler; no size budget excuses an unhandled one.
- **D157 — B1 covers `load`'s function.** The first argument of `derived`, `effect`, `watch` and
  `load` is a reactive region: locals read as `x()`, any other identifier through `u(x)`.
  - **Example:** `load(() => fetch(`?page=${page}`))` refetches when `page` changes. A query
    signal (`const page = query(…)`) and an imported signal unwrap too.
  - **Limits:** reads after an `await` are not tracked. `watch` sources were already unwrapped.
    `lazy()` is not built (D143).
  - **Cost:** 0 runtime bytes. The js-framework-benchmark's `.qx` files do not use `load`, and no
    other runtime byte changed (shasums compared).
  - **Open:** a static `key: [...]` is read once at setup, so a signal in it becomes `null`.
    `key: () => …` is not a reactive region. `watch(() => x, fn)` in `.qx` never fires and gets
    no diagnostic.
- **D158 — `reload()` is a visible load.**
  - **While it runs:** `loading` is true for the whole reload, retries included, and `pending()`
    counts it. The previous `data` stays visible.
  - **`reload({ clear: true })`:** clears `data` in the same batch, so no frame shows `loading`
    false with no data.
  - **Unchanged:** a refetch caused by a dependency change stays stale-while-revalidate (`loading`
    only without data).
  - **Cost:** @qat/load 1,153 → 1,182 B. This closes the D154 open issue.
- **D159 — The route announcement.**
  - **The region:** a `<p aria-live=polite>` the router appends to `document.body` when it
    starts. It is visually hidden with `clip:rect(0,0,0,0)`, which works down to the floor
    browsers; `clip-path` would need `-webkit-` on Safari 11.1. The router removes it on dispose.
  - **What it says:** `document.title`, after each client-side navigation but not on the first
    render, read in the next task, because `<Head>` sets the title in a microtask. Focus still
    moves to the page's `[autofocus]`/`h1`/outlet.
  - **Tests:** `examples/router-cases` (errors, hash links, the announcement) and the shop's
    `a11y.spec.js` (axe and the accessibility tree on three routes reached by navigation, stable
    across 15 runs in the three server modes). axe also found that the products list had no
    `<h1>`; it has one now.
- **D160 — `qat check` is clean on both examples, and CI keeps it so.** The docs site went from
  32 errors to 0; the shop was already clean.
  - **Real (fixed in `examples/docs`):**
    - the editor's `emits()` is typed (`'update:value': string; focus: []`), so `bind:value` and
      `emit('focus')` check;
    - `href`s are typed as routes (`` `/${string}` `` helpers, `as const`, template literals);
    - `catch (e)` reads `e instanceof Error ? e.message : String(e)`;
    - `state<ReturnType<typeof search>>([])` replaces a `never[]`, and `new Error(String(status))`
      replaces a number;
    - classes no rule styles are gone: tables are named by their headings (`aria-labelledby`),
      and the e2e tests select by attributes (`a[rel=prev]`, `button[data-theme-mode]`).
  - **Rule bugs (fixed, each with corpus cases):**
    - The type-check shadow (`qx2tsx`) dropped the `__qx_u(…)` inside block heads, so an
      imported store read in `{if (prefs.theme === 'light')}` was typed as a `Signal`. The
      compiled code reads it through `u()`. Heads are now copied with their edits (compiler
      corpus `blocks.test.ts`; language corpus, 1 error and 1 pass case).
    - The JSX types typed `spellcheck`, `draggable` and `translate` by their boolean DOM
      properties, which rejected `spellcheck="false"`. A boolean `false` removes the attribute,
      which leaves spellcheck on. They now also take their keywords. This is a type-only change
      in `qat/types/jsx.d.ts` (no runtime byte); compiler corpus `jsx.test.ts`; language corpus,
      1 error and 1 pass case.
  - `QX-HTML` stays as a warning on `pages/doc.qx`, where the markup is the repository's own.
  - **CI:** `ci.yml` (TypeScript 6 jobs) runs `qat check` on `examples/shop` and `examples/docs`;
    `docs.yml` runs it before the build. The e2e `ready()` in `site.spec.js` waits for
    `networkidle`, because the prerendered copy alone matched it, and the layout-persistence test
    failed about 1 run in 5, before this change as well.
