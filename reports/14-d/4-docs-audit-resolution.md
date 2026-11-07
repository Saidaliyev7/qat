# 14-D.4: docs audit, resolved (113 of 113)

Written for: the owner and anyone reviewing Phase 14 D.

Each of the 113 rows of [4-docs-audit.md](4-docs-audit.md) was resolved against the code, from
2026-11-07, in one of five ways:

| resolution | what it means |
|---|---|
| **text** | the page now says what the code does (a number re-measured, a claim narrowed, a limit stated) |
| **code** | the code was wrong and was fixed, with a test that fails without the fix; the page says what it does now |
| **verified** | the claim was run and holds; the page names what checks it |
| **stated** | not re-run here (a timed benchmark for Part A's measurement day, a 1,000-route app): the page says when it was measured and by which file, and that it was not repeated |
| **kept** | a third party's numbers or features (TanStack Table): not checkable in this repository |

Every number the pages now give names the command or file that produced it (the owner's rule).
`node reports/14-d/docs-audit/check-docs.mjs` and an anchor check of every `page.md#anchor` link
were run again at the end: 0 broken links, 0 broken anchors. The anchor check found 9 links the
`@qatjs` rename had broken (headings that now say `qatjs`, `@qatjs/core`); they are fixed too.

## Code fixed because of the audit

| commit | what was wrong |
|---|---|
| 88180b0 | `@qatjs/load/pages`: a page in flight when the key changed landed in the new list (400 B, unchanged) |
| f2e0463 | `QX-BRIDGE-ISLAND` said Vue costs ≈ 20 kB; the build measures ≈ 32 kB |
| 1ac0229, bf9bae3 | `@qatjs/server` forms: `Origin: null` or none from another site was accepted (CSRF). `Sec-Fetch-Site` decides when sent; else Origin, else Referer, must be the app's; 13 cases; 7,966 B, 0 B added |
| a2b1815 | `--count`, `--profile`, `--suggest` missing from `qatjs --help`; `qat.profile.json` not git-ignored by a new app |
| 41caf77 | `qatjs check --no-types` skipped the class and token checks |
| 128658e | `qatjs test` took Playwright's `e2e/` specs as Vitest tests |
| 5a28a49 | DataGrid's CSV wrote negative numbers as text |
| bd8cbe3 | `<iframe srcdoc>` from data had no `QX-HTML`; `<object data>` took `javascript:` URLs |
| 4b3f05e | `QX-RESUME-LARGE-SEED` named `cache: 'user'` as the remedy; it is `then: 'user'` (same length) |
| 03c7470 | an array secret's `map`/`filter`/`forEach` saw no elements (owner's security exception: +13 B, 211 B, D324) |
| de2bcb8 | an empty `aria-label` silenced `QX-A11Y-NAME`/`LABEL`, and `eslint --fix` inserted one |

## Left for Part A or after 1.0

- `virtual.md`'s benchmark table and `scale.md`'s timings: re-measured on Part A's measurement day.
- `reactivity.md`'s 10k-row number: its full timed run (`scripts/10b/collections.mjs`) is a Part A gate.
- `head.md`: two canonical links with different `href`s are both kept: a limitation, carried
  over after 1.0 (owner).

## Row by row

### docs/why.md (9)
- STALE sizes (why.md:11-15): re-measured by `pnpm size` (2026-11-07), the page names it; the total's 110 B margin said.
- STALE bridge shell sides 732 B: 777 B, `pnpm size`.
- STALE new app 4.99 kB: 5.25 kB, by `qatjs init` + `qatjs compress`.
- STALE shop first route 10.42 kB: 11.41 kB initial JS (15.26 kB with lazy chunks), `qatjs compress examples/shop`.
- STALE "every row within budget": the page says phase-8.txt's rows 07/08 are over 1.05, and that Phase 14 re-measures.
- WRONG `bash benchmarks/official/run.sh`: `node benchmarks/official/run.mjs`; smoke runs named as runner checks.
- MISSING-LIMIT compress 10k: CI medians (ci.budgets.json gates.compress.10k-loc.ms) beside the laptop number, over the target.
- MISSING-LIMIT dev cold start: CI medians (gates.dev.cold-start.shop-ms) beside the laptop number.
- UNVERIFIABLE internal citations (D135, D254, D156, D86, D121, D5, qat-main-prompt.md): each replaced by a command or a file in the repository (the federation HMR number by the spec that asserts it; the TS 7 number by its script, said not re-run).

### docs/compress.md (8)
- STALE shop numbers (20 chunks, 9 kB, 10.3–14.3, 0.07 s): 25 chunks, 11.41 kB, 13.4–17.9 kB per route, 0.15 s rebuild — `qatjs compress examples/shop` and its report.json, named on the page.
- STALE core shipped (landing 1.6 kB, shop 3.6, sample 3.65): new app 2.29 kB (`qatjs init` + `qatjs compress`), shop 3.75 kB, full 4.06 kB; the `--analyze` sample is today's shop output, its command named.
- MISSING-LIMIT CSS inlining (two places): only the CSS the entry imports statically is inlined; in a routed app every page() is lazy, so index.html has no <style> and csp.json no style hash.
- STALE adapter list: `edge-cloudflare` added.
- MISSING-LIMIT package.json#qat table: `api` row (`{ source, out }`, written by `qatjs api`; read by api, dev, compress, check).
- WRONG "@qatjs/policy supplies the same mechanism from can()": only page(…, { audience }) removes code; can() decides in the browser and removes nothing.
- STALE "@qatjs/core/i18n will be the first-party one": it ships; linked, with bundle-cases' own helper as the other way.
- STALE "when they exist: @qatjs/core/i18n … plural()": no first-party package ships qat.shake.json; plural rules are Intl's; @qatjs/ui is copied app code.

### docs/load.md (7)
- MISSING-LIMIT option table: `live` row added (needs a key, QX-LIVE-KEY; linked to collaboration.md).
- MISSING-LIMIT mutate rethrows: said, and the example catches.
- MISSING-LIMIT pages signal: said — only the first page's fetch gets the load's signal; later pages get {}.
- WRONG pages key race: FIXED IN CODE (packages/load/src/pages.ts): a page in flight when the list starts again is dropped; test in entries.test.ts fails without the fix; pages stays 400 B (`pnpm size`).
- STALE optimistic 398 B: 380 B (`pnpm size`); pages 400 B, retry 389 B confirmed.
- BROKEN-EXAMPLE retry PUT: the operation passed itself (`retry(api.orders.replace, { write: true })({ id, body })`); an arrow needs `idempotent: true`, said.
- STALE "in the 11 kB": the first-party 15 kB (14.89 kB by `pnpm size`).

### docs/dev.md (2)
- STALE cold start 15 ms: 20 ms laptop median of five new processes; CI medians 46–61 (Linux), 59–116 (Windows) from ci.budgets.json; Windows' slowest over the 100 ms target, said. why.md's row aligned.
- UNVERIFIABLE HMR 4–18 ms write→DOM: replaced by the gated server part (1.4–2.6 ms CI medians) and the statement that no committed script measures write→DOM. why.md's row aligned.

### docs/debug.md (7)
- STALE start state: two route loads and two keyed loads (reviews, live stock), from cart-checkout.json.
- UNVERIFIABLE generated toHaveText("Cart (0)"): run (qatjs replay --to-test): 8 steps, 2 assertions — that one and toHaveAttribute("href", "/cart"); both said.
- STALE cost table: re-measured, node benchmarks/devtools/run.mjs --runs 7 --label phase-14 (results committed; the generated heavy app, pre-rename, had to be regenerated).
- STALE selector hot spot "not changed": said fixed; per-event cost now ~0.035 ms on both pages (was 0.18 ms heavy).
- STALE registration-queue leak: said fixed — capped at 10,000, dropped after load; 0 queued after 200 rounds in the run.
- UNVERIFIABLE Windows: said what CI's last full run (41326219255, 2026-11-01) shows: tests failed on Linux and Windows, Windows smoke failed at the LSP suite; vsix and deterministic passed.
- WRONG "every JSON output … no separate schema field": names the stamped outputs and the two older `{ schema: 1 }` ones (--explore, --impact).

### docs/router.md (7)
- WRONG no live region: the router's polite live region announcing the title, said.
- STALE 2.7 kB budget: the sentence went with the live-region fix.
- MISSING-LIMIT onNavigate: not run for back/forward or the first render; Back is never cancelled.
- WRONG focus priority: no priority, the last in document order of [autofocus]/h1/qat-outlet; autofocus above the h1 loses.
- STALE speculate 1.4 kB: 1.46 kB (`pnpm size`).
- MISSING-LIMIT guarded routes: not prefetched on hover; modules still preload in view.
- MISSING-LIMIT typed routes: TypeScript's errors; `check --no-types` neither writes routes.d.ts nor reports them.

### docs/state.md (6)
- WRONG store Maps/Sets deep: not watched inside (verified: in-place set notifies nothing, replacement notifies); replace it in the action; .qx state(new Map) is deep.
- MISSING-LIMIT persist is JSON: Map/Set/Date lost, said.
- MISSING-LIMIT unnamed persisted stores share qat:store: said, name every persisted store.
- MISSING-LIMIT compress store comparison: top-level `const x = store({…})` in src .js/.mjs/.ts (exported or not), persisted (every one in a live build); .qx and in-function stores unchecked. (The audit's "exported only" was itself wrong: versions.js reads non-exported top-level stores too.)
- STALE keep pages "after Phase 14": roadmap wording removed; kept page state stays in memory.
- UNVERIFIABLE D292 citation: the script (scripts/10b/cold.mjs), the target (60 % lower after 5 min, CPU ×4), the 25-s smoke (85 %), and that the full run has not been made.

### docs/README.md (6)
- STALE reserved list: `invariant` added (compiler's RESERVED).
- WRONG `{if x.loading}`: `{if (x.loading)}`.
- STALE status table: Phases 6–13 closed (10b's timed gates said), Phase 14 in progress, 0.9.0-rc.2, nothing published.
- STALE entry points: split into compiler-imported (+ /live, /invariant) and user-imported (/collections, /i18n, /version, /version/live, /sync, /live/ws, /secret, /scenario).
- STALE packages: every non-private package, grouped (browser, bridges, ui, server, development, tooling).
- MISSING-LIMIT 19 unlinked pages (+ events.md): every page linked; anchors checked by scratchpad anchors.mjs (0 broken; it found 9 the rename had broken, fixed in their own commit).

### docs/runtime.md (5)
- MISSING-LIMIT docs test coverage: "every js example"; the sync (jsx) one needs a relay and is not run.
- STALE entry points: all listed, compiler-imported vs your own.
- STALE whole package 6.1 kB: 6.49 kB, pnpm size (limit 6.5).
- STALE keepBranch "moves into router in Phase 3": removed.
- STALE sync 2.2 kB: 2.66 kB, pnpm size.

### docs/components.md (4)
- STALE QX-BRIDGE-ISLAND Vue ≈ 20 kB: FIXED IN CODE (compiler/src/bridge.ts) → ≈ 32 kB, test updated.
- UNVERIFIABLE eslint --fix: (to run)
- UNVERIFIABLE axe zero violations in ui-gallery: (to run)
- MISSING-LIMIT @angular/compiler: "browser's bundle"; the server build carries its template parser.

### docs/form.md (4)
- MISSING-LIMIT aria-invalid from the start: said.
- MISSING-LIMIT validate false → "invalid": said.
- MISSING-LIMIT Origin null/missing accepted: FIXED IN CODE (server/src/form.ts, Sec-Fetch-Site on an opaque origin; test fails without it); @qatjs/server 7,966 B unchanged; the rule said.
- MISSING-LIMIT offline queue keeps headers in IndexedDB: caveat (no token in headers).
- (also: form core 1.21 → 1.20 kB, pnpm size)

### docs/optimization.md (4)
- WRONG qat.profile.json git-ignored: FIXED IN CODE (init and the three templates' .gitignore).
- WRONG profile counts signal writes: removed; its signals table is not filled.
- WRONG --suggest "signals never written": states nothing writes, from the code.
- MISSING-LIMIT flags not in --help: --count, --profile, --suggest added to qatjs --help.

(found on the way: @qatjs/federate was 2 B over frozen since 2ecfb5b — fixed, 1,939 B; docs anchors broken by the rename — 9 fixed)

### docs/styling.md (4)
- BROKEN-EXAMPLE marginTop: 4: example '4px'; numbers get no unit, said (unitless properties named).
- MISSING-LIMIT class/token checks silent: the real gap was `check --no-types` — FIXED IN CODE (@qatjs/language/styles entry; cli passes styles); a full check already reported them. Test in cli.test.ts.
- WRONG QX-VARIANT-UNSTYLED for a typed prop: said not followed yet.
- MISSING-LIMIT class:size={2} → bare class: said.

### docs/testing.md (4)
- WRONG "every test is a file of examples/shop": docs-testing.test.ts runs each in a copy of the shop — said.
- MISSING-LIMIT qatjs test collects Playwright specs: FIXED IN CODE (e2e/ excluded without an own vitest.config); test fails without it.
- STALE golden name order and 955/67: size first; 940 states over 69 components (ui-golden snapshot).
- MISSING-LIMIT messages(): from @qatjs/test; plain messages compile to themselves (checked); ICU ones need qatjs test.

### docs/collaboration.md (3)
- STALE sync 2.2 kB / CRDT 665 B: 2.66 kB / 896 B (pnpm size).
- MISSING-LIMIT cap: closes the writer (4013), status denied, writes stay pending; rooms do not shrink.
- UNVERIFIABLE third-party sizes: Yjs measured (13.6.33, 28.1 kB gzip, esbuild minified bundle); Loro/Automerge WASM >1 MB kept as their published packages (not installed here).

### docs/datagrid.md (3)
- BROKEN-EXAMPLE visibility({ hidden: prefs.hidden }) in .qx: .ts/.js as is; in .qx destructure (`const { hidden } = prefs`) — verified by compiling; ref() refused (QX-REF-TARGET).
- MISSING-LIMIT CSV negatives as text: FIXED IN CODE (plain numbers stay numbers); tests added.
- UNVERIFIABLE TanStack Table comparison: third-party; kept, not checkable here.

### docs/federation.md (3)
- STALE Angular 366.86 kB JIT: 197.72 kB AOT (qat.json gzip sums, as the cost line computes); compiler-cli + typescript needed, said.
- UNVERIFIABLE zoneless 37 kB / Vue 52.52 kB: 42.1 kB measured (ng build main, gzip 9, Angular 22.2.3); Vue 52.52 confirmed (52,521 B).
- STALE B7/B1/B10 labels: removed.

### docs/migrate.md (3)
- STALE Angular --map 20–54 ms: 20–51 ms (benchmarks/migrate/angular-*.json).
- UNVERIFIABLE RealWorld rows: all four table rows have files (phase6 ones too) — named; the "all the way" run (296/302) has none, said.
- STALE internal labels (Phase 6, D100, owner's): removed.

### docs/security.md (2)
- MISSING-LIMIT <iframe srcdoc> unflagged: FIXED IN CODE (QX-HTML for srcdoc from data); said.
- MISSING-LIMIT URL sinks: FIXED IN CODE (<object data> refuses script URLs); listed.

### docs/secrets.md (2)
- WRONG array methods see nothing: FIXED IN CODE per the owner's decision (has trap, +13 B security exception, 211 B; trap measurement: map/filter/forEach hit has, spread/for-of/Array.from/destructuring go through get); 8 operations tested at run time and refused at the sink by the compiler.
- WRONG DOM property sinks missed: already fixed before this pass (img.src, new Image().src, script.src, a.href all QX-SECRET-IN-URL; re-run 2026-11-07).

### docs/head.md (2)
- MISSING-LIMIT two canonicals: documented as a limitation; owner: carry-over post-1.0.
- UNVERIFIABLE server-rendered winners resumed: covered by packages/server/test/carry.test.ts ('<Head>: the deepest wins, written into <head>, and the browser takes it over'), passing.

### docs/server.md (3)
- UNVERIFIABLE island 783 B: dated as measured when mode: 'auto' was built, not repeated.
- MISSING-LIMIT seed warning remedy: FIXED IN CODE (the message says then: 'user', same length, 0 B); the page says cache: 'user' alone is still seeded on a server route.
- UNVERIFIABLE workerd/vercel-edge/ssr suites: run 2026-11-07 in Chrome: ssr 13, workerd 10, vercel-edge 9 (one failure on a first run, 9/9 on the rerun: flaky once).

### docs/browsers.md (2)
- STALE Declarative Shadow DOM as future: as shipped (@qatjs/server/element, @qatjs/resume/element).
- UNVERIFIABLE tested in Chrome: the Playwright suites run 2026-11-07 in Chrome: federation 22 + 7, everything 10, shop 7, ssr 13, vitals 2, ui-gallery 105, workerd 10, vercel-edge 9, report-cases 2.

### docs/tsx.md (1)
- MISSING-LIMIT set(fn): the updater form is the compiler's (a written function); by name it is the value; a function state is set with () => handler (checked by compiling).

### docs/vault.md (1)
- BROKEN-EXAMPLE qatjs add VaultUnlock: qatjs add vault.

### docs/virtual.md (2)
- WRONG `initial` rows: no such option; the first window is `view` px (default 600) plus overscan.
- UNVERIFIABLE benchmark table: kept as the page states it (one run on a busy machine, the official run pending); not re-run (needs 4× throttled Chrome on an idle machine: Part A).

### docs/vitals.md (1)
- UNVERIFIABLE browser rules: said they are the specs' (LCP, Event Timing), and what Qat's e2e checks.

### docs/graph.md (1)
- UNVERIFIABLE slice ≤ 2 kB: measured (198 B shop, 404 B scale route, gzip 9); said nothing caps it.

### docs/scale.md (3)
- WRONG app size: 104,495 lines, 1,310 files (phase-5.json).
- STALE headline table: dated (2026-10-20, phase-5.json), later sections' numbers named (compress clean 3.00 s).
- UNVERIFIABLE timings: not re-run (1,000-route app); stated as one run with its file.

### docs/reactivity.md (2)
- UNVERIFIABLE select row: 1.17–1.47× / 0.81× / +1.4 kB from the js-framework-benchmark pass, said not repeated.
- UNVERIFIABLE 10k-row change: scripts/10b/collections.mjs, 0.018 vs 2.87 ms smoke, full timed run pending.

### docs/backend.md (1)
- MISSING-LIMIT QX-FORM-UNKNOWN-FIELD "compile error": an error of qatjs check (program graph), not the overlay.

### docs/threat-model.md (1)
- UNVERIFIABLE sealed operations: packages/vault/test/sync.test.ts, 5 passing, 2026-11-07.

## also on the way
- components.md eslint --fix: run; found and FIXED IN CODE: an empty aria-label silenced QX-A11Y-NAME/LABEL — the fix-it is now a placeholder that warns until filled.
- components.md axe: ui-gallery's 105 Playwright tests (axe included) pass, 2026-11-07.
- datagrid.md TanStack Table comparison: third-party features, kept; not checkable without TanStack Table here.
