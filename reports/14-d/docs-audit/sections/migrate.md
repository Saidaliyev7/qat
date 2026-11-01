## docs/migrate.md

Non-OK: 3

Runs on a copy of `examples/migrate/react-checkout` under `scratch-B/mig/` (the example itself was not touched).

| claim | where in code | verdict | note |
|---|---|---|---|
| L3-13 `--audit`, `--dry`, `--to qx`, `--json`, default target `.tsx` | `cli.js:207`; `migrate.js:44` `convert(…, { to = 'tsx' })` | OK | |
| L200-220 audit table for react-checkout | `qat migrate <copy> --audit` prints all 17 rows exactly as documented | OK | |
| L237-251 migration report "118 of 122 … (97%), target tsx" and the per-file lines | `qat migrate <copy> --dry` prints the 12 lines and the total exactly | OK | |
| L253 `--to qx`: 118 of 122, 97%; "every converted file compiles with no diagnostics" | `--dry --to qx` → 118 of 122 (97%); after a real `--to qx` run, `qat check --no-types` → `8 files, 0 errors, 0 warnings` | OK | |
| L273-276 left by hand: NavLink ×2, forwardRef, styled interpolation | `--dry` "left by hand, by kind": `2 NavLink, 1 forwardRef, 1 styled interpolation` | OK | |
| L129-130 `--map --json` → `{ schema: 1, components, contexts, slices, proposals }` | `qat migrate examples/migrate/react-checkout --map --json` keys = `schema, components, contexts, slices, proposals`, `schema: 1` | OK | |
| L154-158 map table (42/0/8 25 ms; 99/4/6 104 ms; 187/2/0 120 ms) | `benchmarks/migrate/map-{conduit,hospitalrun,taskcafe}.json` | OK | |
| L193-196 webpack-dashboard: 26 of 29 mapped, SVG rule / SentryWebpackPlugin / `performance` manual, file kept | `qat migrate examples/migrate/webpack-dashboard --config webpack.config.js --dry` → `26 of 29 sections mapped (90%), 3 manual … webpack.config.js kept` | OK | |
| L179 devServer https → `--https` in the dev script | `cli.js:196` `dev` accepts `--https` | OK | `--https` is missing from `qat --help` |
| L230-233 `auditImports([...])` from `@qat/toolchain/src/migrate.js`, pure; browser build `dist/browser/qat-migrate.js` | `migrate.js:1648`; `scratch-B/audit-imports.mjs` returns `react-dom → replaced by qat (render)`, `@mui/material → keep via bridge-react`; `packages/toolchain/dist/browser/qat-migrate.js` exists; `src` is in `files` and the package has no `exports`, so the deep import resolves | OK | |
| L100-111 `--keep-unconverted` islands via `@qat/bridge-react/island`, React 18 `createRoot` / 17 `render` | `packages/bridge-react/src/island.ts:19-29` | OK | |
| L112-119 `--ai` through MCP sampling, with the dictionary + AGENTS.md; `--yes` | `toolchain/src/migrate-ai.js:2-4,57-62,87-91` | OK | |
| L288-303 Angular detected by `@angular/core` or `angular.json`; helpers http/pipes/router/forms/lifecycle/outlet.qx/snack-bar.js | `migrate-angular/cli.js:9-15`; `migrate-angular/index.js:171-172`, helper names grep | OK | |
| L358-367 Angular coverage (620/634 97.8%, 2,740/3,061 89.5%, 2,480/2,581 96.1%; keep-unconverted 98.6/95.6/96.4%, 339/2,419/1,977 bridged) | `benchmarks/migrate/angular-{realworld,ng-matero,jhipster}.json` `constructs/auto/coverage/keepUnconverted` | OK | |
| L393 Angular `--map` "took 20–54 ms on the apps above" | `benchmarks/migrate/angular-*.json` `ms.map`: 20, 43, 41 | STALE | the recorded range is 20–43 ms |
| L27-31, L77-79 RealWorld React numbers (245/281, 291/303, 293/299; 296/302 with keep-unconverted) | `benchmarks/migrate/realworld-after-tsx.json`: 291/303, 12 left (matches row 2); the other rows aren't recorded in the repo | UNVERIFIABLE | rows 1 and 3 have no artifact to check against |
| L31, L44, L56, L61, L73 internal process language: "(Phase 6)", "(the compiler, D100)", "The owner's three required gaps" | — | STALE | builder-log wording in user docs; D100 points into DECISIONS.md, which isn't user documentation |
