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
