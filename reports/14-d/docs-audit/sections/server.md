## docs/server.md

Non-OK: 1 (MISSING-LIMIT 1; UNVERIFIABLE 2)

Run: `qat compress examples/ssr --out reports/14-d/docs-audit/scratch-C/dist-ssr`, then `scratch-C/ssr-handler.mjs` (imports `dist/server/entry.mjs`, renders `/users/1`, asks a delta for `/users/2` and for an error page).

| claim | where in code | verdict | note |
|---|---|---|---|
| server.md:20-26 modes `client` (default), `server`, `static`, `island`, `auto` | compiler/src/routes.ts:38; router/src/index.ts:51-58 | OK | `PageOptions.mode` and `RENDER_MODES` match. |
| server.md:28-30 `QAT_MODE` default for routes without `mode`, for `compress` and `check` | toolchain/src/cli.js:641; compiler/src/routes.ts:42 | OK | |
| server.md:31 `store.scoped`; `throw redirect()`, `notFound()` | store/src/index.ts:111-113; router/src/index.ts:121-123 | OK | Exported. (Where `redirect`/`notFound` come from — `@qat/router` — is not said; minor.) |
| server.md:53-56 'auto' picks recorded in `dist/report.json` `decisions` | toolchain/src/compress.js:787-790 | OK | |
| server.md:54 island cost 783 B more JS than server on admin's orders page | — | UNVERIFIABLE | A measurement; not re-run. |
| server.md:70-78 `cache: 'static' / '5m' / 'user'`, `then: 'user'`, `stream: 'critical' / 'deferred'`; streamed values as `<script type="qat/data">` | load/src/index.ts:35-39; server/src/render.ts:30; server/src/document.ts:60 | OK | `'user'` is left to the browser only on a `'static'` route (render.ts:30), as written. |
| server.md:89-96 `QX-SEO-CLIENT-ONLY`, `QX-RESUME-STRUCTURE`, `QX-RESUME-LARGE-SEED` over 50 kB | compiler diagnostics.ts:178-180; server/src/seeds.ts:15 | OK | `SEED_MAX = 50_000`. |
| server.md:94-96 "send less, stream it, or leave per-user data to the browser" | server/src/seeds.ts:65; render.ts:30 | MISSING-LIMIT | The warning's remedy text says "leave per-user data to the browser (`cache: 'user'`)", but on a `'server'` route `cache: 'user'` is still rendered and seeded per request (render.ts:30 only skips it on `'static'`). The page does not say how to actually leave it to the browser on a server route. |
| server.md:100-111 delta navigation: `Accept: application/qat-delta`, about 260 bytes `/users/1` → `/users/2`, 204 for an error, `private, no-store` | server/src/delta.ts:42, 148, 164 | OK | Ran: delta 200 `application/qat-delta+json`, `private, no-store`, 272 bytes; `/users/broken` → 204. |
| server.md:117-125 `dist/server/entry.mjs` exports `handler`, `routes.json`, `pages/`, `cache.json` | toolchain/src/server-build.js:7-8, 243, 317 | OK | `entry.mjs` exports `handler` (plus `createHandler, dumpCache, entries, options, routes, shell`); `/users/1` → 200 HTML with `qat/state`. `pages/` and `cache.json` appear only when there are static routes/loads (none in examples/ssr). |
| server.md:134-141 adapters `node`, `edge` (`_worker.js`, `server/fetch.mjs`), `edge-cloudflare` (`nodejs_compat`), `static` | cli.js:108-111; toolchain/src/adapters/ | OK | |
| server.md:146-149 `--static`, `paths: () => [...]`, `qat.site` / `--site` → `sitemap.xml` | router PageOptions.paths (index.ts:72-80); cli.js:197 | OK | |
| server.md:198-200 `ssr: 'fragment'` asks `/__qat/fragment` | server/src/federate.ts:339-350 | OK | |
| server.md:206-212 `qat preview --target edge` notes `QX-EDGE-NO-ALS`, `QX-EDGE-NO-EVAL` | toolchain/src/preview.js:33; cli.js:123-126 | OK | |
| server.md:170-181 each column tested (workerd, vercel-edge, ssr) | examples/workerd, examples/vercel-edge, examples/ssr | UNVERIFIABLE | Examples exist; suites not run here. |
