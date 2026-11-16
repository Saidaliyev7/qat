# Decisions · Phase 12 — collaboration

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: the live switch, `qat/sync`, live server signals, scenarios, Yjs. Oldest first; every
entry is as it was written.

## Phase 12 — collaboration

- **D307 (2026-10-31) — Phase 12 A3, A4: a store field named `name`; a store field in an object
  literal given to a call.**
  - **A3, @qat/store (frozen):** a store is a function that reads its view, so its own `name` and
    `length` are read-only and a state field so named could not be set. Fields are now defined
    (`Object.defineProperty`), not assigned. The store is 590 B (was 591): zero net bytes, the
    baseline lowered. Actions stay assigned: defining them too cost 4–9 B, so an action named
    `name` or `length` is still not supported. qat/cold took the
    same fix (1,679 B, under its 1.7 kB). Tests: read, write, persist and the view for `name` and
    `length`.
  - **A4, the compiler:** an imported store field read at setup inside an object or array literal
    that is an argument of a call (`form(x, { initial: { email: draft.email } })`) is its value:
    `u(draft).email`. Unchanged, as before: a field given directly (`go(draft.email)`, the
    callee decides), a field read in a closure (read live), a method call and an assignment
    target. Corpus: the output, and the value's type at run time.
- **D308 (2026-10-31) — Phase 12 A5: `{if}` and `{switch}` inside `<Head>`.**
  - **The cause:** `<Head>` (frozen, browser and server) reads its children once and keeps the
    elements. A block's output is a marker and a branch, not an element, so a conditional
    `<link rel="canonical">` was dropped on the server (and in the browser).
  - **The fix is the compiler's, zero bytes in @qat/head:** inside `<Head>` imported from
    `@qat/head`, `{if}` compiles to a conditional expression and `{switch}` to a switch that returns
    the case's elements. Both are read when Head reads its children. A `Head` from any other module
    keeps reactive blocks. `{for}` is unchanged; none of the apps needed it.
  - **The rule, documented in head.md:** the choice is made once, at setup. Attributes stay reactive.
    For a choice that changes later, put the `<Head>` inside the `{if}`.
  - **Model equivalence:** the output changes only inside such a `<Head>`, where the old output
    rendered nothing.
  - **Tests:**
    - the corpus (the output; another module's Head; document.head in the browser);
    - the server's carry test (the server's `<head>`, then resume);
    - the docs site: doc.qx's canonical link back in `{if}`, plus an e2e check that each page has
      one canonical link (/docs, /state, /v/0.9/state).
- **D309 (2026-10-31) — Phase 12 A6: the public surface by signature.**
  - **What is kept:** `packages/toolchain/surface-types.json` holds each published entry point's
    names (94 entry points, 612 names) with their types, as TypeScript's checker writes them:
    - functions by their signatures (overloads too) and their own properties;
    - classes by constructor, statics and public members;
    - interfaces by their members, type aliases by their body, with type parameters as written.
    Paths are repository-relative. A run of string literals in a union is sorted: the checker's
    order follows type creation, which an unrelated edit can change. qat/ui's `.qx` files keep
    names only (surface.json).
  - **The check:** `scripts/upgrade/surface.mjs` (CI: test/surface.test.ts) prints a changed
    signature as a `.d.ts` diff of its entry point. A name whose signature changed needs a ledger
    entry listing it in `exports`, as a removed name does. The kind is `addition` when old code
    still compiles, `breaking` with its codemod when it does not. The author classifies; the check
    sees that a change happened.
  - **Why the author classifies:** a cross-version assignability check would need both versions'
    types in one program. Their names collide and the old text refers to types that may be gone.
    One rule (every change is listed) is simpler, and the diff is in front of the reviewer.
  - **Since 0.9.0-rc.1:** 32 signatures changed: options, overloads and fields added. They are listed
    in one ledger entry (`signatures-rc2`, addition). Two of them hold more for tools that read them:
    `Expose.file` is optional, and DIAGNOSTICS entries carry a docs page. A test rebuilds rc.1's
    signatures from `git archive` and requires each change to be in the ledger.
  - **Where it lives:** `src/upgrade/signatures.js` imports `typescript`, the toolchain's optional
    peer. Only the repository's script and test load it; the CLI does not. It takes 1.5 s over the
    whole surface.
- **D310 (2026-10-31) — Phase 12 A1: server-rendered routes in the live switch.**
  - **What was in the way:** D302 kept apps with server-rendered routes out of live builds; the
    wrappers' markers were not in the server's HTML. Measured, the wrappers claim the server's nodes
    as any resumed component does. Only the two markers, fresh nodes, were put elsewhere by the
    claim (after the instance).
  - **The fix in qat/version/live:**
    - At mount, a wrapper whose start marker is not right before its first node puts both markers
      around its nodes. In a client-rendered page they are already there; nothing moves.
    - The server's build has no wrappers and needs none.
  - **Re-created from the seed and the current state:** a re-created component keeps its states by
    name and kind, as before. Its `load` now starts with the running one's data. The newer load's
    first call to its function passes an aborted signal: it tracks what the function reads, and a
    function that hands the signal to `fetch` makes no request. This is how `@qat/resume` seeds a
    load. It holds in client-rendered builds too.
  - **The markup check (Level 0 otherwise):**
    - A resumable live build writes `markup` into versions.json: each component module and a hash
      of its templates.
    - A switch needs every changed module's markup to be the same. A component still waiting to
      claim the server's HTML (`later`), and the newer server's next pages (delta navigation),
      need the markup the page was rendered with.
    - A changed template keeps the running build, with the reason
      (`src/layouts/shell.qx: its markup changed`); the next navigation loads the newer build.
    - It is per module, not per component: a changed template in a module refuses even for a
      component that is not running. That is conservative, and correct.
  - **QX-VERSION-LIVE-SERVER** is no longer emitted (it was an info note in compress, not a
    registered code).
  - **Size, raised as measured:** qat/version/live is 2.31 kB, up 150 B from 2,159 B. The limit
    goes from 2.2 kB to 2.4 kB. The bytes: the markers' placement, the load seed and the markup
    check. No frozen package changed.
  - **Tests:**
    - unit: the markup refusal;
    - server (happy-dom): a live build claims the server's nodes with each instance between its
      markers; a real switch on a resumed page imports the newer card's variant where `live()`
      imports it, re-creates it in place with its state and its load's data, makes no request, and
      leaves the page's other nodes as they were;
    - the shop in Chrome, QAT_MODE=server, with the server restarted as a deploy restarts it:
      (f) scenario (a) on a resumed page switched in place, the claimed shell's node the same;
      (g) the resumed shell's markup changed, so the build was kept and the next navigation loaded
      the newer one. All seven version scenarios pass.
  - **And D309's check, found by this change:** renaming a parameter (`hot.l`'s `_n` to `name`)
    counted as a changed signature. A parameter's name is not something a caller adapts to, so the
    comparison now leaves names out. The stored text keeps them, for the `.d.ts` diff.
- **D311 (2026-10-31) — Phase 12 A2: federation remotes in the live switch, one at a time.**
  - **The entry:** `@qat/federate/live` (800 B; limit 850 B, qat/version/live not counted). It is
    built apart, so `@qat/federate` (frozen, 1,947 B) is unchanged. A shell imports it. A remote
    takes part when it is a live build: it imports `qat/version/live`, the rule an app follows.
  - **What a remote's build adds:**
    - `qat federate` writes `build` (its versions.json id) into `qat.json`, and `contract` (a
      12-hex hash of `custom-elements.json`) when it defines elements.
    - A live remote's hot ids carry its name (`payments:src/pages/checkout.qx`): the page holds the
      shell's components and every remote's in one registry.
  - **The decision, per remote.** When the page comes back or navigates, each remote's `qat.json`
    is read again (`no-store`). For a newer build:
    - pinned (`pin: ['payments']` in the shell's qat.federate.js): not switched;
    - another contract: kept, `its contract changed (custom-elements.json)`, since the shell was
      checked against the elements it booted with;
    - a React, Vue or Angular remote: kept, and the next full load has it. Their elements are
      defined once and mount through the import map, which cannot change.
    - otherwise qat/version/live's `into(v, base, running)` decides, with the remote's directory as
      `base`, from its versions.json, and switches at a quiet moment.
    A kept remote holds back no other. `__qat.explain('remotes')` gives each one's state and reason.
  - **qat/version/live, generalized:** `refusal(v, running)` and `into()` serve the shell and each
    remote alike. The shell's own switch goes through `into()` too. It stays at 2.39 kB, under its
    2.4 kB limit: one refusal message was shortened ("nothing to switch: not a live build, or
    nothing changed").
  - **Found by the remote's e2e:** a remote's chunks import each other by hashed names. A changed
    page therefore renamed its route table's chunk, and the switch refused ("src/routes.js
    changed"). The fixes:
    - A live remote's versions.json has `code`: each module's chunk hashed with the hashed names it
      imports left out. A switch compares that.
    - The live variants rewrite a hashed relative import: to the running build's file when it has
      that file, else to the variant beside it.
  - **`pin` costs @qat/federate nothing:** storing it in `federate()` cost +12 B in a frozen
    package. The inline boot that `qat dev` and `qat compress` write sets `__qat_federation_pin`
    before calling `federate()`; FederateOptions documents the option.
  - **The federation example's shell** imports `@qat/federate/live`. Its suites pass: 22 built
    (1 skipped) and 7 dev.
  - **Tests:**
    - unit: a switch decided from the remote's versions.json with its directory as base; a contract
      change keeps only that remote while the other switches; pinned, framework and refused
      remotes, each with its reason;
    - toolchain: the boot keeps `pin`; variants point at the running file or the variant;
    - Chrome (examples/federation/e2e/live.spec.js), on copies of payments and account served on
      their own ports through the shell's overrides:
      (1) payments deployed with a changed handler switches in place, its tips kept, the newer
      handler in force, account untouched;
      (2) payments' element gains a prop and account changes in the same round: payments is kept
      for its contract, while account's profile is re-created with its load's data and no new run.
    - The federation e2e needs Node ≥ 22.22.3 for the Angular CLI. It ran on 24.22.
  - **Ledger:** `live-remotes` (addition) lists the three signatures that changed: FederateOptions
    (pin) and `refusal`.
- **D312 (2026-10-31) — Phase 12 B1: `qat/sync`, shared state that merges after time offline.**
  - **The CRDT, chosen by size and merge semantics (measured in a scratch install, nothing added):**
    - Yjs 13.6.33 (Doc, Array and Map, minified): 28,980 B gzip;
    - Loro 1.17.1: 1,202,156 B gzip of WASM (and under two weeks old);
    - Automerge 3.5.0: 1,142,170 B gzip of WASM.
    None fits the 3 kB gate, so the CRDT is Qat's own, op-based. Objects are LWW maps (Lamport
    clock, then client id). Arrays are RGA: an insert goes after its element and past newer inserts
    there. Removals are tombstones, and `a[i] = v` is an LWW register on the element (a removal
    wins). A written value is copied in, its nodes' ids derived from the op's, so every replica
    builds the same tree. Ops are idempotent; one whose node or element has not arrived waits. A
    map's key order follows arrival and may differ between clients: order belongs to arrays.
  - **Sizes:** `qat/sync` 2.17 kB gzip with the CRDT (limit 3 kB). The CRDT alone is 665 B (limit
    1 kB). `qat` and `qat/deep` are not counted. It is built apart: frozen packages unchanged.
  - **The API:** `shared(initial, { room, version?, migrate?, persist?: 'local', url? })` is read
    and written as a deep `state`. `room(doc)` gives `status` (connecting, open, offline, outdated,
    denied), `pending`, `present(state)`, `others` and `me`. `Secret<T>` is reserved as a type.
    The initial value's nodes have fixed ids, so clients agree on a fresh room without an op.
  - **Transport:** a WebSocket to this origin's `/__qat/sync` (or `url`), with backoff from 0.5 s
    to 10 s plus jitter. Writes are pending until the relay echoes them; a reconnect resends them,
    and the relay dedups by id. `persist: 'local'` keeps the log and pending writes across a reload.
  - **Versions:** the first client of a newer version raises the room's and runs its `migrate`
    steps as writes, after the log is applied. Older clients, connected or joining later, are closed
    with 4009 (`outdated`) and do not merge. Two clients migrating at once can both insert: a
    documented v1 limit.
  - **The relay, `@qat/sync-server`** (258 LOC with its stores; `ws` 8.22.0, the toolchain's):
    - `relay({ store, cap })`, `attach(server, r, { onJoin, path })`. onJoin refuses with 4003,
      the cap (default 5 MB) closes with 4013, and both read as `denied`.
    - Stores: `memory()`, `file(dir)`, and `postgres(client)` for any `query(text, values)`
      client. No driver is bundled.
    - Saves are batched (50 ms), and `flush()` writes the rest.
    - It never reads content: ops are kept by id and counted in bytes. The inspector
      (`qat-sync-server --room`) prints version, size and clients only.
    - scripts/build.js now leaves a package's `dependencies` external, as it does its peers. Only
      this package has any.
  - **qat dev and qat preview** serve the relay at `/__qat/sync`, with rooms in
    `node_modules/.qat/sync`. qat dev's HMR socket now routes its own upgrade (`noServer`), so
    the two share the server. qat preview wraps a server build that uses qat/sync with `withSync`.
  - **Server rendering:** `withSync(handler, r)` mirrors the relay's rooms into the server's
    `shared()` documents. Documents made before it (the app's modules load first) wait for it.
    A page that read a room gets its log in `<script id="qat-sync">` and
    `Cache-Control: private, no-store`. The HTML is buffered to add them.
  - **QX-SYNC-STATIC:** qat/sync reached by a static route is an error (in `modes.ts`, with the
    route checks).
  - **Devtools:** a Sync tab (rooms, status, version, operations, pending, others) through the
    agent's `sync()`; qat/sync registers its rooms on `__qat_rooms`.
  - **Gates:**
    - 1,000 concurrent operations: merging 500 into 500 takes a median of 11.97 ms (max 12.93,
      20 runs) on this machine, against ≤ 50 ms; the CI test asserts < 50 ms;
    - three replicas, each op delivered alone in a shuffled order: one document;
    - zero bytes in frozen packages.
  - **Tests:**
    - qat/sync with the relay in process: merge, deep reactivity, offline and reconnect,
      presence, deny, versions, server mirror and page seed, persistence;
    - the relay over real sockets: broadcast and confirmation, onJoin, cap, versions, presence,
      file and Postgres persistence, the inspector, withSync;
    - the SSR path: rendered, seeded, private, resumed with no node made again;
    - examples/sync in Chrome, two contexts: add, done and remove; presence; offline merge in one
      order; a concurrent edit, the same on both.
  - **The no-network test** now covers the new code: the relay socket, the configured remotes'
    manifests (@qat/federate/live), and a relay that only listens.
  - **Ledger:** `sync` (addition; the devtools' TABS).
- **D313 (2026-10-31) — Phase 12 B2: live server signals.**
  - **The client, `qat/live` (499 B, limit 500 B):** `load(fn, { live: true, key })` in `.qx`
    compiles to `live(createLoad, fn, options)`. It is built apart; frozen packages unchanged.
    - The page holds one session with its own server, at this origin's `/__qat/live`.
    - The keys go out once per burst (a timer). A push `[[key, value], …]` is each matching load's
      data, written as `mutate` writes it, so only the bound nodes change.
    - With the connection lost, `stale` is true. When a new session starts, every live load fetches
      again ("stale on disconnect → normal refetch").
    - `qat/live/ws` (160 B, limit 200 B) swaps Server-Sent Events for a WebSocket. It sits apart so
      the core stays under 500 B.
    - The key is JSON as the page wrote it, and the server answers with the same text, so no
      canonical form is needed.
    - `QX-LIVE-KEY`: a live load needs a key, unless an api operation keys it.
    - The `live` option is typed in the compiler's `qx-env.d.ts` only. Adding it to @qat/load's
      LoadOptions moved that frozen package by +1 B: esbuild names identifiers by the source's
      character frequency, so the field's name alone shifts them.
  - **The hub, `@qat/server/live` (1.62 kB, server only, reported):**
    - `live({ resolve, cap = 50, every = 50 })` resolves a key `['stock', '5']` by
      `resolve.stock(['5'], request)`, with the session's own request, so the auth is the
      request's.
    - `hub.changed(...parts)` re-resolves the matching keys per session and pushes only those whose
      JSON differs, once per `every` window.
    - A new key is pushed its value at once, so a load that read an older one is corrected.
    - Endpoints: SSE `GET`, `POST ?s=` with the keys, `GET ?k=` for a single read (private).
    - `withLive(handler, hub)` puts the endpoint beside the app, and answers the server render's
      `fetch('/__qat/live?k=…')` in process with the page request's headers.
    - Adapters: `postgres` (LISTEN/NOTIFY, the payload a key's parts), `poll` (poll and diff), and
      `sqlite` (`PRAGMA data_version`, moved by writes from other connections).
  - **Found by the shop's version e2e:** a page that left while a push was pending made the hub
    write to a closed stream. The write threw in a timer and killed `qat preview`. Writes to an
    ended session are now dropped (regression test).
  - **Transports and where they run:**
    - WebSocket: `@qat/sync-server`'s `attach(server, relay | null, { live })` serves
      `/__qat/live` (the relay now 280 LOC).
    - Node: in process.
    - workerd: a request cannot write to a stream another request opened. The hub lives in a
      Durable Object (miniflare test, `examples/workerd/test/live.test.ts`).
    - Vercel Edge: documented, not run. Run the hub on Node or feed it from a shared bus.
  - **The convention:** `server/live.js` (its default export a hub). `qat dev` and `qat preview`
    serve it, SSE and WS, and a server build's handler is wrapped with `withLive`.
  - **Consumers:**
    - the shop's stock count on the product page (SQLite);
    - the admin's order statuses (SQLite), merged into the page's orders by `watch`, so another
      session's write shows in its row.
    In both examples, "another session" is another process writing the database. That is the
    change B3's conflict check will meet.
  - **Tests:**
    - hub: the first push and pushes that differ, coalescing, cap, isolated sessions by cookie, a
      single read, withLive, a disconnect, a page gone mid-push, the three adapters;
    - qat/live: shared keys, stale and refetch, keys that move, dispose;
    - compiler: the output, QX-LIVE-KEY, and a push writing the same text node;
    - WebSocket through attach; workerd;
    - Chrome: shop on preview, dev and QAT_MODE=server (the count streamed in the page's data
      chunk, then live; only that node changes); admin (the row updated in place). The admin suite
      (6/6) and the shop's version scenarios (7/7) pass.
  - **The no-network test** now covers qat/live, qat/live/ws, the hub and the toolchain's
    live-server: requests go only to `/__qat/live` on this origin.
  - **Ledger:** `live` (addition; attach's signature).
- **D314 (2026-10-31) — Phase 12 B3: scenarios, `qat/scenario`.**
  - **The runtime (1.67 kB, limit 2 kB):** built apart; frozen packages unchanged.
    - `scenario({ name })` → `s`. `s.of(x, name)` is a copy-on-write view of deep state: an object
      by key, an array copied whole on its first structural write. Reads fall through to the real
      value until the branch writes one. A per-target version signal reruns whatever read the target
      when the branch first writes to it.
    - `s.mutate(target, apply, commit)` applies `apply` to the branch at once and queues the step.
      `s.run(fn)` makes the scenario current for `scoped(x)`.
    - `s.diff()` names each field `root[id].key`: the root's name, an element by its `id`, else its
      index.
    - `s.discard()` drops the branch.
    - `commit({ transaction })` throws: reserved.
  - **The commit, ordered and not atomic:**
    - First the conflicts: every field the branch wrote whose real value is no longer the value it
      had at the branch's first write. That is `{ ok: false, code: 'QX-SCENARIO-CONFLICT', fields }`,
      and nothing is committed. A qat/sync document's views are marked (`__qat_shared`) and merge
      instead; that cost qat/sync a few bytes, now 2.17 kB of 3.
    - Then each step in order. A write is made to the real state. A mutate is applied and then its
      request awaited; if the request is refused, the mutate's top-level fields are put back.
    - The first failure stops the commit with `{ done, failed: { step, error }, left }`. The branch
      stays open with the steps left.
  - **Scopes:**
    - `within(s, render, cache?)` renders under the scenario. It runs as a component of its own: on
      the caller's owner, the scenario was seen by the caller's other children. The admin e2e
      found this, since `<Compare>`'s main side began reading the branch after a live push, and a
      unit test now holds it.
    - In a file that imports qat/scenario, `<App scope={s} />` compiles to
      `within(s, () => component(App, …), LoadCache)`. The cache token is passed when the file uses
      @qat/load, so the scenario's loads have their own cache. Components of qat/scenario keep their
      `scope` prop (`<Compare scope={s}>`).
    - `<Compare scope={s}>` renders its render prop twice (`data-side` main and scenario).
  - **Diagnostics:**
    - `QX-SCENARIO-UNTRACKED` (warning): calls that act on the world (fetch, sendBeacon, storage
      writes, indexedDB.open, XMLHttpRequest, WebSocket, EventSource, `document.cookie`) inside
      `s.run(fn)` or a mutate's `apply`. The check follows the file's own functions that these
      call; a mutate's `commit` is where such calls belong. `qat check --strict` makes it an error
      (lint level `scenario-untracked`).
    - `QX-SCENARIO-STATIC`: qat/scenario reached by a static route.
  - **The admin demo, "Try: move to courier":**
    - the picked open orders go into a scenario of `setStatus` mutates;
    - the table, the side sheet and the page's derived values read `seen`, the branch's view;
    - `<Compare>` shows the count on the way now and with the change; the diff is listed;
    - Commit and Discard work. With a second, live session (B2's hub: another process writes the
      status), Commit stops with the conflict naming `orders[10479].status`.
    - Chrome: 3 scenario tests; the admin suite passes 9/9.
  - **Not done in v1, carried to Phase 13 and listed in the report:**
    - SSR with a scenario id: a scenario lives in the page; a server render shows the page's state;
    - router `keep` per scope, and a test that navigation keeps the scope. `within` wraps whatever
      it renders, the router too, but this is untested;
    - warming cold fields before branching: a cold field released to IndexedDB is read through as
      the store restores it, but the branch does not wait for the restore;
    - names from graph ids in the diff: the diff uses the names the app gives;
    - "a customer page in the scenario": the admin has no customer page;
    - `secret()`/vault stores cannot be branched: Qat has no such store yet, so the rule waits for
      it.
  - **Found by the full suite (B2's live loads in older suites):**
    - The full run hung. The live hub's timers (the SQLite poll, the SSE pings) kept processes
      alive, and a server with an open SSE stream never finished `close()`. The timers are now
      unref'd, and `qat dev` and `qat preview` drop open connections when they close.
    - devtools' restore promises no API call (D211). The product page's live stock load was not
      in the recorded bug. The stock load is added to `bugs/cart-checkout.json`; a fresh recording
      changed unrelated step selectors, so only that entry was taken from it. The recorder now
      waits for the count. The in-test recording answers the hub's read, as the server would.
- **D315 (2026-10-31) — Phase 12 B4: the owner's two traces.**
  - **`scripts/test/docs.test.ts` connecting to :3000:** the qat/version example calls `check()`,
    which reads `/versions.json`. Under happy-dom the page is `http://localhost:3000`, so a real
    connection was tried and its refusal logged; the example swallowed the error and passed. The
    docs examples now run with a `fetch` that refuses at once, so they never reach a network. No
    library change.
  - **`dist-pwa/` in `qat check`:** the stylesheet scan left out `dist/` only, so the `--pwa`
    build's CSS was read as source (QX-UI-FOCUS-REMOVED on built qat/ui). It now leaves out
    `dist-*/` too, and the focus test holds it. The shop checks with 0 errors.
- **D316 (2026-10-31) — Phase 12 B4: the Yjs adapter, `@qat/sync-yjs` (the owner's note on B1).**
  - qat/sync's own CRDT covers lists and maps. For rich text, the docs point to this optional
    package: 88 lines (cap 150), 1.01 kB gzip without qat and yjs. Its limit is 1.1 kB, mine; the
    prompt set only the line cap.
  - It carries a Yjs document through the same relay, in a room of its own. Each Yjs update is an
    op `[id, base64]`, which the relay keeps by id and never reads. Updates merge in any order, so
    a reconnect sends what is pending and takes what it missed. `text(name)` and `map(name)` give
    the Yjs type and its value as a signal.
  - yjs 13.6.33 (37 days old) and lib0 0.2.119 (32 days) are a peer dependency, pinned as dev
    dependencies, installed with `--ignore-scripts`.
  - Tests: two editors through the relay in process. Concurrent inserts make one text, and offline
    edits merge on reconnect.
- **D317 (2026-10-31) — Phase 12 closed: collaboration.**
  - **Built:**
    - Part A (D307–D311): store fields `name` and `length` (store 590 B, lowered); a store field in
      an object literal; `{if}` in `<Head>`; the surface by signature; the live switch on
      server-rendered routes, with the markup check; each federation remote switched alone, `pin`,
      a contract change keeping only that remote.
    - B1 (D312): qat/sync with its own CRDT; @qat/sync-server; qat dev and qat preview as the
      relay; QX-SYNC-STATIC; the devtools Sync tab; examples/sync.
    - B2 (D313): live loads; qat/live and qat/live/ws; @qat/server/live and its adapters;
      `server/live.js`; the shop's stock and the admin's statuses.
    - B3 (D314): qat/scenario; `<App scope>`; `<Compare>`; the ordered commit with conflicts;
      QX-SCENARIO-UNTRACKED (`--strict`) and QX-SCENARIO-STATIC; the admin's "Try: move to
      courier".
    - B4: docs/collaboration.md, tested against the code and the examples; the owner's two traces
      (D315); @qat/sync-yjs (D316).
  - **Sizes (gzip; frozen packages: none grew):**
    - qat/sync 2.17 kB of 3 kB (the CRDT 665 B), qat/live 499 B of 500, qat/live/ws 160 B,
      qat/scenario 1.67 kB of 2 kB;
    - qat/version/live 2.39 kB (limit raised from 2.2 to 2.4 kB as measured, D310),
      @qat/federate/live 800 B, @qat/sync-yjs 1.01 kB (limit 1.1, mine);
    - @qat/server/live 1.62 kB (server only), @qat/sync-server 280 LOC.
  - **Gates:**
    - merge: 500 ops into 500 concurrent ones, median 11.97 ms (≤ 50 ms), this machine;
    - unit: 250 files, 5,351 tests;
    - e2e:
      - shop: build 29, preview 37 + the reruns, dev 34 + the reruns, server mode 26 + the reruns;
      - admin 9, sync 4, docs 130, ssr 13, workerd 10, vercel-edge 9;
      - federation 22 (1 skipped) and dev 7.
    - lint, typecheck and size: green.
  - **Found by the final gates:**
    - the stock count's green failed axe's contrast check;
    - the CSP spec's document route waited on the live stream.
    Both fixed (d01a1ca); the specs pass in preview, dev and server mode.
  - **Carry-overs:**
    - **13** (B3's v1 limits, D314):
      - SSR with a scenario id;
      - `keep` per scope, and a navigation test;
      - warming cold fields before branching;
      - diff names from graph ids;
      - a customer page in the admin scenario;
      - the branch rule for `secret()`/vault once such stores exist.
      Also:
      - the live switch for framework (React/Vue/Angular) remotes;
      - the markup check per component instead of per module;
      - two clients migrating a shared room at once.
    - **14:**
      - the CRDT fuzz gate (N clients, random op sequences, ≥ 10k iterations, convergence: the
        owner's);
      - Vercel Edge SSE as a CI job (the owner's);
      - the merge gate on CI's machine;
      - the idle-machine measurements carried from 10–11b.
    - **Owner, any time:** GitHub Discussions and private vulnerability reporting.
