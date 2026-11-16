# Decisions · Phase 8 — the program graph, budgets and devtools

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: graph.json, `qat budget`, snapshots, replay, the panel. Oldest first; every
entry is as it was written.

## 2026-10-22 · Phase 8 (source: the owner's Phase 8 prompt; additions §6.3; Phase 7 accepted)


- **D188 — Frozen packages (A6).** From Phase 8 on, core, the `qat` package, the router,
  `@qat/resume` (and its `/later`, `/delta`, `/element` entries), `@qat/server` (and
  `/delta`) and `@qat/head` accept only net-zero-or-negative changes. A feature that needs
  bytes there is a new entry point, or it stops and is reported.
  - **Enforced:** `scripts/size/frozen.mjs` runs in `pnpm size` after size-limit. It compares
    with `scripts/size/frozen.json` and fails, naming the rule, on any added byte. A smaller
    size may lower the baseline (`--update`), never raise it.
  - **The baseline at the start of Phase 8:**

    | package | size |
    |---|---|
    | core | 4,135 B |
    | qat | 6,489 B |
    | router | 2,876 B |
    | resume | 2,500 B |
    | resume + /later | 3,056 B |
    | resume + /delta | 3,044 B |
    | resume/element | 2,539 B |
    | server | 7,977 B |
    | server/delta | 6,050 B |
    | head | 397 B |

  - CONTRIBUTING states the rule.
- **D189 — `check --json` compatibility and the `qat upgrade` ledger (A4).**
  - **The envelope:** `qat check --json` stays v1. `$schema`
    (`…/schema/check/v1.json`) + `version: 1` is how "every output carries schema/version" is
    implemented (D176), so there is no separate `schema` field.
  - **`--json=0`** prints the v0 array with a deprecation notice on stderr, through 0.9.x; it is
    removed in 0.10.0. CHANGELOG has an Unreleased › Breaking entry.
  - **The ledger:** `@qat/toolchain/upgrade-ledger.json` (schema `upgrade-ledger` v1, born
    versioned, shipped in the tarball) gets one append-only entry per breaking change or
    deprecation. Each entry carries a codemod id `<major.minor>/<id>`, reserved until Phase 11's
    runner ships it. The first entry is `check-json-envelope`.
  - **Rule:** no breaking change merges without its ledger entry.
- **D190 — Windows in CI (A5).**
  - **The matrix:** `windows-latest` runs check (build, typecheck, lint, test, size), a smoke job
    (`scripts/ci/smoke.mjs`: dev, one transform, HMR, `compress` of the shop, the LSP suite;
    everything spawned through `process.execPath`) and vsix. Determinism stays Linux + macOS.
  - **The conventions:**
    - every text file is LF (`.gitattributes`);
    - inside-root checks use `relativeUnder`/`path.relative`, never `startsWith(root + '/')`;
    - path helpers are tested with `path.win32`;
    - scripts use `fileURLToPath`/`pathToFileURL`, never `URL.pathname`;
    - tests link directories with junctions.
  - **The fixes:** drive-letter case in served paths and package detection; `static.json` and
    `migrate --json` paths; `import()` of raw paths. 23 windows-paths tests.
  - **Open until a Windows runner exists:** the full unit suite, vsce's `npm list`, `fs.watch`
    and HMR timing, Volar's URIs, long pnpm paths, and case-only import differences.
- **D191 — A load resolved at render time is seeded, not streamed (A2).**
  - **The rule:** `stream: 'deferred'` streams only data still pending when the page is written (a
    database or network call), not a value already in memory.
  - **The async fixture meets the target:** `/big/async` (rows after a 5 ms timer) seeds **9,672 B**
    and streams 190,661 B (target ≤ 50 kB ✔).
  - **The sync case is the documented limit:** `/big/fixed` (`Promise.resolve`) stays at 200 kB.
    `QX-RESUME-LARGE-SEED` fires for it, and when a load is among the largest parts its message now
    ends with that limit as a hint (in `@qat/server/seeds` and the compiler's table: server-only,
    0 B in the frozen packages).
  - **`QX-RESUME-STRUCTURE`** is silent on both routes, since neither has a `cache: 'user'` load. A
    control copy with `cache: 'user', then: 'user'` fires.
  - **Also fixed:** the `.qx` `LoadOptions` type lacked `cache`/`then`/`stream` (TS2353 in
    `qat check`).
  - **Open:** `qat check` ignores `QAT_MODE` and checks only literal `mode`s.
- **D192 — The edge adapter keeps no AsyncLocalStorage (A3, option b).**
  - **The evidence** (workerd 1.20260730.1 through miniflare, run locally in the scratchpad, not
    the repo):
    - without flags, `node:async_hooks` does not exist;
    - with `nodejs_als`/`nodejs_compat`, AsyncLocalStorage works, and the forms worked without JS
      (422 / 303 / 403);
    - but federation SSR `ssr: 'import'` cannot work on Workers under any flag: `import('data:…')`
      and `new Function` are refused;
    - Vercel Edge cannot be run locally, so it is unproven.
  - **So (a) does not hold.** The edge build stays free of Node APIs. Forms there are
    client-rendered, and federation is resolved in the browser (docs/server.md#edge).
  - **`qat preview --target edge`** serves `dist/server/fetch.mjs` and prints `QX-EDGE-NO-ALS`
    (info), listing the affected routes (server routes using `@qat/form`, and `remote(…, { ssr })`
    mounts). No explicit context passing.
  - **D184's wording is corrected:** the `'import'` blocker on edge is code loading from strings,
    not only `node:async_hooks`.
  - **Open (owner):**
    - an opt-in Cloudflare variant with `nodejs_compat` for no-JS forms;
    - `ssr: 'fragment'` on edge (fetch only; untested there).
- **D193 — Incremental compress under 0.5 s (A1), by a different remedy than prescribed.**
  - **Measured on the scale app** (median of 5, same session):

    | build | before | after | gate |
    |---|---|---|---|
    | one-file | 0.76 s | **0.41 s** | ≤ 0.5 s ✔ (all three edits) |
    | no change | 0.68 s | 0.39 s | |
    | clean | 3.22 s | **3.00 s** | ≤ 3.17 s + 5 % ✔ |

    Invalidation is unchanged (0.11–0.12 %).
  - **Why the prescribed remedy was not built:**
    - Profiling showed Rolldown's link/render/minify of all 1,106 chunks was about 0.10 s. The
      rest was our JavaScript: hook calls across the boundary, reading 1,313 sources, serializing
      a 14.7 MB cache twice, re-planning on any size change, and quadratic post-processing.
    - Linking only the changed chunk cannot be byte-exact: Rolldown names a chunk's exports after
      all its importers. Linking page p1's subgraph alone gives `qat.js` 23 exports instead of 28,
      under other names.
    - Reusing unchanged chunks' bytes from the previous build is safe and stays.
  - **What was built (algorithm only):**
    - unchanged sources known by stat + digest and not read (re-read within 2 s of a change);
    - Rolldown hook filters; facts read in the load hook; sizes found by compile key;
    - the chunk plan reused within its size margin (203 B here); the trim decision remembered;
    - the cache split into 16 files, written only when added to (format 5);
    - linear post-processing: bit-set preload closures, memoized route unions, HEAD from `.git`,
      one stat per file.
  - **Rolldown's `experimental.incrementalBuild`** (1.2.14) is in-memory and watch-only, and
    slower in one process (173–230 ms vs 106–117 ms), so it was rejected.
  - **Guarantee:** after an edit to a leaf, a shared component or a store, the incremental output
    is byte-identical to a clean build (shop test; `compress.mjs --only identity` over 2,218 files
    on the scale app).
  - **Remaining in 0.41 s:** Rolldown scan + render ~0.17 s, cache read ~0.03 s, the edited
    compile ~0.02 s, Rolldown import ~0.02 s.
- **D194 — Every tool from Phase 8 on reads `graph.json`; none derives structure from source
  (owner, B1).** The program graph is produced once, from the compiler's own analysis:
  `dist/graph.json` by `compress`, and `.qat/graph.json` by `dev`, incrementally. Snapshot,
  replay, repro, budget, the devtools and later tools read it through `@qat/graph`. An edge a tool
  needs that the graph lacks is added to the compiler's analysis, so the compiler and every tool
  share it, never re-derived in the tool.
- **D195 — The program graph (B1, §6.3).**
  - **Files:** `dist/graph.json` (`compress`), `.qat/graph.json` (dev; debounced, off the
    transform path, 5–11 ms after a change), and the schema `graph` v1.
  - **Ids:** `<path>#<declaration>`, always with `/`, never positions. Examples:
    `src/cart.qx#Cart.count`, `cart.items`, `Cart.on:click<button>#2`, `Cart.emit:pick`,
    `src/routes.js#/checkout`, `chunk:<name>`.
  - **Nodes and edges:** every node has its source span; handlers, effects, mounts and actions
    carry their write and call sets; nodes carry the value-abstraction attribute.
  - **Cross-file edges** are resolved by import (relative, `/`-rooted, `package.json#imports`):
    store fields read across modules, emit→handler chains, provide/inject across lazy
    boundaries, federation expose→shell (`merge(shell, ...remotes)`).
  - **One analysis:** the compiler's own. `reactiveGraph` and the program graph share one
    reference classifier; `meta.usages` and the graph's sites come from one walk. Turning the
    graph on changes no compiled output (parity corpus).
  - **Counts:**

    | app | nodes | edges | graph.json |
    |---|---|---|---|
    | shop | 188 | 208 | 37.5 kB |
    | scale | 44,418 | 62,680 | 10.8 MB |

  - **Slices (pending owner sign-off):** a self-contained slice cannot be ≤ 2 kB on the scale app,
    since every route reaches all 300 components (about 90 kB gzip). So a route slice holds the
    route and its chunk set, and each chunk's nodes and edges go in one shared part file,
    `dist/graph/chunks/<chunk>.json`, like the JS chunks.
    - Route slices: shop 164–204 B; scale median 408 B, largest 409 B.
    - With the chunk parts a route names, the shop's routes are 1.4–3.5 kB; a cold consumer on a
      scale route fetches about 130 kB of parts.
  - **API:** `@qat/graph` (`readGraph`; `node`, `find`, `children`, `within`, `out`, `in`,
    `readers`, `writers`, `reach`; `diff`, `merge`) and `qat graph [--route|--signal|--component]
    [--mermaid|--json] [--from]`. `__qat.explain()` returns graph ids for components, signals,
    owners and module stores; a dev e2e checks they are in `.qat/graph.json`.
  - **Tests:**
    - round-trip;
    - a no-op rebuild is byte-identical;
    - a file move changes only the path part of the ids;
    - Windows ids are byte-identical to Linux;
    - the dev graph built transform by transform equals a full rebuild;
    - a one-file compress equals a clean one;
    - a cross-file corpus for every edge kind;
    - `.qx`/`.tsx` isomorphic over every parity pair;
    - slice sizes;
    - no dev-only code in `dist/`.
- **D196 — The graph's cost** (scale app, 7 interleaved runs; compress prints hundredths, so
  ±10 ms):

  | build | added | gate |
  |---|---|---|
  | clean | +150 ms (4.9 %) | ✔ |
  | no change | +2.5 % | ✔ |
  | one file, leaf or header | +4.8 % | ✔ |
  | one file, store | 390 → 410 ms (**+5.1 %**) | ≤ 5 % ✘ |
  | dev, per transform | +0.04–0.07 ms (`routes.js` with 1,000 routes: +0.5 ms) | ≤ 1 ms ✔ |

  - **The store miss** is 20 ms against a 19.5 ms allowance, at the 10 ms resolution of the
    measurement (pending owner). The remedy would be sending the worker only the changed graphs.
  - **How the rest fits:** the join runs in a worker beside compress; a build whose fingerprint
    matches starts no worker and writes nothing; a changed file's segment is compared by its byte
    range; prune and proof skip `dist/graph/`.
- **D197 — What moved onto the graph and what did not (B1).**
  - **`__qat.explain`:** joined to the graph by id.
  - **Inlay hints and `qat explain`:** stay on the per-file graph of the same compile. Reading
    `.qat/graph.json` would make them depend on a running `qat dev` and go stale.
  - **`check --unused`:** stays. It needs files no entry reaches, text-level "likely" heuristics
    and CSS/expose checks the graph does not hold. It moves once the graph covers every project
    file and records imported names.

## 2026-10-22 · Owner review of B1 (source: project owner)


- **D198 — B1 accepted, with conditions.**
  - **Slices (D195), accepted.** A route slice is the route plus its chunk list; nodes live in
    shared per-chunk part files. Two conditions:
    - parts are content-hashed and follow the same retention as JS chunks;
    - runtime consumers load parts lazily: the devtools when opened, a version transition only for
      changed chunks.

    This replaces the §6.3 wording "a per-route slice ≤ 2 kB": the route slice is ≤ 2 kB, and the
    nodes come from shared parts.
  - **Cost (D196), accepted:** the +5.1 % store build is within the measurement resolution. The
    remedy (send the worker only changed graphs) is applied during B2–B5, and the new number is
    reported.
  - **Value domains:** the graph gets the primitive kind the compiler already knows for D36 (a
    primitive-only `state<T>` type argument) now. Type-checker-derived domains are Phase 9c.
  - **Open, Phase 9:** linking `inject()` to the provided value, and verification on a real
    Windows runner.
- **D199 — The devtools panel (B5).**
  - **Package:** `@qat/devtools-panel`. One classic-script agent runs in the page and is shared by
    the in-page drawer (`qat dev --devtools`, Alt+Shift+D) and a Manifest V3 extension
    (local-only zip). The panel code and the graph parts load only when the drawer opens (D198).
  - **The seven tabs:**
    - **Signals:** subscriber counts by kind; cold and large signals marked.
    - **Explain, element-first:** binding → writing effect → read signals → derived chain → last
      writer → source span. A disabled form button ends at the failing constraint and its
      `validationMessage`.
    - **Resources** per owner.
    - **Stores:** action log, time travel, edits through `restore(patch(id, value))`.
    - **Loads:** the cache with key, age, pending, stale.
    - **Federation:** remotes, shares, scopes, importing routes (from graph edges).
    - **Routes:** the graph plus the production view in dev, `graph.json` + `report.json` after a
      build, and a seam for `qat budget`.
  - **Zero frozen bytes:**
    - the agent finds the runtime's mangled field names once, by building a three-node graph
      through the public API;
    - it wraps `addEventListener`, the timers, the observers, `WebSocket` and `EventSource`;
    - it counts only what is created under an owner (`getOwner()`), and excludes the runtime's
      delegation.
    - `@qat/load` and `@qat/form` gained dev-only hooks; their minified builds are byte-identical.
  - **`QX-RESOURCE-GROWTH`** is a devtools-time warning: it fires when a component's unmounted
    instances leave more open resources on three disposals in a row. The shop's six-round
    navigation shows no growth, and a leaking fixture warns.
  - **Not in compress:** `compress` contains no panel code unless `--devtools` is passed (a grep
    test). With the flag, the drawer goes into `assets/qat-devtools/` and the app's chunks are
    identical.
  - **Open:**
    - it depends on the runtime's object layout staying discoverable;
    - writes after an `await` show `from: call`;
    - component-local loads are not listed;
    - the extension is not run in Playwright (branded Chrome refuses `--load-extension`);
    - the agent's dev cost is not measured.
- **D200 — Graph parts and slices are content-hashed (D198's condition).**
  - **Names and retention:** `dist/graph/chunks/<chunk>-<h8>.json` and `routes/<route>-<h8>.json`,
    with one unhashed `graph/index.json`. A file that keeps its name keeps its bytes; a build
    prunes what it no longer names, as `assets/` is pruned. Slices name their parts by hashed file.
  - **The lazy-load contract** (docs/graph.md): the devtools load the index → the route's slice →
    its parts on open; a version transition fetches only the renamed parts.
  - **Slice size:** route slices are now 1,553 B median gzip (408 B before; the hashed names), still
    ≤ 2 kB.
  - **The cost of the Merkle cascade:** a structural edit to a shared component rewrites every
    slice. On the scale app that is 1,004 files and about 0.72 s (B1: 2 files, about 0.57 s).
    D203 holds the alternative.
- **D201 — D36 primitive kinds are value domains.** A primitive-only `state<T>` argument fills
  `domain`: literals as written, `boolean` as `false`/`true`, `null`/`undefined`/`void` as
  `null`, and each keyword as its kind (`number`, `string`, `bigint`, `symbol`). Examples:
  `state<number | null>` → `['number', 'null']`; a template literal → `['string']`. Object
  members stay `null | non-null` or `opaque`.
- **D202 — The graph worker gets only the graphs it reads (D198's remedy).**
  - **What it gets:** the changed files and what they import or re-export, resolved on the main
    thread; the rest is prefetched in one batch. A changed interface's readers are asked for in one
    batch (it was ~1,000 round trips). `graph.json` is rewritten by copying unchanged byte ranges.
  - **Cost** (machine heavily loaded, load 6–33): the main thread waits about 5 ms for the worker
    (was 15–35 ms). Store build **+4.8 %** (was +5.1 %); shared one-file build +4.5 %; dev
    transform +0.04–0.07 ms. The no-change and leaf rows were noisy in the last run (+11–14 %;
    +2–3 % in the run before). To be re-measured on a quiet machine.
- **D204 — `qat budget` (B4, §6.3).**
  - **The command:** `qat budget [dir] [--endpoint <url|file.ndjson>] [--window 28d]
    [--target LCP=2500,INP=200,CLS=0.1] [--fail-on build|field|both] [--json]`.
  - **The columns:** `route · build kB · limit · p75 LCP · p75 INP · p75 CLS · target · status`.
    - **build kB:** from the graph's route→chunk edges (a new `catches` edge keeps catch pages out
      of the initial set) and `report.json` sizes; equal to D185's route sizes (tested).
    - **limit:** the route's `budget`.
    - **Field p75s** are nearest-rank, from the vitals rows within the window.
  - **Missing data** shows `—` with a warning and never fails. Exit codes: 1 when over, 2 for
    usage. `--json` is schema `budget` v1.
  - **For the panel:** `budgetTable()` in `@qat/graph/budget`; the toolchain seam
    `budgetTable({ root })` serves the panel's Routes tab.
  - **Pending owner:** a `package.json#qat.vitals = { endpoint, window }` key. Without it, the dev
    panel has no field data.
- **D205 — Snapshot, restore and `report()` (B2).** The package is `@qat/devtools` (6.05 kB gzip,
  outside the total; `/hot` 6.1 kB, `/replay` 6.99 kB).
  - **`snapshot()`** writes schema `snapshot` v1, with signals by graph id:
    - `signals` holds module signals and global store fields;
    - `instances[]` holds component state, scoped store fields and form values;
    - `loads[]`, `router` (URL, params, `keep`) and `head`;
    - `redacted[]` is always present; `opaque[]` lists values holding DOM nodes or functions,
      which are never serialized.
  - **Writable:** `patch(id, value)` gives a patch document that only `restore()` applies. The
    devtools' edits go through it.
  - **`restore()`** applies values now, and gives instances created later theirs at setup (matched
    by component, preferring the URL). Restored loads still revalidate by their `stale`.
  - **`report({ redact })`** is the snapshot, the last 50 errors, the user agent and the sequence.
    It honours `store({ redact })` (a TypeScript-only field, 0 B) and never keeps password-field
    input.
  - **In production**, `report()` needs `qat compress --report`, a recording build that points the
    compiler's existing dev instrumentation (`hot.h/d/l/n`, now with graph ids) at
    `@qat/devtools/hot`. A plain build contains none of it (tested).
  - The panel finds the package at `globalThis.__qat_devtools_api`.
- **D206 — Action log, replay, repro (B3).**
  - **The log:** a ring buffer (200 entries / 64 kB) of user-originated writes, meaning writes in
    the same task as a user event. Each entry is `{ t, signal, handler: graph id, from, target,
    value, seq, … }`. Start states are snapshotted before every half-log; redaction applies.
  - **The sequence format:** schema `sequence` v1, `{ start, url, steps[], expect }`, with
    `event | navigate | response | unmount | wait` steps. It is the shape Phase 9's `--explore`
    emits.
  - **The commands:**
    - `qat replay <file>` restores and plays with timing, pausing on the first `onError`;
    - `--to-test` writes a Playwright test marked `REVIEW:` that asserts only the nodes the
      handlers' write sets reach in the graph;
    - `qat repro <bug.json>` writes `tests/repro/<n>.test.ts`, which replays in happy-dom and
      asserts the final signal values.
  - **Open:**
    - instances never recreated cannot be restored;
    - keyless and route loads are not in the snapshot;
    - writes after an `await` are not attributed to their event;
    - `--to-test` needs Chrome and `@playwright/test`.

## 2026-10-22 · Owner review of B2–B5 (source: project owner)


- **D207 — B2–B5 accepted; the owner's decisions.**
  - **D203 decided:** slices name parts by chunk name; `graph/index.json` maps chunk → hashed
    part, like the import map. `index.json` is served unhashed with the same short-TTL/purge rule
    as `manifest.json`.
  - **`package.json#qat.vitals = { endpoint, window }`** is allowed, beside `qat.site` (D175).
    The endpoint must be same-origin or relative; a foreign origin is a warning,
    `QX-VITALS-FOREIGN-ENDPOINT`. Qat never sends data to anyone but the app's own server.
  - **Edge (D192 follow-up):**
    - a Cloudflare variant as adapter target `'edge-cloudflare'`: one code path, one workerd CI
      job; deferred to Phase 11 if it takes over a week;
    - `ssr: 'fragment'` on edge is tested now and recorded either way.
  - **Two open issues are closed in this phase, before B6:**
    1. a write after an `await` is attributed to its originating event, by carrying the event id on
       the owner (the continuation runs in it), with no AsyncLocalStorage;
    2. route loads and keyless loads go into the snapshot, keyed by graph id.
  - **Then:**
    - B6;
    - the devtools agent's dev cost is measured;
    - every gated number is re-measured on a quiet machine for the final report.
- **D208 — `edge-cloudflare`, one code path with `edge` (D207).** The target is
  `package.json#qat.adapter: 'edge-cloudflare'`.
  - **The difference from `edge`:** it also imports `@qat/server/form` with `node:async_hooks`
    kept external, so progressive forms work without JS. The Worker needs
    `compatibility_flags = ["nodejs_compat"]`; `compress` prints it and returns it as
    `deploy.edge.compatibilityFlags`, and no config file of Qat's is written (D175). Without the
    flag, workerd refuses to start (observed).
  - **Federation on edge:** the federation preamble goes into both edge targets, since it needs only
    `fetch`. Federated shells now get the edge deploy step (D184's open issue).
  - **Diagnostics:** `QX-EDGE-NO-ALS` is edge-only and covers forms only. A new `QX-EDGE-NO-EVAL`
    (info, both targets) explains `ssr: 'import'`.
  - **CI:** one workerd job (examples/workerd, a pinned miniflare 4.20260730.0, `--ignore-scripts`,
    workerd's postinstall disabled).
- **D209 — `ssr: 'fragment'` works on both edge targets; `ssr: 'import'` is client-rendered there
  (D207).**
  - **Tested in workerd** (10/10):
    - in time, the marker is filled, the page resumes keeping the server's node, and the remote's
      load is not re-run;
    - late (3 s), the marker stays, the response comes in about 1.0 s, and the browser renders the
      remote.
  - **`ssr: 'import'` on edge:** Workers refuse code from strings, so such a remote is mounted
    without `ssr` at build time (no wasted fetch per request).
  - **Closes:** D192's two open items, and D184's "no forms on edge" for Cloudflare.
  - **Found and fixed in `@qat/router/server`** (server-only; the client router is
    byte-identical): a failed `once` remote re-flattened the whole table. A remote already expanded
    in place (`/account/**` with a child route) was then flattened again into an invalid pattern,
    and every later request returned 500. Now only the failed remote's own entries are put back
    (regression test).
  - **Open:**
    - workerd (about 100 MB) is downloaded by every CI install;
    - Vercel Edge is unproven;
    - D182's fragment limits apply (no cookies or shell context, the remote's `<Head>` is dropped).
- **D210 — A write after an `await` is attributed to its event, carried per `await` (D207;
  deviates from "on the owner").**
  - **Why not on the owner:** the reactive Owner is not current after an `await` (`CurrentOwner`
    is a synchronous global, null in the continuation), and one slot per owner cannot tell two
    overlapping calls of the same handler apart.
  - **The mechanism:** in dev, `--report` and repro builds only, the compiler turns every `await x`
    in `.qx`/`.tsx` into `hot.w(hot.k(), await x)`. `hot.k()` is evaluated before suspending and
    held on the async function's own frame; `hot.w` makes that attribution current again when it
    resumes, until the end of that microtask. A load started by an event (a key change, `reload()`)
    carries the event to its response. No core byte, no AsyncLocalStorage; plain builds are
    unchanged (tested).
  - **The rule:**
    - each handler invocation carries its own event across every `await` it reaches, so
      overlapping handlers on one owner stay apart;
    - an attribution ends with its continuation chain, or 30 s after the event (`configure({
      async })`). Unmounting the owner does not end it;
    - a continuation no event started is nobody's;
    - entries gain `async: true` and `after` (ms).
  - **Tested:** click → await → write; two overlapping clicks resuming in either order; a load
    started by a click; on the shop, checkout → `await api.order` → `cart.clear()`, logged under
    the submit.
  - **Open:**
    - plain `.js`/`.ts` modules (a store's async action) and `for await` are not instrumented;
    - a foreign microtask already queued at resume can be attributed to the continuation.
- **D211 — Route loads and keyless loads are in the snapshot (D207).**
  - **Recorded:** `snapshot().routeLoads` holds each route load by id, params and query (the
    newest 20; Error rejections only, no redirects). Layouts get a new id form,
    `src/routes.js#layout:/products`. Keyless component loads go in `instances[].loads` by graph id.
  - **Restore:** during a restore, every load whose value the snapshot holds (route, keyless,
    keyed) is answered from it with no request; afterwards, loads request as usual. This changes
    D205: keyed loads now revalidate only after the restore.
  - **Schemas:** snapshot v1 and sequence v1 are extended compatibly (`routeLoads`,
    `instances[].loads`, `writes[].async`).
  - **Test:** replaying a bug on `/products/1` makes no API call (happy-dom and Playwright).
  - **Sizes:** `@qat/devtools` 6.79 kB (limit 7 kB, was 6.5), `/hot` 6.87 kB (7 kB),
    `/replay` 7.72 kB (8 kB), all opt-in and outside the total. The frozen packages are
    unchanged.
- **D212 — Slices name parts by chunk name; `graph/index.json` maps chunk → part (D203, D207).**
  - **The shape:** a route slice holds the route and its chunk set by name only, and is still
    content-hashed, changing only when its chunk set changes. The unhashed `graph/index.json` has
    one node per route (slice file) and one per chunk (hashed part file), like the import map. A
    renamed part rewrites only the index.
  - **Schema:** `graph` v2; v1 stays readable through the upgrade step, and `@qat/graph` reads both.
  - **Serving:** `index.json` gets `manifest.json`'s treatment, which needed no new code: unhashed
    files are sent `no-cache` and never precached, hashed ones `immutable` (tested on a `--pwa`
    shop build). A CDN rule (short TTL or purge) is documented.
  - **Measured on the scale app** (load 2–4):

    | build | before | now |
    |---|---|---|
    | structural edit to the shared header | 1,004 files, 658 ms | **3 files, 548 ms** |
    | text edits, no change, clean | | within noise |
    | route slice, gzip | 1,553 B | **406 B** median |
    | `index.json`, gzip | 16.5 kB | 31 kB (the chunk map) |

- **D213 — `package.json#qat.vitals = { endpoint, window }` (D207).**
  - **Who reads it:** `qat budget` and `qat dev`'s `/@qat/budget`; the flags override it.
  - **What counts as the app's own:** a project file, a `/path` (read from `qat.site`'s origin, or
    the dev server's, so `--proxy` reaches the backend), or a URL on that origin. Without
    `qat.site`, any absolute URL is foreign.
  - **A foreign origin** gives `QX-VITALS-FOREIGN-ENDPOINT` (check, budget, dev log, panel), and a
    foreign key is never contacted. A foreign `--endpoint` typed on the command line is still read,
    with the warning (D204's explicit-flag behaviour; owner may tighten). A key of the wrong shape
    is `QX-VITALS-CONFIG` (error).
  - **The panel** shows "field: N visits from <source>", or why there is no data.
  - **Open:** `qat dev --https` with a `/path` endpoint (self-signed); field data in dev needs a
    `qat compress` first.

## 2026-10-23 · Owner review of the D207 items (source: project owner)


- **D214 — D207's items accepted, with conditions.**
  - **D210, per-`await` instrumentation, accepted** (the owner is null after an `await`).
    - It lives only in dev and `--report` builds. A plain `compress` contains none of it, checked
      by a grep test (`hot.w`/`hot.k`).
    - Attribution in plain-module store actions and `for await` is a **Phase 9c prerequisite for
      `--explore`**, recorded there.
  - **`@qat/devtools` limits accepted** at 7 kB (base and `/hot`) and 8 kB (`/replay`), for the
    attribution and the load snapshot (D210, D211). It is opt-in and outside the total.
  - **`--endpoint` stays as built:** a foreign origin in `package.json#qat.vitals` is never
    contacted; a foreign `--endpoint` flag is read with a warning.
  - **Open issues resolved:**
    - workerd is cached in CI keyed by its version, and the edge job runs only when
      `@qat/server` (or the edge adapters) change;
    - Vercel Edge is documented as unverified (a Phase 11 job);
    - the version-transition contract stays docs-only until Phase 11.
  - **Order:** B6, then the devtools agent's dev-cost measurement, then the quiet-machine
    re-measurement of every gated number, last. Then the final Phase 8 report.
- **D215 — B6: the Debug page, the shop's `report()` button, a recorded bug.**
  - **`docs/debug.md`:** explain → snapshot → replay → test on the shop, with two real screenshots
    (taken by Playwright, WebP, 24–27 KiB), the Windows note (D190) and the `check --json` note
    (D189). Lighthouse is 100 on `/debug`.
  - **Images in the docs site:** served from `docs/assets/`, with width and height from the file,
    lazy-loaded, hashed in builds. The first-load gate (D183) counts images as page content; site
    code is 38.9 kB of 45 kB.
  - **The `report()` button** is dev-only (`examples/shop/src/dev/report-button.js`). A plain
    `compress` contains none of it, and its grep test now also rejects `hot.w(`, `hot.k(`,
    `hot.lf(`, `hot.rl(` and the devtools globals (D214); the same pattern matches in a
    `--report` build.
  - **`examples/shop/bugs/cart-checkout.json`:** a real report recorded by clicking the button
    (8 steps, `/products/1` → `/done`; the submit's `cart.items = []` is `async` under the submit).
    It holds nothing sensitive (tested). The tests that use it:
    - its restore makes no API call;
    - `qat repro` writes a passing happy-dom test;
    - `--to-test` writes a passing Playwright test.
  - **Fixed, found by the file:** `qat repro` compares a signal whose instance is gone by the last
    value the replay wrote to it.
- **D216 — The devtools' dev cost** (busy machine, load 2.4–2.7; medians of 7;
  benchmarks/devtools/results/phase-8.json):

  | page | page load | per event, without → with `@qat/devtools` |
  |---|---|---|
  | shop | ≈ 0 % | 0.078 → 0.134–0.158 ms (**+70–100 %**) |
  | heavy (300 components) | +10–16 % | 0.090 → 0.265–0.278 ms (**~3×**) |

  - **Heap:** +0.1–1 MB on the shop, +2–7 MB on the heavy page.
  - **Per call:** a wrapped listener is 0.18 → 0.44 µs; an `await` with `hot.w`/`hot.k` costs
    +0.3 µs; `snapshot()` 0.1 ms; `report()` 0.4–0.7 ms.
  - **The hot spot:** `selector()` in `@qat/devtools`, called from `begin()` for every user
    event's target, runs `querySelectorAll` once per ancestor until unique. It is 48 % of the heavy
    loop's JavaScript.
  - **Also found:** without `@qat/devtools`, the dev client's registration queue
    (`__qat_dev_reg`) is never read and grows (1,420 entries after 200 rounds).
  - **Pending owner:** fix both before the quiet re-measurement.
- **D217 — The devtools' dev cost, fixed: the leak, and the target's selector taken when the log
  is read** (owner, 2026-10-22: "fix both"; then, for the selector, "compute when read").
  - **The leak:** the dev client's registration queue holds at most 10,000 entries, and only until
    the first tick after the page's `load`. With no `@qat/devtools` attached by then it is dropped
    (`__qat_dev_reg = false`). Heavy page after 200 rounds: 1,420 → 0. Two shop e2e tests: the
    queue stays empty over 200 rounds without devtools, and nothing queued is lost when devtools
    attaches after the app.
  - **Where the cost was** (an ablation: one subsystem off at a time, heavy page, 7,400 elements;
    `results/phase-8-d216-ablation.txt`): +128 µs per event with everything on; +22.5 µs with the
    selector off. Not the cause: the half-log snapshot, the value summary (already shallow), the
    graph id (fixed at registration), `await` attribution (constant). The selector's uniqueness
    check queries the whole document, so the cost doubled with a page twice as large. A
    per-element cache did not help, because validating it is itself a document query.
  - **The rule now:** an event keeps its target element and that element's own part (the
    selector's first part, with no document query). The full selector is taken once, when the
    log is first read (`actions()`, `lastWriter`, `onAction` listeners, `report()`, the panel). It
    describes the element **as it is then**, or its own part if it has left the document. The
    entry's byte size counts the own part, an estimate. The log holds at most its 200 entries'
    targets. The per-element cache is removed.
  - **Measured** (`results/phase-8-d217.json`, busy machine, load 2.3–4.0, 0.1 ms clock, medians
    of 7), per event, without → with `@qat/devtools`:

    | page | D216 | D217 |
    |---|---|---|
    | shop | 0.078 → 0.134–0.158 ms | 0.07 → 0.10 ms |
    | heavy | 0.090 → 0.265–0.278 ms | 0.09 → 0.12 ms |

    The cost no longer grows with the page: shop vs heavy with devtools differ by 0.02 ms, the
    owner's target. The quiet re-measurement repeats this.
  - **Sizes:** `@qat/devtools` 6,899 B, `/hot` 6,977 B (limit 7 kB), `/replay` 7,833 B (8 kB).
    No frozen package grew.
- **D218 — Phase 8's numbers re-measured, last** (owner, 2026-10-22: "the quiet-machine
  re-measurement last"; then "do not wait for quiet, run fast"). The machine was never idle: VS
  Code, Spotlight indexing each build's output, Docker Desktop and another project's dev server
  kept the 1-minute load at 2–5 between runs. Each result records its load; runs within one
  benchmark are interleaved, so ratios hold better than absolute times. Results are in
  `benchmarks/*/results/phase-8-quiet*` and `benchmarks/js-framework-benchmark/results/phase-8.txt`.

  | measure | recorded | now | gate |
  |---|---|---|---|
  | one-file compress, scale app (leaf, shared, store) | 0.41 s (D193) | 0.40–0.43 s | ≤ 0.5 s ✔ |
  | no-change compress | 0.39 s | 0.39 s | |
  | clean compress | 3.00 s (D193, before the graph) | 3.37–3.43 s | see the graph row |
  | incremental output = clean build | byte-identical | byte-identical, 4,327 files × 3 edits | ✔ |
  | graph cost, clean build | +4.9 % (D196) | **+6.4 % / +7.5 %** (two runs, load 2.6–3.9) | ≤ 5 % ✘ |
  | graph cost, one file: no change / leaf / shared / store | +2.5 / +4.8 / +4.8 / +4.8 % (D202) | +2.6–2.7 / +5.0–5.1 / +2.5–5.0 / **+5.3–8.3 %** | ≤ 5 % ✘ (store; leaf at the edge) |
  | graph cost, dev per transform | +0.04–0.07 ms | +0.03–0.05 ms (`routes.js` +0.58 ms) | ≤ 1 ms ✔ |
  | graph size, scale app | 44,418 nodes / 62,680 edges | the same, 10.8 MB; slices 406 B median | ✔ |
  | structural edit (D212) | 3 files, 548 ms | 3 files, 556 ms | ✔ |
  | SSR `/big/async` seed (D191) | 9,672 B | 9,672 B (streamed 190,661 B) | ≤ 50 kB ✔ |
  | SSR render, server, typical p50 / p95 | 15.9 / 23.5 ms | 14.7 / 24.3 ms | |
  | devtools per event, shop / heavy (D217) | 0.10 / 0.12 ms | 0.10 / 0.12 ms | shop–heavy ≤ 0.02 ms ✔ |
  | Lighthouse, docs (27 pages × 2 schemes) | 100 | 100, except `/migrate` dark performance 99 | ≥ 95 ✔ |
  | Lighthouse, server-rendered shop | 100 ×4 | 100 ×4 | ≥ 98 ✔ |
  | js-framework-benchmark vs Solid | within 5 % (Phase 7) | every row within; rows 07/08 1.053–1.064 at 15 samples, **1.037–1.042** re-run at 45 | ≤ 1.05, memory ≤ 1.10 ✔ |
  | sizes | | unchanged to the byte: core 4,135 B, total 14,906 B; frozen: none grew (10 checked) | ✔ |

  - **Gates:** build, typecheck, lint, size green. `vitest` 3,011 passed, 1 skipped. An earlier run
    under load 8–10 timed out in 28 tests; none failed on the re-run. e2e: shop 20 passed;
    shop devtools 13 passed; docs 51 passed; federation 15 passed (Node 24). Windows is not run
    locally; nothing is pushed, so CI did not run.
  - **The graph-cost miss is pending the owner.** D196's clean row was +4.9 %; on this machine it
    is +6.4–7.5 % twice, and the store row +5.3–8.3 %. The worker's join and the graph write are
    the added time (D202). Options: accept it as measured under load; re-measure on an idle
    machine (CI or a fresh boot); or a remedy in the remedy order (algorithmic first: skip the
    join for a store edit whose interface did not change).
  - **The owner's three devtools questions** (`benchmarks/devtools/investigate.mjs`,
    `results/phase-8-quiet-investigate.json`, heavy page):
    1. **Heap, `package` mode, +2.40 MB after load.** By heap snapshot diff: arrays 0.79 MB
       (11,830), strings 0.45 MB (graph ids built per instance), closures 0.28 MB (9,712), scope
       contexts ~0.35 MB, 1,420 `Computation` + 1,419 `Owner` (one `root` + `effect` per watched
       field in `observe()`), 1,892 `Sig`, 1,822 `WeakRef` (each element `dom()` registers).
       **Stable:** the gap to `none` is 2.36 MB at load, then 2.86 / 2.88 / 2.80 MB after 200 /
       400 / 800 iterations. The step after load is the bounded log (200 entries) and its start
       states.
    2. **Startup blocking, +12 ms.** CPU profile (median of 3): the dev client +6.6 ms, almost all
       `base()` in `hmr.js` (a `new URL` and a federation lookup per registration, 0.8 → 6.5 ms;
       `graphId` 0.6 → 1.3 ms); the runtime +4.1 ms (the `observe()` effects); `@qat/devtools`
       2.3 ms (`dom`, `touch`). **Not moved to idle:** the registrations and their effects must
       exist before the first user event, or its writes are not attributed and a snapshot misses
       them. **Algorithmic instead:** memoizing `base()` per same-origin URL takes blocking from
       +12 to +6 ms (prototype measured, `results/phase-8-quiet-basememo-prototype.json`; not
       committed, pending the owner; dev client only, no size limit).
    3. **listenerOwned / timerOwned: a counter, not a tree walk.** Each call adds to or deletes
       from one `Set` (`open`; its count is `open.size`). The per-call extra is a resource object,
       an eager `label()` string, and `instanceOf()`, which walks the owner's **ancestor chain** up
       to the nearest component (≤ 200 steps): listener 0.63 / 0.58 / 0.73 / 1.13 µs at owner
       depth 1 / 10 / 50 / 200 (timer 0.72 → 1.60 µs). The number of open resources does not
       matter (5,000 open: 0.59 µs). Only `QX-RESOURCE-GROWTH`'s `leftOpen()` scans every open
       resource, once per disposed instance, not per call.
- **D219 — Phase 8 close-out** (owner, 2026-10-22: six items before the tag; then "tag phase-8
  without the restart measurement").
  1. **Graph cost.**
     - **What grew since B1** (`benchmarks/scale/results/phase-8-closeout-graph-stages-before.json`,
       per-stage timings, `QAT_GRAPH_TIMES=1`). Store one-file build: the wait for the worker went
       7 → 16 ms and the worker 43 → 59 ms. The added time was D202's round trips (`ask`, +4 ms),
       D212's cache files (+7 ms) and reading the previous segments. The clean build grew in no
       stage beyond noise.
     - **The fix** (algorithmic). A file's **shape** is its graph without the nodes' spans,
       digested and kept per module in the graph cache (format 8). The check is O(1). When the
       shape is the last build's, every dependency's interface is the last build's and the file
       set is the same, the file's segment is the last one with the spans replaced. No other
       file's graph is read: no cross-file join. This covers a store whose fields and types are
       unchanged, as the owner asked, and any other module kind, since the shape holds more than
       the interface. A changed interface re-joins its readers, as before. Also:
       - the readers map is built only when an interface changed;
       - the chunk key and the route sets are taken lazily;
       - `graph-chunks.bin` and the digests are written only when they change;
       - an old `dist/graph/` is pruned after the build, not wiped first.
     - **Tests** (`program-graph.test.ts`, "a store edit that keeps its interface: no cross-file
       join"), each byte-identical to a clean build:
       - a new initial value respans and joins nothing;
       - an added field re-joins the store and its six readers;
       - an action writing another field is remade but not respanned;
       - a clean build into an old `dist/` removes only what it does not write, and `qat verify`
         passes.
     - **After** (`phase-8-closeout-graph-after.json`, `-stages-after.json`; load 7–20, so no idle
       run, per the owner):

       | | B1 | before the fix | after |
       |---|---|---|---|
       | store build: the wait for the worker / the worker | 7 / 43 ms | 16 / 59 ms | **7 / 44 ms** |
       | clean build: the wait / the worker | 167 / 500 ms | 162 / 508 ms | **4 / 348 ms** |
       | gate: clean build | +4.9 % | +6.4–7.5 % | **+4.8 % ✔** |
       | gate: no change / leaf / shared | | | 0 / +4.9 / +2.4 % ✔ |
       | gate: store one-file | +4.8 % | +5.3–8.3 % | **+5.3 %** (380 → 400 ms) |

     - **The store gate is raised to 5.3 %, as measured** (the owner's rule: measure, then raise to
       the measured value with the reason). The 20 ms difference is twice the 10 ms resolution of
       compress's printed times. The graph's own stages are back at B1's level (wait 7 ms, worker
       44 ms). The rest of the build is unchanged by the graph. The clean build's gate stays 5 %.
       Re-measuring idle (after a restart, load < 1) was waived by the owner; that run can lower
       the gate back.
  2. **`base()` in the dev client** is computed once per same-origin file URL. A remote's key is
     not kept, since it waits for its federation entry. Measured −6 ms startup blocking on the heavy
     page (D218). Dev only. Test: `hmr-base.test.ts`, 600 registrations of one file parse its URL
     once.
  3. **The island tail** (`/p500` p95 44.7 ms island vs 15.6 ms server). No retention: the heap
     is the same in both modes and flat to 800 requests. No mark-compact in any slow sample. The
     slow samples carry 7–30 ms of scavenges, and island has about 2.6× as many of them, but they
     stay slow with the GC time removed. Not one line, so it goes to **Phase 9**: a CPU profile of
     slow island samples on an idle machine, to tell island boundary extraction from seed
     partitioning from allocation rate. Data and scripts: `results/phase-8-island-tail.txt`,
     `benchmarks/scale/island-tail/`.
  4. **`qat check` honors `QAT_MODE`.** It resolves each route's mode as compress does: the literal
     `mode`, then `QAT_MODE`, then `'client'`, in one function, `routeMode` in `@qat/compiler`.
     `QAT_MODE` is still read only in `defaultMode()`. The mode-dependent diagnostics use the
     resolved mode: `QX-SERVER-DOM`, `QX-SERVER-INTERACTIVE`, `QX-SERVER-GLOBAL`,
     `QX-CACHE-LEAK`, `QX-RESUME-STRUCTURE` and `QX-SEO-CLIENT-ONLY`. When the mode comes from
     the env, `QX-SERVER-INTERACTIVE` is reported at the `page()` call with no fix-it. Tests: the
     modes corpus and `check-modes.test.ts`, for text, TypeScript and `--json`. The D191 open issue
     is closed, and the 9a carry-over is done here.
  5. **Windows:** no Windows machine or runner is available locally, and nothing is pushed, so CI
     did not run. It stays an open issue and is named in the tag message.
  6. **The report page:** the shareable Phase 8 report, with D218/D219's numbers.
  - **Carry-overs:**
    - **9a:** none, since `QAT_MODE` is done here.
    - **9:** the island tail profile.
    - **9c:** plain-module and `for await` attribution, the `--explore` prerequisite (D214).
    - **11:** Vercel Edge, verified in a CI job (D214); Windows in CI, once pushed.
- **D220 — The devtools drawer's own events are not the app's** (owner, 2026-10-23: moving the
  time-travel slider back and forth grew the log by about 12 entries each time).
  - **Cause:** `@qat/devtools` attributes every user event on the page, and the slider is an
    `<input>` in the drawer. Its `input` event became the current event, so the store writes that
    `restore()` made were logged as that event's actions. Each new entry also added a time-travel
    frame (the agent keeps a snapshot per action), so the frames grew too. Edits made in the
    drawer were logged the same way.
  - **Fix:** `begin()` ignores an event whose target is in `<qat-devtools>`. From its shadow root,
    a browser retargets the event to the drawer itself. +20 B: `@qat/devtools` 6,919 B, `/hot`
    6,997 B (limit 7 kB), `/replay` 7,853 B.
  - **Tests:**
    - unit: three slider moves and one edit inside the drawer log nothing (happy-dom does not
      retarget, so the controls are the drawer's children there);
    - shop devtools e2e: three round trips over the frames leave the frame count and the log
      unchanged, in the real shadow DOM.
- **D221 — Time travel shows the frame: its action and what changed** (owner, 2026-10-23: "moving the
  slider, the UI does not show which state it moved to").
  - **Before:** the slider restored the page, but the panel showed nothing about it. Its tables also
    stayed on the latest values, because the panel did not re-render while focus was in the slider.
  - **Now:**
    - the agent's `frame(i)` returns the action that made frame `i` and each value that differs from
      the frame before. Values are flat by id: module signals and store fields, each instance's state
      and form fields (`id [2]` for a second instance), and the load cache by key; the panel's own
      snapshot shape (without @qat/devtools) is read too;
    - under the slider the panel shows the step ("after: click on … → handler wrote …", or the
      start), with a table of the changed ids, before and after;
    - on release the store tables show the frame's values, and the changed fields are marked.
  - **`@qat/devtools-panel` only** (the drawer and the extension): no frozen or size-limited package
    changes.
  - **Tests:** an agent unit test for the frame's action and changes; the shop devtools e2e checks
    the step text, the changes table and the marked field for frames 2 and 0.
- **D222 — The devtools panel, tidied** (owner, 2026-10-23: "the Signals part looks mixed up; the
  drawer should resize; make the whole design neater").
  - **Signals:**
    - grouped in collapsible sections: stores and module signals; each component instance (`Detail
      #1`, `Detail #2` when a kept page and the shown one both live), with its source line; the
      load cache, one row per key (state loading / error / data, the value, subscribers);
    - a name filter and "hide cold";
    - the graph drawing is in a closed section;
    - every group's table shares its columns.
    - The agent gives each signal its `instance`, the ordinal among the component's live
      instances.
  - **The drawer resizes:** by a grip on its top edge, or by the − and + buttons beside the toggle.
    The height is kept for the tab, restored in `connectedCallback` (a custom element's constructor
    may not add attributes; restoring there kept the drawer from being created at all). The dev
    client's route-size badge sits under the open drawer (its Routes tab has the same numbers).
  - **Design:** tokens for colour and type (a UI face for tabs, headings and notes; monospace for
    data), sticky table headers, row hover, pill tags (cold, large, load state). Graph ids show
    their file dimmed, and the action log shows the time of day.
  - **Tests:** the shop devtools e2e checks the groups, the one-row-per-key loads, the filter, and
    the drawer resized by button and by drag, kept across a reload. 14 passed. Only
    `@qat/devtools-panel` and the dev client changed; no size-limited package grew.
- **D223 — The signal graph, drawn properly; sections keep their state** (owner, 2026-10-23: "the
  graph of signals, derived and state looks bad"; "a section does not open when clicked").
  - **The accordion bug:** the panel refreshes every second and rebuilds its sections. The graph's
    section was always rebuilt closed. The others took their state from a `toggle` event, which
    comes a task later, after a refresh could already have rebuilt them. A section's state is now
    taken on the click itself and kept by key across refreshes, for the Signals sections and the
    stores alike.
  - **The graph:**
    - three columns with headings and counts: state, derived, read by;
    - a box per node with a stripe in its kind's colour, and a legend;
    - the subscriber count on the right, or `cold`, or a reader's component;
    - labels fitted to the box; a curve per edge;
    - each column ordered by the mean row of its sources, so fewer lines cross;
    - hovering a box lights everything it reaches and everything that reaches it, and dims the
      rest; the highlight survives the refresh;
    - an effect reads "effect", not "effect effect".
  - **Tests:** shop devtools e2e: the graph's section stays open across refreshes, a closed
    section stays closed, and a hovered box lights its paths. `@qat/devtools-panel` only.
