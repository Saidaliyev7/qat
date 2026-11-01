## docs/compress.md

Non-OK: 8

Checked by building `examples/shop` (`qat compress examples/shop --out scratch-A/shop-dist --analyze`, output in scratch-A/shop-analyze.txt), `examples/bundle-cases` with `--audience officer --audience admin`, and a fresh `qat init` app; dist JSON validated with `@qat/schemas` `validate()`.

| claim | where in code | verdict | note |
|---|---|---|---|
| Every build writes `report.json` (`$schema …/report/v1.json`) and `proof.json` (`…/proof/v1.json`: commit, toolchain + compiler versions, lockfile SHA-256, files) (compress.md:29-30,213-216,238-240) | shop build: report keys `$schema version toolchain totals chunks routes modules decisions`; proof `toolchain: {version, compiler}`, `lockfile: {file, sha256}` | OK | |
| `dist/csp.json`, `audit.json`, `core.json`, `manifest.json`, `env.json`, `versions.json`, `i18n.json` carry `$schema` + version and validate (compress.md:633-657) | `validate()` returned `[]` for all nine files of the shop build | OK | |
| `--analyze` prints chunk sizes, route sets, per-chunk placement rules, core units kept/removed with file:line (compress.md:32-55,396-413) | shop-analyze.txt has each section in that shape | OK | |
| Content addressing via import map, stable names (compress.md:175-191) | shop `index.html` `<script type="importmap">` | OK | |
| `--audience`: absent not hidden; `dist/<name>/` each with `audience.json`, `csp.json`, `audit.json` (compress.md:693-717) | bundle-cases build: `bc-dist/officer/` + `admin/`; `grep -rli admin bc-dist/officer` → nothing; `audience.json` present | OK | |
| `static()` stopped after 5 s (compress.md:121) | `packages/toolchain/src/static-eval.js:60` `STATIC_MS = 5000` | OK | |
| `qat budget` window formats `28d 12h 2w ms`, exit 2 without a build, flags (compress.md:500-537) | `packages/toolchain/src/budget.js:110-117,261`; `cli.js` COMMANDS.budget | OK | |
| `@qat/graph/budget` `budgetTable`, `budgetText` (compress.md:540-545) | `packages/graph/src/budget.js:87,205`; export `./budget` | OK | |
| `--pwa` under `--base`: worker at `<base>sw.js`, manifest `start_url`/`scope` = base (compress.md:300-301) | `packages/toolchain/src/pwa.js:45,85-86` | OK | |
| `readManifest`, `validate` from `@qat/schemas` (compress.md:659-664) | `packages/schemas/src/index.js:217,239` | OK | |
| Shop: "20 chunks, 9 kB gzip of JavaScript in the entry's set, 10.3–14.3 kB per route; a second build … 0.07 s" (compress.md:28-29) | today: "25 chunks, initial JS 11.41 kB gzip"; route sets 13.36–17.89 kB; rebuild 0.15 s | STALE | every number has moved (chunks +5, routes +3.5 kB) |
| "A static landing page ships 1.6 kB of core; the shop 3.6 kB" (compress.md:395) and sample "core 3.65 kB" (399) | shop build: "core 3.75 kB of 4.06 kB"; fresh `qat init` app: 2.29 kB | STALE | minor drift |
| CSS: "the entry route's CSS is inlined into index.html" (compress.md:20-21), and csp.json hashes the inline style "(the entry route's CSS)" (427-429) | `compress.js:336-341`: only CSS of the entry chunk's *static* set is inlined; `page()` targets are split chunks | MISSING-LIMIT | in a routed app nothing is inlined: shop `index.html` has no `<style>`; route `/`'s `home-*.css` and `tabs-*.css` are separate files injected by JS (`manifest.json`), so first paint of `/` waits on JS; `csp.json` has no style hash. The doc should say "CSS imported statically by the entry", not "the entry route" |
| `package.json#qat` table: `adapter` is `"node"`, `"edge"` or `"static"` (compress.md:623) | `cli.js:111,124`, `preview.js:36`: also `"edge-cloudflare"` | STALE | a valid adapter value is missing from the settings table |
| "the few project settings are keys of `package.json#qat`" — table of 7 keys (compress.md:618-629) | `packages/toolchain/src/api.js:601` writes and reads `package.json#qat.api = { source, out }` (`qat --help`: "Recorded in package.json#qat.api") | MISSING-LIMIT | `api` key absent from the table |
| "Phase 9's `@qat/policy` supplies the same mechanism from `can()` instead of route annotations" (compress.md:719) | `compress.js:82-83` uses policy.json only for `QX-POLICY-UNKNOWN` diagnostics; audience builds cut only by `page(…, { audience })` (`qat --help`: "--audience <name> … page(p, { audience })") | WRONG | no build is split by `can()`; @qat/policy is a runtime check (`packages/policy/src/index.ts:36`) plus `qat check --policy` |
| "`qat/i18n` will be the first-party one" helper (compress.md:734) | `qat/i18n` is exported (`packages/qat/package.json` `./i18n`; `src/i18n.ts`: `t`, `locale`, `setLocale`, `ready`), size-gated at 600 B | STALE | written as future; it ships |
| "The first-party packages will declare theirs … when they exist: `qat/i18n`, … `plural(n, 'cart.items')`" (compress.md:791-795) | `qat/i18n` exists and no package has a `qat.shake.json`; there is no `plural()` export (ICU plural compiled from messages, `i18n.ts:17`) | STALE | names an API (`plural`) that does not exist |
| Streaming output deferred, no `--stream` (compress.md:262-267) | not in COMMANDS.compress | OK | correctly marked as not built |
| Second build "0.07 s" / incremental cache in `node_modules/.qat/compress/` (compress.md:29,195) | rebuild printed "in 0.15 s … report: no change from the last build" | OK | machine-dependent; behaviour as documented |
