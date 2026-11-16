# Decisions · Phase 11 — completeness and operations

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: virtualization, the TanStack set, `qat upgrade`, live versions, governance. Oldest first; every
entry is as it was written.

## Phase 11 — completeness and operations

- **D293 (2026-10-30) — Phase 11a A1: virtualization, `@qat/ui/virtual`.**
  - **The primitive:** `virtual(items, { size, overscan, axis, measure, view, initial })`
    (packages/ui/components/virtual/virtual.ts, 1,195 B by size-limit, limit 1.2 kB; exported as
    `@qat/ui/virtual`, copied by `qat add` with whatever uses it). It is a window over the list;
    the nodes are a pool, recycled.
    - A slot's index and item are signals. One computed of the window writes the slots that
      changed; a write of the same value notifies nothing.
    - The ring is the pool's size: item i is slot i mod pool. Scrolling by a row hides the slot that
      leaves and fills the one that enters; no other row's bindings run, nothing is reconciled, no
      array is made. The list sees a new array only when the pool grows.
    - Two first designs were measured and replaced, both found by the benchmark:
      - each slot's index a computed of the window: every row's bindings were checked on every
        scroll step;
      - the ring taken modulo the window's own size, which moves by a row as the offset crosses
        rows: 18 rows remapped per frame instead of 1–2.
  - **Sizes:**
    - fixed (exact): closed form;
    - measured (`measure: true`, `size` the estimate): a ResizeObserver per drawn row, and a Fenwick
      tree of the differences from the estimate (O(log n) to update, O(log² n) to find an offset's
      row).
    - Scroll anchoring: a row above the view that changes size moves the offset with it, and the
      scroller has `overflow-anchor: none`.
  - **Variants:** `axis: 'x'` is horizontal; a grid is a virtual of rows and one of columns on one
    scroller. Sticky header: CSS, as DataGrid's.
  - **Keyboard:** `scrollTo(i)` brings row i to the nearest edge; its row is then drawn, to focus.
  - **aria:** `aria-rowindex` / `aria-posinset` come from the row template's index accessor
    (`entries(v)`), `aria-rowcount` from the list's own length. Keeping them out of the primitive
    paid for the 1.2 kB.
  - **(2) The compiler construct** (compiler virtual.ts):
    - `{for}` over a const bound to `virtual(…)` (imported from `@qat/ui/virtual` or a copied
      `…/virtual.ts`) compiles to `v.list((row, i) => …)`, the row and the index accessors, as a
      keyed row's. The row template is the compiler's, known at build, so 10a's selector applies.
    - In .qx the first argument is passed as a function, so the window follows the list.
    - The virtual is never a signal (no `u()`), never a snapshot, and not a QX-REACTIVE-ARG.
    - .tsx: `<For each={v}>`, with a `For` overload for a `list`-bearing value; `Virtual<T>` is
      declared `Iterable` for qx2tsx's type check only.
  - **(3) SSR:** the first window (from `view` px, or `initial` rows) is server-rendered, at its
    offsets, with the total size (through @qat/server/styles under strict CSP), and resume claims
    every node (server/test/virtual.test.ts).
  - **(4) keep:** the offset and measured sizes live in the virtual. When the scroller is laid out
    again (a kept page shown), the offset is written back.
  - **(5)** A virtual over a `derived(…, { incremental: true })` chain: a one-row change rewrites that
    one drawn row, and the delta results matched the chain (test/virtual.test.ts).
  - **Table, DataGrid, VirtualList on the primitive:**
    - DataGrid's rows are the recycled pool (flex rows, cells sized by their column); its
      reactive-graph case says that a sort rewrites the two moved cells and makes no row.
    - Table with `height` virtualizes; without it, every row as before.
    - VirtualList is a thin wrapper (and `measure`).
    - The .qx/.tsx twins compile byte-identical.
  - **Found on the way:** `style:x="literal"` (a string, not `{…}`) compiled to nothing. DataGrid's
    `<col style:width="44px">` had been silently dropped. It is now set once, as `{'…'}` is
    (corpus/virtual.test).
  - **The benchmark** (benchmarks/virtual/bench.mjs): 100k rows, the same shell, Qat against React
    19.2 + @tanstack/react-virtual 3.14.21 (pinned, 14 days old, `--ignore-scripts`; virtual-core
    3.19.6), CPU ×4, scroll by a real wheel gesture. Pages:
    - qat-plain: the data as React has it;
    - qat: a deep store in delta mode;
    - react.
    A smoke run on a busy machine, not the rows:
    - first render 39.6 against 90.3 ms;
    - scroll: script 0.27 against 0.87 ms per frame, script + style + layout 0.54 against 1.12 ms,
      412 against 1,235 B allocated per frame, 60 fps both;
    - one-row change 8.8 against 9.5 ms (delta mode 0.86 ms);
    - keystroke 12.5 against 19.1 ms;
    - jump to row 50,000: 0.01 against 2.6 ms;
    - memory 9.0 against 10.4 MB;
    - SSR TTFB 9.8 against 22.8 ms, 23 rows each.
    SSR HTML is 1.2 against 0.7 KB gzip: "raised, as measured" if the idle run confirms it. The
    reasons are Qat's early-event-capture boot and strict CSP's per-page stylesheet.
    "Zero allocations per frame" is not met as written: 412 B per frame are the scroll event's and
    the rows' new text. The gate as measured is fewer than TanStack's.
  - **Not measured — the official rows:** an idle machine (announced with 11a's window).
  - **Spec point (5) as worded** ("typing in a filter box costs the delta"): a keystroke changes the
    signal every filter callback reads, which by 10b's rule reruns the whole chain. Delta mode
    makes the one-row change cheap, not the keystroke. The plain filter is faster on a keystroke
    (12.5 ms) than the delta-mode one (405 ms: the first keystroke also builds the graph). Stated
    on the docs page.
  - **Accepted by the owner (2026-10-30).** Two gates are "raised, as measured", with their reasons:
    - per-frame allocation, 412 B: the scroll event and the text nodes; 3× below TanStack's;
    - the filter keystroke: 10b's chain rule is correct. Delta mode covers element changes, not
      predicate changes; a predicate index is a post-Phase-14 idea.
    - The SSR HTML, +0.5 kB, is accepted against 2× the TTFB.
    - The official 100k table is taken at the 11a window (deferrable to Phase 14).
- **D294 (2026-10-30) — Phase 11a A2: DataGrid's options, the TanStack Table set.**
  - **The shape:** `<DataGrid use={[…]}>`. Each option is a module of qat/ui's `grid/` folder,
    imported only when used. The headless core threads them (`grid/types.ts`: `GridOption`,
    `GridApi`):
    - columns through each option's `columns`;
    - rows through each option's `rows` stage (a source in, a source out);
    - sorting handed to a `sort` option;
    - what an option adds to a header cell (`head`), above the grid (`bar`), as rows of its own
      (`row`), and on a header key (`key`).
    - The core is 3,018 B own (limit 5 kB; it was 2,607). Density is now a state, and `virtual`'s
      `size` may be a function (paid in `virtual` by `view` defaulting to 600 px in place of
      `initial`: 1,198 B).
  - **The options are `.ts`, one surface for .qx and .tsx apps.** A `.qx` would need a `.tsx`
    twin, and `qat add` copies a folder's `.ts` on both surfaces. Their small UI is made with the
    runtime API, as compiled code makes it (`grid/dom.ts`: a shape parsed once, its events, its
    content; server-safe). Menus are qat/ui's Menu through `component`.
  - **The options and their own sizes** (`qat` and Menu not counted; scripts/size/grid-options.mjs):
    - `reorder()` (633 B): a grip dragged with 9b's `drag`, Alt+Shift+←/→ on a header cell;
    - `pin({ left, right })` (314 B): sticky with the offsets, an edge shadow;
    - `visibility({ hidden })` (324 B): a Columns menu of checkboxes. Persisted when the app opts
      in, by passing a signal it keeps (a `store({ persist })` field), so qat/ui takes no
      @qat/store dependency;
    - `group({ by, aggregate })` (834 B): a group's own row is kept per key, its rows and sums
      signals, so a sum that changes writes that cell and nothing else;
    - `facets({ columns })` (801 B): a filter menu per column, values with counts;
    - `multiSort()` (667 B): Shift+click, ▲1 ▼2 badges, aria-sort;
    - `density()` (336 B): an aria-pressed toggle;
    - `format.ts` (303 B): `number`, `currency`, `percent`, `date` through qat/i18n's `locale`,
      the formatters made once per locale and options;
    - `csv()` (602 B): the view as shown, RFC 4180, formula-leading values written as text, made in
      the browser.
  - **Delta mode:** `group` and `facets` use 10b's `incremental` (qat/collections/delta, groupBy
    end). The aggregates are folded per group on change, without callback reruns. A row moving to
    another group shifts the rows below it in the window: the recycled slots get new items, bounded
    by the window, not by the table.
  - **Found on the way:** DataGrid's table stayed `display: table` around block rows. Its `thead`
    row shrank to the first cell, and a sticky cell cannot stick outside its row's box. The table
    is a block now and each row as wide as its cells. Chrome caught it, happy-dom could not.
  - **Tests:**
    - packages/ui/test/grid-options.test.ts: 9 options × 2 surfaces;
    - packages/test/test/grid-options.test.ts: 6 reactive-graph cases — multi-sort writes the moved
      cells and two badges and makes no row; a reorder writes the two columns' cells; a group's sum
      writes one cell and the group's sum. Plus 8 golden-state sets, 216 snapshots;
    - the gallery: 8 option frames, their flows in Chrome (Alt+Shift+→, a grip drag, sticky under
      a sideways scroll, the menus, a group toggled, Shift+click badges, density, a CSV
      download), axe over all of it: 104 passed;
    - parity holds.
  - **The parity table** (docs/datagrid.md) is against TanStack Table 9.3.1, its stock features
    read from the package (≥ 2 weeks old, not installed). Every "no" has its reason:
    - global filtering: the app's `derived` before the grid;
    - row pinning: not asked of qat/ui yet;
    - cell selection: the cell is the keyboard's focus; a range is a later item;
    - cell spanning: the pool is one row shape.
    "Different": sub-rows (a group's open/close), pagination (virtualized; paging is
    `@qat/load/pages`), density and formatting (TanStack leaves them to the app).
    TanStack has no CSV export.
- **D295 (2026-10-30) — Phase 11a A3: @qat/load's three entries, the TanStack Query adapter.**
  - **Three entries, built apart; `@qat/load` itself untouched (1,369 B, as before).** Each is
    over the core and `@qat/load`, ≤ 400 B, in size-limit:
    - `@qat/load/pages` (400 B): the first page is a `createLoad`, so it is cached by key,
      rendered on the server and resumed. Later and earlier pages go into `items`, one deep store
      (`push`, `unshift`), so a page is element changes for `virtual` and delta mode. Cursors are
      `[prev, next]`. `loading()` covers every page. A later page's failure rejects its call.
    - `@qat/load/optimistic` (380 B): a proxy over the deep store records each write's inverse; an
      array's length is recorded first, so an appended element goes when it is undone. A rejection
      undoes those writes in reverse, in one batch; a write made meanwhile by others stays. A
      plain-object response that contradicts a value the draft wrote is a conflict: undone, then
      the server's values. Otherwise the server's values are merged in.
    - `@qat/load/retry` (389 B): count, exponential or fixed backoff, jitter (half to all of each
      wait), `when`, the load's signal ends it mid-wait. A write (`write: true`) is retried only
      when `idempotent: true` or the function carries `idempotent`.
  - **Cut to fit the 400 B:** `pages` has no `follow` option and no `hasPrev`. Following the window
    is one documented `effect` line, and `prev()` does nothing when there is no `prev` cursor.
    `optimistic` keeps its two `batch`es: without them an effect sees the draft's writes one at a
    time.
  - **Found by the shop, fixed with a test:** `pages` cleared `busy` in the fetch's `finally`,
    before writing the items and the cursor. A follower woken by `busy` saw the old cursor and
    fetched that page again (7 products of 5). `busy` now ends after both are written. The test is
    "a follower that asks whenever it can gets each page once"; it fails on the old code.
  - **Found by the shop under `qat dev`:** a package's own `.ts` (`@qat/ui/virtual`, a source file
    since A1) was served from `/@modules/` as it is, `application/octet-stream`, so the page did not
    load. `qat dev` now transforms a package's `.ts`, `.tsx`, `.mts`, `.qx` as it does the app's
    (a test in dev.test.ts). It was latent: before the shop, only qat/ui's own components imported
    `virtual`, by a relative path.
  - **A virtual list keeps its recycled rows when it shrinks:** hidden, holding their last items.
    A user sees the rows shown, but a test that counts nodes sees the hidden ones too. After a
    server-rendered page filtered to one row, it found three. The shop's `products` locator is
    `li:visible` now. The hidden rows are `display: none`, so they are out of the accessibility
    tree and the tab order.
  - **`qat api` operations say if they are idempotent.** Each generated function carries
    `.idempotent`: true for its method (GET, HEAD, OPTIONS, PUT, DELETE), or what the document's
    `x-idempotent` says. A POST with an idempotency key is `x-idempotent: true`. `retry` reads it;
    the generated types have it. The shop's generated contract is regenerated.
  - **`@qat/tanstack-query`** (130 lines, 1,045 B; `@tanstack/query-core` 5.104.1, already in the
    lockfile through launch/, a peer `^5.90.0`). It is in the bridges layer, since it is an adapter
    over a third-party library. Its `query(fn, options)` has load's shape over a `QueryObserver`,
    and `pending()` counts it. `queryClient(client)` provides a client to a subtree, or sets the
    app's when called outside a component. It is not a backend inside `load`, because that would
    mean opening `@qat/load`'s cache (a Map whose fields the build mangles) and moving its bytes.
    So it is a sibling with the same shape: the `load` macro stays `load`. A `query()`'s fields are
    called (`q.data()`).
    - Where TanStack's rules differ, they apply: a query refetches when its key changes, not on
      what `fn` reads.
    - Without a key it is the component's own: a key of its own, `gcTime: 0`, removed with it.
    - Found by its test: the observer's unsubscribe sat in the key effect's cleanup, so a key
      change unsubscribed it and nothing fetched. It now belongs to the component.
  - **Docs:** docs/load.md has a section per entry, the adapter, "which to use" (`load` by default;
    the adapter when a QueryClient is already shared: a React Query migration, a React island,
    TanStack's persisters or devtools), and the table against TanStack Query 5.104, the gaps closed
    marked.
  - **The apps:**
    - The shop's product list is `pages` + `virtual`, three products a page; the next page is
      fetched when the window is two rows from the end. The route has no `load` for it now: the
      list loads itself. Rows are absolutely placed, so the catalog's "grid" mode is a taller
      card row, not two columns.
    - The admin's status change (cancel, and its Undo) goes through `optimistic`, against
      `src/api.js`'s `setStatus`: a refusal puts the status back and says so in a toast.
    - The explore corpus has the race's twin `clean/08-optimistic-load.qx`: no finding. It still
      runs one save at a time, because two drafts of one field in flight cannot both be undone
      correctly (recorded in the docs).
- **D296 (2026-10-30) — Phase 11a closed: completeness, the TanStack set.**
  - **Built:**
    - A1 (D293): `@qat/ui/virtual`, 1,198 B;
    - A2 (D294): DataGrid's nine options, core 3,018 B of 5 kB;
    - A3 (D295): `@qat/load/pages` 400 B, `/optimistic` 380 B, `/retry` 389 B,
      `@qat/tanstack-query` 1,045 B.
    Frozen packages: none grew (core 4,131 B, `@qat/load` 1,369 B). Footprint: typical app
    9.07 kB of 11, everything the shop uses 13.98 kB of 15.
  - **Gates:**
    - met: virtual's 60 fps on 4× CPU (60.5); the compiler's row construct with 10a's selector; SSR
      of the first window, claimed by resume; `keep`'s offset and sizes; DataGrid's parity table
      with a reason for every "no"; each option's gallery frame, golden states, graph test and axe;
      the three load entries ≤ 400 B; the adapter ≤ 200 lines (130); the shop and admin moves;
      the explore race's fix;
    - raised, as measured (accepted in D293): allocation per frame, 412 B (event and text nodes;
      3× below TanStack); filter keystroke (delta mode covers element changes, not a predicate
      change); SSR HTML +0.5 kB against 2× TTFB;
    - not measured, pending the 11a window or Phase 14's measurement day: the official 100k
      table, Qat against TanStack Virtual on an idle machine (`node benchmarks/virtual/bench.mjs`).
      docs/virtual.md shows the busy-machine run and says so.
  - **Carry-overs:**
    - to the 11a window or Phase 14: the official virtual table;
    - after Phase 14: a predicate index for filter keystrokes; keep-cold (from D288);
    - qat/ui, when asked: DataGrid row pinning, a range of cells, nested sub-rows, cell spanning;
    - the compiler, open: auto-unwrap in `.qx` for `query()` and `pages()` results, as `load`'s
      fields have. They are called today (`q.data()`); a type-driven rule would cover them;
    - `optimistic`: two drafts of one field in flight cannot both be undone; one save at a time
      is the documented rule;
    - found on the way, not 11a's: examples/admin's `src/ui/toggle` is a stale copy with no CSS
      (`npm run ui` no longer adds it), so `qat check examples/admin` reports 4 errors;
      `packages/server/test/prioritized.test.ts` failed once in a full run and passed alone (a
      flake, for Phase 10's list).
- **D297 (2026-10-30) — the owner on 11a: accepted (D293–D296), and decisions.**
  - `@qat/tanstack-query` as a sibling `query()` with load's shape: accepted.
  - At the start of 11b: `.qx` auto-unwrap for `query()` and `pages()` fields (the load role,
    zero runtime bytes), and the shop's grid view on virtual's two-axis variant (D298).
  - The stale `examples/admin/src/ui/toggle` copy is `qat upgrade`'s first real case (B1).
  - The official 100k virtual table goes to Phase 14's measurement day.
- **D298 (2026-10-30) — 11b opening: `query()` and `pages()` read as a load; the shop's grid on both axes.**
  - **Auto-unwrap, compile time only.** A binding initialized by `query` imported from
    `@qat/tanstack-query`, or `pages` from `@qat/load/pages`, takes the compiler's `load` role.
    Its `loading`, `data` and `error` read as calls, as a load's do, and the call itself is left as
    written. Not another module's `query`, and not in `.tsx` (explicit calls there). The type view
    agrees: the shadow `.tsx` wraps the call in `__qx_load(…)`, typed so those three fields are
    values. A field already called (`q.data()`) stays one call; that is also new for `load`.
    Zero runtime bytes.
    - The load role brings the load rules with it: a setup-time read of `q.data` is QX-SNAPSHOT,
      as it is for a load.
    - Tests: the macros corpus (basic, pages, already called, nested, not another module's, .tsx)
      and the language corpus (loading is a boolean, a field-wise pass case).
  - **The shop's grid view** is a virtual of rows (chunks of `cols` products) and a virtual of
    columns (`axis: 'x'`) on one scroller. Grid: two columns of 260 px, rows 72 px. List: one
    column, rows 40 px. The markup is `role="list"`, rows `role="none"`, cells `role="none"`,
    products `role="listitem"` with their place in the whole list. A cell `<li>` inside a placed
    row `<div>` would be invalid HTML. The e2e selectors are `.products .product`.
  - **Found on the way:** an `{if}` as a virtual row's body crashed at run time: virtual styles
    each row node, and a block has no `style`. It is now `QX-VIRTUAL-ROW` at compile time (en
    and az), with a test, and docs/virtual.md says a row is one element.
  - **The shop's reactive-graph test** states the new exact sets:
    - a search writes the first row's product, its second cell, and the second row with its
      product;
    - the toggle writes the list, the second column (hidden) and the button: no row, and not
      Kettle's cell or product.
    Each case gets a fresh load cache and a reset URL. A case's `?q=` used to leak into the next.
- **D299 (2026-10-31) — 11b B1: `qat upgrade`, the ledger's runner; the public-surface check.**
  - **The rule:** no breaking change ships without its ledger entry
    (`packages/toolchain/upgrade-ledger.json`) and its codemod. A name removed from a published
    entry point or a qat/ui file needs an entry listing it in `exports`. CI fails otherwise:
    `test/surface.test.ts` against `surface.json`. That file holds 189 entries; any change asks
    for `node scripts/upgrade/surface.mjs --update`, so the next removal is seen.
    - The surface is the exported names: an entry's source parsed with oxc-parser, `export *`
      followed inside the package; qat/ui files read as `qat add` copies them.
    - A changed signature behind an unchanged name is not seen: that needs the types' diff, a
      later item.
  - **Versions:** every package was 0.9.0-rc.1 from Phase 6c to 11a, so the version could not tell
    a phase-9 project from HEAD. HEAD is now 0.9.0-rc.2, set by hand as rc.1 was; nothing is
    published.
    - The entries since then have `to: 0.9.0-rc.2`. The envelope entry's `to` moved from 0.9.0
      to 0.9.0-rc.2, the first number that carries it.
    - Versions compare as semver does, prereleases included (`upgrade/semver.js`; the ledger test
      uses it).
    - A project's version is the oldest of its qat packages' ranges in package.json, else
      node_modules, else `--from`. The upgrade moves the ranges, so a second run does nothing.
    - B3 turns the hand-written pre.json (tag `next`, no initialVersions) into a working
      Changesets pre mode.
  - **`qat upgrade [dir] [--from v] [--dry] [--json]`:**
    - It runs the shipped codemods of the entries between the two versions, in ledger order,
      through one map of pending writes: `--dry` writes nothing, and a later codemod sees an
      earlier one's work.
    - The report is changed / needs review / unchanged, plus the `addition` entries ("nothing to
      adapt"). `--json` is `upgrade` v1, a new schema in @qat/schemas.
  - **The codemods, each editing only what it proves:**
    - `0.9/ui-copies`: a qat/ui copy byte for byte one qat/ui shipped is replaced by the current
      file. The proof is `upgrade-ui.json`: the sha256 of every version of every copied file at
      each release tag, written by `scripts/upgrade/ui-history.mjs` (15 tags, 156 files, shipped
      in the tarball). A file an updated copy now imports is added, with its own imports. A copy
      the project changed is left for review. A copy nothing in src/ or index.html imports is
      named, never deleted: examples/admin's stale toggle, D297's first real case.
    - `0.9/ui-calendar-combobox-moved` (D285): an import of a name its copy no longer exports is
      pointed at the one copy of the same surface that exports it now. If no copy does, it copies
      the one current qat/ui file that does. If none, or two, it is left for review.
    - `0.9/check-json-envelope` (D176, reserved since Phase 8, now shipped): `qat check --json=0`
      in package.json scripts and .github/workflows becomes `--json`, and is left for review.
  - **The ledger** gains `ui-copies`, `ui-calendar-combobox-moved`, and 10b's and 11a's
    additions: `mode-auto`, `static-calls`, `incremental-collections`, `cold-stores`, `virtual`,
    `datagrid-options`, `load-entries`, `tanstack-query`. The schema stays v1, with three
    additive changes:
    - kind `addition`;
    - codemod status `report`;
    - an entry's `exports`.
  - **Found on the way:** `qat check` checked a module no page imports against the page's
    stylesheets, so every class of an unused qat/ui copy was QX-CLASS-UNKNOWN. That was
    examples/admin's 4 errors, and an upgraded date folder's, once its importer moved to
    calendar. Such a module is now checked against what it imports itself
    (`ProjectStyles.own`). Its stylesheet stays out of the page's. examples/admin checks with 0
    errors.
  - **The DoD test** (`test/upgrade.test.ts`) uses projects made by phase-9's own toolchain
    (`scripts/upgrade/fixture.mjs` from a built phase-9 worktree; fonts recorded by hash and
    taken from today's @qat/ui after checking the bytes). Each is upgraded, then `qat check` and
    `qat compress` run on HEAD's packages:
    - the shop template: its copies are qat/ui's as they are, its ranges move; 0 errors, it
      builds, and a second run does nothing;
    - phase-9-moves (old date and select copies, Calendar and Combobox imported from them, a
      changed badge.css, an unused toggle): 12 changes, 2 reviews, 0 errors, it builds.
    Also tested: `--dry` with `--json`; the json=0 rewrite; the version read.
  - **Docs:** docs/dev.md, "Upgrading: `qat upgrade`". Its commands run in docs-commands.
- **D300 (2026-10-31) — 11b B2: the live version transition, its design; level 0 built.**
  - **Where it lives** (the core, the qat package's frozen entries, the router, @qat/store and
    @qat/server are frozen, so nothing of it is in them):
    - `qat/version`, level 0: a new entry in the qat package, built apart, ≤ 400 B (399);
    - `qat/version/live`, level 1: the live switch;
    - `@qat/store/version`, level 2: `store({ version, migrate })`. The compiler routes a store
      literal with `version:` there, as `cold:` routes to qat/cold. The qat package cannot import
      @qat/store, a higher layer.
    - The spec's "≤ 400 B in the router or a new qat/version entry" is met by level 0's entry.
      Levels 1 and 2 are opt-in entries with their own size-limit lines. This is my reading,
      flagged for the owner.
  - **Level 0, built:**
    - `qat compress` writes `dist/versions.json` (schema `versions` v1). It lists this build (id:
      the hash of its chunk names; its chunks; module → chunk from the manifest; route paths; each
      component's state signature from the graph; each store's fields with shape and default, its
      version and migrate keys; the `qat api` operations by hash), then the earlier builds, newest
      first.
    - Up to `package.json#qat.retain` (3) earlier builds are kept, and their chunks are kept in
      dist/assets through the prune. Past that they go. A build that changes nothing keeps its id
      and adds no entry.
    - `current.added[<earlier id>]` is one pattern of the paths only this build routes.
    - When the app imports qat/version, compress writes the build's id into the page,
      `<meta name="qat-version">`. It is in the page, not in a chunk, because the id is made from
      the chunks.
    - The client: `outdated` is null until a newer build is seen, then that versions.json.
      `check()` reads the file (its URL made new each time, past caches). It runs at each
      `pushState` and `popstate`, and on `visibilitychange`. A pushed path that matches the newer
      build's `added` pattern for the running build is a full navigation, which loads the newer
      build. Nothing else reloads.
    - Found by its test: `false?.current` is not short-circuited, so `outdated` starts at null.
  - **`qat preview`: `QX-DEPLOY-NO-RETENTION`.** It is a warning when a kept build lost chunks.
    It is info when no earlier build is kept, as with a CI build from an empty dist/: the deploy
    guide (docs/compress.md, "Deploying") says to restore the deployed assets/ and versions.json
    before building.
  - **Level 2, the design:**
    - At compress, each store's fields are compared with the same store in each kept earlier
      build:
      - an added field whose start is defaultable (null, 0, '', false, [], {}): automatic;
      - a removed field: automatic, dropped;
      - a shape change, a removed field alongside an added one (a rename or a split), or an added
        field with another start: `QX-STORE-MIGRATION-NEEDED`, a build error naming the fields,
        unless the store's `version` went up and `migrate[version]` is written. Nothing is
        guessed.
    - At run time, `@qat/store/version` runs the written migrations in order, then normalizes:
      unknown fields are dropped, missing ones take their initial value. It does this on a
      persisted snapshot at load (the stored version is kept beside it) and on a live switch's
      snapshot.
  - **Level 1, the design:**
    - When the app uses `version:` or imports qat/version/live, compress builds with the
      recording build's instrumentation (`hot.c` with the signature, `hot.s` with name and tag),
      its `hot` from qat/version/live.
    - On `outdated`: the changed modules are those whose chunk name changed. The affected
      components are the running build's components in them.
    - It switches only if:
      - every affected component's signature is the same;
      - every changed store has its migrations;
      - every running `qat api` operation is in the new build with the same hash (additions
        allowed);
      - the chunk with the runtime is the same: two cores would be two reactive graphs.
    - It waits for a quiet moment: no request in flight (fetch counted: loads, mutates and form
      submits all use it), no focused input, no running animation, the browser idle.
    - It then imports the new chunks of the changed component modules and re-creates their
      instances with their states by name and tag, as dev HMR does. Changed stores are handed to
      their new module, migrated.
    - Any failure keeps the running build; the reason is in `__qat.explain('version')`.
- **D301 (2026-10-31) — 11b B2 level 2: `store({ version, migrate })`, built.**
  - **`@qat/store/version`** (442 B over the store, limit 500; @qat/store stays at 591). The
    compiler's `versionStores` routes a module whose store literal has `version:` there, as
    `coldStores` does for `cold:`. Both now share one router (`routeStores`); compress and
    `qat dev` apply both.
    - `migrate(def, state, from)`: the written steps from `from + 1` to `def.version`, in order,
      then the fields as `def.state` has them: unknown ones dropped, missing ones at their initial
      value (a copy).
    - `versionStore(def)`: a persisted state saved by another version is migrated before
      `store()` reads it, and the version is kept at `qat:<name>:v`.
    - A live switch's handoff, `globalThis.__qat_handoff['qat:<name>']` (the running build's state
      and version), is migrated into the new store, and the store is registered in
      `__qat_stores` for the switch to read.
    - StoreDef gains `version` and `migrate`, as types only.
  - **The build:** store shapes are read from src/, not from the graph, so the check runs before
    Rolldown. `qat compress` compares them with the stores of the builds it keeps and stops with
    `QX-STORE-MIGRATION-NEEDED` (each store, the build it differs from, and what to write) before
    writing anything. A store passes when:
    - every added field has a defaultable start, and none is removed alongside an added one;
    - or its version went up with a written `migrate` key in the new range.
    The JSDoc cast `/** @type {…} */ ([])` and `as` casts are read through.
  - **Tests:** the routing (compiler); `migrate`, a persisted v1 state read as v2, the handoff
    (@qat/store); the rules and a compress that stops, leaves versions.json as it was, then
    builds once `version: 2` and `migrate[2]` are written, its JS carrying versionStore
    (toolchain). Docs: docs/state.md.
- **D302 (2026-10-31) — 11b B2 level 1: the live switch, `qat/version/live`; the shop's five scenarios.**
  - **A live build:** the app imports `qat/version/live`, or a store literal has `version:`.
    Compress then compiles it as a recording build: components behind `hot.c` with the graph
    path, states `hot.s(name, kind)`, plain modules' stores and signals through `instrument()`.
    `hot` comes from qat/version/live (a new compiler option, `hotFrom`); there is no
    @qat/devtools in it.
    - Apps with server-rendered routes are not live builds: their HTML has no markers for the
      wrappers. Compress says so (`QX-VERSION-LIVE-SERVER`, info); levels 0 and 2 still apply.
  - **The import map, found by the shop:** chunks import each other by stable names through the
    page's import map, which cannot change. A newer chunk imported into an older page would get
    the older files.
    - So for each kept build, compress writes the newer build's changed chunks again under
      `assets/live/<id>/` (`versions.json` `live`). Each import points at the file itself: the
      running build's own hashed file where it is the same, the variant beside it where it
      changed. `import.meta.url` is read from the chunk's real place (its messages and assets).
    - Rewriting in the browser was not chosen: a blob URL is blocked by the app's own CSP,
      `script-src 'self'`.
  - **The runtime** (2,159 B; limit 2.2 kB, mine: the spec's 400 B is level 0's entry, D300).
    - `hot`: `c` and `s` as dev HMR has them, slimmed. A newer chunk's registration is taken only
      during a switch, so an older chunk the router loads later still renders the newer one.
      Store handoff: the running state, migrated through @qat/store/version, or copied
      field-wise for a store without a version.
    - `refusal(v)`, any of which keeps the running build:
      - the running build is not kept, or nothing was written for it;
      - the runtime chunk changed;
      - the route table changed;
      - a running `qat api` operation changed; its hash is now taken from the OpenAPI document,
        each schema it references written out, so a body schema change counts;
      - a running component in a changed module has another state signature;
      - a changed module is not one of a component or a store (what imports it would not re-run).
    - A quiet moment: no fetch in flight (counted by wrapping fetch), no focused input, no running
      animation; `requestIdleCallback` with a 2 s timeout, as headless Chrome was never idle.
      `status.reason` says what it waits for.
    - The switch: import the variants of the changed component and store chunks, re-create the
      mounted instances with their states, point changed stylesheets' links at the newer files,
      and move the meta's id. A switch that throws keeps the running build, with its reason.
    - Kept: the session's next navigation is a full one, which loads the newer build. That is the
      spec's (e).
    - `__qat.explain('version')` gives `status`.
  - **The shop:** checkout's typed values are a draft store (`stores/checkout.js`, persisted for
    the session). The form starts from it and writes back. The shop itself is not a live build:
    live switching is opt-in, and a live build changes the whole output, its recording calls among
    it. The scenarios' copies opt in, as a deploy would: `import 'qat/version/live'` and
    `version: 1` on the draft. Found on the way:
    - @qat/store cannot have a state field named `name`: a store is a function, and its `name` is
      read-only. The draft says `fullName`. Carry-over: a check, or a fix inside the frozen store's
      bytes.
    - In `.qx`, an imported store's field inside an object literal passed to a function passes
      the signal, not its value, and the type check lets it through (`initial: { email:
      draft().email }` is the way). Carry-over to the compiler.
  - **The five scenarios** (examples/shop/e2e/version.spec.js, Chrome; each builds a copy with
    `qat compress`, serves it with `qat preview`, types into the checkout, changes the copy,
    builds into the same dist/, and lets the page see it), 5/5:
    - (a) a validation changed: switched; the page not reloaded, values intact, the newer message
      at a submit;
    - (b) `address: null` added to the draft: migrated by itself, switched, intact;
    - (c) `zip` renamed to `postcode` without migrate: the build stops with
      QX-STORE-MIGRATION-NEEDED; versions.json is unchanged, the page runs on;
    - (d) the same with `version: 2` and `migrate[2]`: switched; intact, and sessionStorage holds
      the migrated draft;
    - (e) OrderRequest gains `note` (`qat api` regenerated): kept, "the api operation
      orders.create changed"; the order is placed on the running build; /done is a full
      navigation into the newer one.
  - **Refined by the full suite:**
    - QX-STORE-MIGRATION-NEEDED applies only to a state that outlives a build: a persisted store,
      or every store in a live build. A store in memory in an ordinary build starts anew with each
      page; the program-graph test adds such a field.
    - A kept chunk keeps its source map.
    - An audience build's entry lists only the components, stores and routes it holds: the
      officer build named /admin through the program's whole graph.
    - A first build without a versioned store, then one with it, moved a package chunk
      (`@qat/ui/intl/az.js`); the switch refuses that, rightly. Version the store before it needs
      a migration.
  - **Federation:** a remote built by compress has versions.json and retention. A shell's session
    is pinned to the remote build it booted with by construction: its import map is made once,
    from the qat.json it read. Tested on the payments remote: after a redeploy, every file the
    earlier qat.json named is still served.
    - A live switch per remote and an explicit `pin` option are carry-overs (a shell can only
      re-boot to change a remote's build).
  - **Tests:** the refusal rules and state by name (happy-dom), the variants' rewrite, the remote's
    retention, the five scenarios. Docs: docs/compress.md, docs/runtime.md.
- **D303 (2026-10-31) — 11b B3: governance; channels, versioned docs; what it found.**
  - **GOVERNANCE.md:**
    - today, one owner decides what is built, the budgets, and what is published;
    - where decisions are written: DECISIONS.md, RFCs, and the upgrade ledger with its rule (no
      breaking change without its entry and codemod, CI-held: D299);
    - the rules no decision skips;
    - how this changes: a maintainer per area; then three or more maintainers deciding by
      consensus, a vote, the owner breaking a tie and keeping a veto over publishing and licensing;
      a successor.
  - **RFCs (`rfcs/`):**
    - the README: when one is needed (a new package or entry point, the public API, the language,
      semantics, a budget, anything breaking), the steps (proposed in a pull request; numbered on
      acceptance; declined ones merged with the reason), the statuses and an index;
    - `0000-template.md`;
    - `0001-live-version-transition.md`, implemented: a retroactive record of D300–D302, so the
      index starts with real work.
  - **SECURITY.md:** reports go through GitHub's private vulnerability reporting (the Security tab;
    the email address stays a placeholder until the domain is set). The supported versions are
    the latest `0.9.0-rc.N` on `next`, and the latest stable once it exists.
  - **Release channels:**
    - `next`: prereleases `0.9.0-rc.N` under the npm dist-tag next;
    - `stable`: releases under latest.
    - The release workflow has a `channel` input. Its pack job stops a version that does not
      belong on the channel; the GitHub release is a prerelease only on next; the tag goes to
      `npm publish`. scripts/test/release.test.ts holds it.
    - `.changeset/pre.json` was a hand-written stub (tag `next`, no initialVersions), which
      Changesets cannot read. It is now Changesets' own pre mode: tag `rc`, initial versions those
      of 0.9.0-rc.2. `pnpm changeset status` plans 0.9.0-rc.3 for the fixed group. Nothing was
      versioned or published.
  - **Found by the channel check, a release blocker since 9b:** `@qat/toolchain` depends on
    `@qat/ui` (`qat add` copies from it), but `@qat/ui` was private, at 0.0.0. A published
    toolchain would not install, and Changesets refused the tree. `@qat/ui` is now publishable:
    0.9.0-rc.2 in the fixed group, a LICENSE, `qat` as a peer, engines. The surface check covers
    its entries.
  - **Versioned docs:**
    - The site serves the current docs and the previous minor's, under `/v/<minor>/<page>`, from
      `docs/archive/<minor>/`. `scripts/docs/archive-docs.mjs <minor>` writes it when a minor
      starts and removes any older archive.
    - The docs plugin gains `~docs/archive` (`paths`, `archived(minor, slug)`, each page its own
      chunk, its images emitted).
    - The current minor's pages are served at `/v/<current>/<page>` too, canonical at their own
      address, so those addresses keep working once the minor is archived. The route therefore
      always has paths. An empty `paths` had made `--static` leave the route to the browser and
      answer unknown addresses with the 200 shell. Fixing that in the router's entries cost the
      frozen router 1 B, so it was not done there.
    - `pages/doc.qx` renders both: the previous minor's page under a note, in en and az, linking
      the current one. Its links stay in its minor (`docHref` with a base). A page of its own cost
      the site 813 B.
    - 0.9 is the first minor, so there is no archive yet. A build with a test archive prerendered
      `/v/0.8/*` with links inside it; `examples/docs/test/archive.test.js` holds the reading and
      the links.
  - **Discussions:** `.github/DISCUSSION_TEMPLATE/` (Ideas, Q&A), with a contact link in the issue
    chooser.
    - **The owner's two settings:** enabling Discussions, and private vulnerability reporting, are
      repository settings. Nothing here changes them.
  - **Found on the way:**
    - `qat check` on examples/docs had 4 TS errors since 10b B2: `static(…)` in the type view is a
      strict-mode reserved word. The shadow now writes the scanner's `_qstat` (the same length),
      typed in qx-env.d.ts; examples/docs checks with 0 errors.
    - B2's retention put the kept builds' chunks into the page's import-map integrity list. That
      was wasted bytes in index.html, and the SRI e2e (server, static and island modes) picked an
      old chunk. `addIntegrity` takes `skip`: the kept builds' chunks and their variants. A list
      of this build's own chunks would have left out its workers.
    - The docs site's size check summed every file in assets/, the kept builds' too. It measures
      this build now (`versions.json` `current.chunks`).
    - **Raised, as measured:** the docs site's code goes from under 50 kB to under 51 kB. It is at
      50.4 kB with the versioned docs (the archive module 231 B, the note and canonical link in
      doc.qx, the route); a page of their own would have cost 813 B more.
    - Every docs page now names its current address as canonical, and `--static`'s sitemap lists
      only canonical addresses, so the `/v/<current>/…` copies stay out of it (79 URLs). A
      `<link>` inside an `{if}` within `<Head>` was not rendered on the server: a carry-over for
      @qat/head.
- **D304 (2026-10-31) — 11b B4: Vercel Edge verified; delta navigation on the edge targets; the platforms page.**
  - **Vercel Edge, in a CI job** (D192 had left it unverified, since its runtime cannot be run
    locally). `examples/vercel-edge` uses `edge-runtime` 4.0.1 (with @edge-runtime/vm 5.0.0 and
    its primitives, all from December 2024, past the two-weeks rule; installed without scripts),
    the runtime `vercel dev` runs Edge Functions in: their globals, no `process`, `require` or
    Node built-ins.
    - serve.mjs builds examples/ssr with the generic `edge` adapter, bundles
      `dist/server/fetch.mjs` into one script, and runs it there as the function. A Node front
      serves dist/'s files, as Vercel's CDN does, and streams the function's answers.
    - examples/ssr's render-mode and delta suites run against it, unchanged: 9/9.
    - The CI job `vercel-edge` runs when the edge path changes, as the workerd job does (D214).
    - Deploying to Vercel itself stays the host's part; nothing was deployed.
  - **Found by it:** the edge targets had no delta navigation. Their handler was `createHandler`
    with `withStyles` only; node's adds `withDelta`. @qat/server/delta needs no Node API, so both
    edge builds (`fetch.mjs`, `_worker.js`) now wrap it, as node does. workerd's suite (10/10) and
    the adapter tests (18) pass.
  - **Also found:** the first run's streaming test failed on the test's own front, which buffered
    the function's answer; Vercel streams. The front streams now.
  - **The platforms page** (docs/server.md#edge): one table, by platform, of what works. The
    columns are Node, Cloudflare Workers on edge-cloudflare, Cloudflare Workers and Vercel Edge
    on edge, and a static host. The rows: routes and streaming, delta navigation, forms without
    JavaScript, federation fragment and import, the live version transition's three levels, and
    Node APIs. Then where each column is tested.
    - Retention on hosts that make each deploy a fresh copy (Vercel, Cloudflare Pages): build in
      the restored last dist/.
    - Deno and Bun are named as expected, not tested.
  - **Cloudflare `nodejs_compat`:** already done (`edge-cloudflare`, D207). Nothing more was
    needed here.
- **D305 (2026-10-31) — 11b B5: the case study's measurement kit, prepared; nothing measured.**
  - **`benchmarks/case-study/`**, its dependencies already in the lockfile (lighthouse 13.5.0,
    @playwright/test).
    - `measure.mjs --app <dir> --site <url>` gathers:
      - each route's first-load bundle (gzip, chunks) and the field p75 (LCP, INP, CLS, with the
        sample count) over `--window`, through `qat budget --json` on the app's build and its
        own `@qat/vitals` endpoint (`--endpoint`);
      - the device split from the app's own counter (`--devices`);
      - Lighthouse on each route of the deployed site (`--lighthouse`: the mobile profile, the
        four categories, LCP, TBT, CLS).
      It writes `results/<site>-<date>.json` and `.md`.
    - TEMPLATE.md is the study's outline: the app; what each route loads; Lighthouse; devices;
      what changed and what it cost, said as plainly as what worked; how to reproduce.
    - PRIVACY.md says what is read (the build, the app's aggregate endpoints, the public pages)
      and what is not (nothing per user or per visit; no cookie, session or log; nothing sent
      anywhere). A study is published only with the app owner's consent, the app named only if
      they agree.
  - **Identifier-free by construction:**
    - an endpoint off the site's origin is refused, as `qat budget`'s are (D207);
    - the device counter must be an object of counts per device class (mobile, tablet, desktop,
      other), and any other key is refused, so a counter holding rows or identifiers cannot be
      read;
    - the vitals beacon carries no device field, and none was added: the split is the app's own
      aggregate.
  - **Tests:** scripts/test/case-study.test.ts runs the kit on the shop's build with a vitals file
    and a device counter (bundles, p75 from 4 samples, shares, the filled report), and checks the
    refusals.
  - **The study itself** is written when the owner names an app: a Phase 14 deliverable if none
    comes earlier.
- **D306 (2026-10-31) — Phase 11b closed: governance and operations.**
  - **Built:**
    - the 11b opening (D298): `query()`/`pages()` read as a load in .qx; QX-VIRTUAL-ROW; the
      shop's grid on two axes;
    - B1 (D299): `qat upgrade`, the ledger's codemods, the public-surface check, 0.9.0-rc.2;
    - B2: the live version transition. Level 0 (D300): versions.json, retention, qat/version at
      392 B, QX-DEPLOY-NO-RETENTION. Level 2 (D301): @qat/store/version at 442 B,
      QX-STORE-MIGRATION-NEEDED. Level 1 (D302): qat/version/live at 2,159 B, build-written
      variants;
    - B3 (D303): GOVERNANCE.md, rfcs/, SECURITY.md, the next/stable channels, versioned docs,
      discussion templates, @qat/ui publishable;
    - B4 (D304): Vercel Edge verified in its runtime, delta navigation on the edge targets, the
      platforms table;
    - B5 (D305): the case study's kit.
    - Frozen packages: none grew (core 4,131 B; store 591 B; router 2,876 B).
  - **DoD:**
    - `qat upgrade` from phase-9 to HEAD with zero manual edits: met. The shop template, and a
      project with moved copies, check with 0 errors and build.
    - The live version transition's five scenarios: green (5/5 in Chrome).
    - Governance files in place, nothing published: met. Two repository settings are the owner's:
      Discussions, and private vulnerability reporting.
    - Edge platforms documented and verified: met (workerd; Vercel's Edge Runtime, 9/9).
    - The measurement kit: met; the study waits for an app.
  - **Gates measured on a loaded machine:** load averages of 8–10 during the e2e runs, and 25 in
    the last full run. That run failed 8 tests in 10 files; rerun when the load had fallen, those
    10 files passed (1,289 tests), as did workerd (10/10). Full shop
    and docs runs failed tests that passed when rerun alone, twice (the shop's server mode,
    the docs' phone sheet and first-load). They are listed as load flakes, not regressions. The
    timed gates still wait for Phase 14's measurement day (D292, D297).
  - **Carry-overs:**
    - **12:**
      - a live switch for server-rendered routes (markers in the server's HTML);
      - per federation remote, with an explicit pin;
      - @qat/store's `name` field (a store is a function: a check, or a fix in its bytes);
      - .qx passing an imported store field's signal inside an object-literal argument;
      - `{if}` inside `<Head>` not rendered on the server;
      - the public surface by signature, not names only (a types diff).
    - **14:**
      - the official 100k virtual table (D297), and 10b's windows;
      - the case study, when there is an app;
      - the first `changeset version` and publish (the owner's);
      - the security email's domain;
      - Deno and Bun runs of the edge build.
    - **Owner, any time:** enable Discussions and private vulnerability reporting.
