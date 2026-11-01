## docs/load.md

Non-OK: 7 (WRONG 1, BROKEN-EXAMPLE 1, MISSING-LIMIT 3, STALE 2; UNVERIFIABLE 1)

Run: `reports/14-d/docs-audit/scratch-C/load-examples.mjs` (user.qx, orders.qx, dashboard.qx, reviews.qx compiled and mounted in happy-dom), `retry.mjs`, `pages-race.mjs`; sizes from `size-limit --json` (`scratch-C/size.txt`).

| claim | where in code | verdict | note |
|---|---|---|---|
| load.md:5-26 user.qx: refetch when the `id` prop changes, superseded request aborted via `signal`, error is a value | packages/load/src/index.ts:107-136, 166-192 | OK | Ran: id 1→2→3 gives requests `/users/1, /users/2 (aborted), /users/3`, text `Loading…` → `U1` → `U3`. |
| load.md:45-48 `loading` true for the whole of `reload()`; `reload({ clear: true })` clears data; dep refetch sets `loading` only without data | index.ts:114, 208-213 | OK | Ran orders.qx: button `disabled=true` during reload, `2 orders` kept; clear → `0 orders` + `Refreshing…`. |
| load.md:68-78 option table (`key`, `stale` 0, `dedupe` true, `retry` 0 / 300 ms × 2ⁿ, `refetch`, `refetchOnFocus`, `cache`, `then`, `stream`) | index.ts:14-40, 132, 140 | OK | Names and defaults match `LoadOptions`. |
| load.md:68-78 option table is complete | packages/compiler/src/macros.ts:554-559 | MISSING-LIMIT | `live: true` (a server-pushed load, compiled to `qat/live`, needs a key: `QX-LIVE-KEY`) is a load option the table omits; it is only in collaboration.md:167. |
| load.md:98-100 `mutate(fn, commit)`: rejection rolls back and sets `error` | index.ts:214-226 | MISSING-LIMIT | Rollback works (ran reviews.qx: `(1)` → `(2)` → `(1)`), but `mutate` also re-throws the rejection (index.ts:223). The doc's example `post` (load.md:93) does not catch it, so as written it is an unhandled promise rejection on every refused review. |
| load.md:105-117 `pending()` true while any load in the subtree loads | index.ts:236-244 | OK | Ran dashboard.qx: spinner true at 0 ms and 8 ms (feed still loading), false at 23 ms. |
| load.md:121-126 `prefetch(key, fn)` / `invalidate(key)` | index.ts:247-265 | OK | Ran: prefetch resolves with the data. Note: both use the global cache unless a cache is passed (`invalidate(key, cache)`), so on the server / under `provide(LoadCache, …)` they do not reach the per-root cache; the page does not say so (minor). |
| load.md:130-132 `provide(LoadCache, createCache())` | index.ts:89-93, 139 | OK | Exported as documented. |
| load.md:142, 159 `pages(key, (cursor, { signal }) => …)` | packages/load/src/pages.ts:22, 41 | MISSING-LIMIT | Only the first page gets the load's `signal`; every later page is fetched with `{}` (pages.ts:41), so the doc example's `signal` is `undefined` for `next()`/`prev()` and those requests are never aborted (unmount, new key). |
| load.md:162 "A new key (or `reload()`) starts the list again" | pages.ts:29-32, 34-49 | WRONG | A `next()` in flight when the key changes lands in the new key's list. Repro `scratch-C/pages-race.mjs`: key `a` → `next()` → key `b` → output `[ 'b-0', 'a-1' ]` (page 2 of the old key appended after page 1 of the new one). |
| load.md:165, 187, 204 sizes: pages 400 B, optimistic 398 B, retry 389 B | size-limit (package.json `size-limit`) | STALE | Measured: pages 400 B, retry 389 B (both OK), optimistic **380 B** (doc 398 B). |
| load.md:181-187 `optimistic(target, draft, commit)`: exact undo in reverse, conflict → server wins | packages/load/src/optimistic.ts:15-42 | OK | Matches. Conflict check is top-level fields only (`o === target`, optimistic.ts:38); a nested field the draft wrote is merged, not treated as a conflict (not stated; minor). |
| load.md:195 `await retry(() => api.orders.replace({ id, body }), { write: true })() // PUT: retried` | packages/load/src/retry.ts:29 | BROKEN-EXAMPLE | The arrow wrapper has no `.idempotent`, so `may` is false and the PUT is tried once. Repro `scratch-C/retry.mjs`: arrow as documented → `calls = 1`; the operation passed directly (`retry(api.orders.replace, { write: true })`) → `calls = 4`. The comment on line 196 ("POST: tried once") is true for the same wrong reason. |
| load.md:199-204 retry defaults: count 3, delay 300, exponential, jitter half-to-all, `when(err, attempt)` | retry.ts:11-44 | OK | Matches. |
| load.md:226-231 `query()` has load's shape; in `.qx` fields read like a load's | packages/tanstack-query/src/index.ts:51; compiler macros.ts:255-256 | OK | The compiler treats `query` from `@qat/tanstack-query` as load-like. |
| load.md:237 "plus 1.1 kB" (`@qat/tanstack-query`) | size-limit | OK | 1045 B. The "8.8 kB gzip" for query-core is UNVERIFIABLE here (not counted by size-limit). |
| load.md:233 "`load` … it is in the 11 kB" | package.json size-limit "all first-party runtime packages (D3)": limit 15 kB, measured 14 900 B | STALE | The first-party budget the repo enforces is 15 kB, not 11 kB. |
