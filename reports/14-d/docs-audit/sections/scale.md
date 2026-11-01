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
