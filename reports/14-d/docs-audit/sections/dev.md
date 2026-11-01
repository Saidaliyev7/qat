## docs/dev.md

Non-OK: 2

`qat init` was run into `scratch-B/init-app` and used for `qat env`, `qat check --json`, `qat upgrade --dry`. Cold start measured in `scratch-B/devstart.mjs`. Prettier output checked in `scratch-B/prettier.mjs`.

| claim | where in code | verdict | note |
|---|---|---|---|
| L13-16 `npm create qat` runs `qat init` from its own toolchain, prints `cd my-app`, `npm install`, `npm run dev`; `-- --shell`, `-- --remote payments` | `packages/create-qat/src/index.js:4,30-52` | OK | `create-qat` rejects any other flag (`--template`, `--agents`: "unknown option"); the page doesn't say so |
| L26-27 `qat init` writes package.json, index.html, src/main.js, src/routes.js, two pages, a stylesheet, AGENTS.md + CLAUDE.md | init-app: those files plus `.gitignore` and `public/favicon.svg`; pages `home.qx`, `404.qx`; `src/global.css` | OK | |
| L41-57 `qat upgrade` with the ledger, `--dry`, `--json` (upgrade v1), `--from` | `qat upgrade init-app --dry --from 0.8.0` lists 3 codemods; `--json` `$schema …/upgrade/v1.json`; `packages/toolchain/upgrade-ledger.json` | OK | |
| L59-63 `surface.json`, `surface-types.json` | `packages/toolchain/surface.json`, `surface-types.json` | OK | |
| L86-87, L93-98 caches `node_modules/.qat/deps` (per lockfile), `.qat/transform`, `--force`, `.qat/dev-cert` (openssl), worker threads | `modules.js:3,144`; `transform.js:140-146`; `dev.js:421-436`; `compile-pool.js:29` | OK | `--https` and `--force` are accepted (`cli.js:196`) but not in `qat --help` |
| L106 "Cold start on examples/shop: about 15 ms (the target is under 100 ms)" | `scratch-B/devstart.mjs`: first `dev()` in a process `ready` 43.7 ms (later in-process starts 4-6 ms); `ci.budgets.json` `dev.cold-start.shop-ms` calibrated medians linux 46-61 ms, win32 59-116 ms | STALE | 15 ms is a best-machine number; CI's own medians are 3-4× that, and the Windows median max (116 ms) is over the "< 100 ms" target the line cites |
| L110 HMR "4–18 ms from the file write to the DOM" | `ci.budgets.json` `dev.hmr-component.server-ms` measures only the server side (2.1 / 2.6 ms) | UNVERIFIABLE | no gate covers write→DOM |
| L113-123 HMR table: reload for `index.html`, `.env*`, `package.json`, `qat.federate.js`, with the reason in the overlay | `toolchain/src/hmr.js:10,21-25` | OK | |
| L165-170 `QX-RESOURCE-GROWTH` console line format | `devtools-panel/src/agent.js:264-293` (`${code} ${file}:${line} ${message}`, 3 rises) | OK | only active with the devtools agent (`if (!K) return`), which fits the "Devtools" section it sits in |
| L174-183 Clock example | compiles, 0 diagnostics | OK | |
| L195-203 `lastWriter, patch, report, restore, snapshot` from `@qat/devtools` | `packages/devtools/src/index.ts:675,982,1064,927,791` | OK | |
| L203, L206-211 report = last 50 errors; action log 200 entries / 64 kB; async window 30 s; `configure({ async })`; route loads newest 20 | `devtools/src/index.ts:385-386,428,436,720,1066,592` | OK | |
| L243 env precedence; L349-357 `qat env --mode production --build` output | `qat env init-app --mode production --build` prints the precedence line and the 7 rows exactly as documented (column widths differ) | OK | |
| L264-267 `QX-ENV-PRIVATE`, `QX-ENV-UNKNOWN` | `qat check init-app --json`: both reported as errors on `envtest.qx` | OK | |
| L289 `QatEnvError`; L334 bootstrap only for apps with runtime variables | `toolchain/src/env.js:93-98` | OK | |
| L367-368 `--json` shape `{ $schema, version, diagnostics: [{ file, line, col, code, severity, message, fix? }] }` | actual output `$schema: …/check/v1.json`, `version: 1`; entries also carry `action` (a hint string) | OK | `action` isn't in the documented shape |
| L370-371 `--json=0` until 0.10.0 with a stderr notice; `readManifest(json, 'check')` | stderr: `qat check --json=0: the v0 array is deprecated and removed in 0.10.0 …`; `packages/schemas/src/index.d.ts:45` | OK | |
| L388 `QX-TS7-NO-PLUGIN` info | present in 3 source files (`grep`) | OK | |
| L428-436 render-mode codes `QX-SERVER-DOM`, `-INTERACTIVE`, `-GLOBAL`, `QX-SYNC-STATIC`, `QX-SCENARIO-STATIC`, `QX-CACHE-LEAK`, `QX-ROUTE-MODE` | all present in `packages/*/src` | OK | |
| L443-444 `// qat-ignore CODE`, `package.json#qat.lint` `"server-dom": "off"` | `compiler/src/diagnostics.ts:186`; `check.ts:18`; `a11y.ts:16-17` | OK | |
| L449 setting `qat.inlayHints.tsx` | `packages/vscode/package.json:111`; `language/src/service.ts:108` | OK | |
| L457-460 `qat explain <file> [component]` | `qat explain scratch-B/opt.qx` prints state/derived/prop readers and handlers apart | OK | |
| L467-468 dev keeps `.qat/graph.json` | `dev.js:150,413`; `program-graph.js:5-6` | OK | |
| L471-473 `qat mcp` tools `check`, `compile`, `explain`, `migrate_audit`, `docs_search` | `toolchain/src/mcp.js:73-77` | OK | |
| L494-497 plugin hooks `apply, enforce, config, configResolved, configureServer, resolveId, load, transform` (filters), `transformIndexHtml`, `this.addWatchFile` | all appear in `toolchain/src/plugins.js` | OK | |
| L522-552 Prettier example is the plugin's output; a short block stays inline | `scratch-B/prettier.mjs`: the docs example is a fixed point of `@qat/prettier-plugin`; `item{if (n !== 1)}s{/if}` stays on one line (the `<p>` around it is broken out as Prettier does for any JSX) | OK | |
| L561-566 `qat.configs.recommended` | `packages/eslint-plugin/src/index.ts:161-171` | OK | |
| L569 "the plugin's README explains why" | `packages/eslint-plugin/README.md` exists | OK | |
