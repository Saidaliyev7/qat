## docs/vitals.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| Keyed by the router's pattern; without a router, `location.pathname` with numeric/UUID segments as `:id` (:16-19) | vitals/src/index.ts:42, :59 | OK | `'*'` for not-found: router/src/index.ts:230 gives `path: '*'` (the star route's `_path`). |
| One beacon per visit via `sendBeacon`; nothing sent when nothing was measured; a new entry after the page is hidden (:20-23) | index.ts:38-41, :57 | OK | |
| A non-same-origin endpoint throws with that exact message (:24-26) | index.ts:36 | OK | |
| Payload `{ $schema, version: 1, route, TTFB?, LCP?, CLS?, INP? }`; `VitalsPayload` exported (:66-77) | index.ts:18, :40 | OK | `readManifest` is exported by @qat/schemas (src/index.d.ts:45). |
| Metric definitions: CLS sums non-input shifts; INP is the max `event`/`first-input` duration with a 16 ms threshold (:41-46) | index.ts:46-56 | OK | |
| `package.json#qat.vitals` `{ endpoint, window }`; window `28d`/`12h`/`2w`/ms; flags win (:87-107) | toolchain/src/budget.js:27-56, :110-119, :188 | OK | |
| "0.6 kB gzip (CI-enforced)"; depends only on `watch` (:157-158) | size-limit: 635 B (limit 650 B); index.ts:14 | OK | |
| The browser behaviour of the metrics (LCP stops after input, INP reported after paint) (:44, :54-56) | — | UNVERIFIABLE | Needs a real browser; happy-dom has no PerformanceObserver entries. |
