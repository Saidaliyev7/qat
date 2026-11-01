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
