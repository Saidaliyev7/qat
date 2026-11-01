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
