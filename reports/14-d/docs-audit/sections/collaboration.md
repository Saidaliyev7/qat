## docs/collaboration.md

Non-OK: 2 (STALE 1, MISSING-LIMIT 1; UNVERIFIABLE 1)

Run: `reports/14-d/docs-audit/scratch-C/sync-e2e.mjs` (the page's relay — `relay({ store: file(dir), cap })` + `attach(server, rooms, { onJoin })` — and two `shared()` clients over Node's WebSocket), the `qat-sync-server --room` inspector, `live-hub.mjs` (the page's `server/live.js` on node:sqlite + `withLive`), `scenario-example.mjs` (the Orders scenario page extracted from the doc and mounted).

| claim | where in code | verdict | note |
|---|---|---|---|
| collaboration.md:9-16, 114-122 `shared(initial, { room })`, `room(doc)` with `status()`, `pending()`, `present()`, `others()`, `me` | packages/qat/src/sync.ts:36-63, 164, 355 | OK | Two clients: status `open open`; concurrent pushes merge to the same `[from b, from a]` on both (newest first, as line 68 says); a write on one shows on the other; `pending` 0. |
| collaboration.md:79-85 options `room`, `version` (1), `migrate`, `persist: 'local'`, `url` | sync.ts:36-49 | OK | (Also `persist` takes a Storage-shaped adapter and there is a `socket` option; not documented, minor.) |
| collaboration.md:74-75 "`qat/sync` is 2.2 kB gzip with its CRDT (665 B of that)" | size-limit | STALE | Measured 2631 B and 868 B (limits 3 kB / 1 kB). |
| collaboration.md:118, 150-151 `onJoin` false → `'denied'` | sync-server/src/index.ts:270 | OK | Ran: room refused by `onJoin` → `denied`. |
| collaboration.md:152-153 "`cap` … A write past it is refused" | sync-server/src/index.ts:149; sync.ts:53 | MISSING-LIMIT | Past the cap the relay closes the socket (4013, "the room is full") and the client's status becomes `'denied'` for the whole room; the queued writes stay pending. Ran with `cap: 2000`: status `denied`, `pending 16`. The page says only that the write is refused. |
| collaboration.md:154-155 stores `memory()`, `file(dir)`, `postgres(client)` | sync-server/src/index.ts:64-90 | OK | |
| collaboration.md:157-158 `qat-sync-server --room board --store file:./rooms` prints version, size, clients, never content | packages/sync-server/bin/qat-sync-server.js:4-15 | OK | Ran: `{ room, version: 1, ops: 3, bytes: 147, clients: 0, present: 0 }`. |
| collaboration.md:128-131, 159-160 `Cache-Control: private, no-store`; `withSync(handler, rooms)` | sync-server/src/index.ts:284-303 | OK | |
| collaboration.md:135-136 `qat dev`/`qat preview` relay at `/__qat/sync`, rooms in `node_modules/.qat/sync` | toolchain/src/dev.js:364-367; preview.js:17-20 | OK | |
| collaboration.md:54-60 `yjs('notes-7')`, `.text('body')`, `body.y`, `body.value()` | sync-yjs/src/index.ts:14-30 | OK | |
| collaboration.md:74 "Yjs is 29 kB gzip; Loro and Automerge ship over 1 MB of WASM" | — | UNVERIFIABLE | Third-party sizes. |
| collaboration.md:167-185 `load(fn, { live: true, key })`; `QX-LIVE-KEY` without a key, unless an api operation keys it | compiler macros.ts:554-559; diagnostics.ts:172 | OK | The product.qx example compiles to `live(createLoad, …)` with no diagnostic; without a key → `QX-LIVE-KEY`. |
| collaboration.md:191-201 `live({ resolve })`, `sqlite(hub, db)`, one read `GET /__qat/live?k=` | server/src/live.ts:47, 217, 234 | OK | Ran: `GET /__qat/live?k=["stock","5"]` → `200 3`; unknown id → `0`. |
| collaboration.md:206-222 defaults: coalescing 50 ms, cap 50 keys, poll 1000 ms, sqlite 200 ms, Postgres channel `qat_live` | live.ts:48-49, 178, 193, 217 | OK | |
| collaboration.md:212-214 `import 'qat/live/ws'`; `attach(server, relay, { live: hub })` | qat package.json `./live/ws`; sync-server/src/index.ts:250-256 | OK | |
| collaboration.md:242-274 the scenario Orders page (`scenario`, `s.mutate`, `trial.of`, `<Compare scope>`, `scoped`, `commit()`) | packages/qat/src/scenario.ts:42-68, 202, 227 | OK | Ran: Try → `main: 0 on the way` / `scenario: 1 on the way`, no request; Commit → one `setStatus('10479','On the way')`, main shows 1. |
| collaboration.md:281 `<App scope={s} />` renders any component under a scenario | compiler/src/jsx.ts:1341, 1384 | OK | Compiled to `within(scope, …)`. |
| collaboration.md:297-301 `QX-SCENARIO-UNTRACKED` (warning; error with `--strict`), `QX-SCENARIO-STATIC`, `QX-SYNC-STATIC` | diagnostics.ts:170-175; cli.js `--strict` help | OK | |
| collaboration.md:229, 234-235, 303, 309 `examples/workerd/test/live.test.ts`, shop's live stock, admin's live status and "Try: move to courier", `examples/sync` two-context tests | examples/* | OK | All exist (shop detail.qx:20, admin orders.qx:39, sync/e2e/sync.spec.js). |
| collaboration.md:19-45 `src/app.qx` todo example | — | OK | Compiles; one `QX-A11Y-LABEL` warning on the checkbox (unlabelled). |
