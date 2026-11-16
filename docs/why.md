# Why Qat

Measured numbers only. Each one names the file it comes from; rerun the command next to it to
check it. Machine for every timing: an 11-core Apple Silicon laptop, Node 22 (docs/scale.md).

## Size

| What | gzip | Budget | Source |
|---|---|---|---|
| `@qatjs/core`, the entry every component loads | **4,163 B** | 4,163 B | `pnpm size` |
| the whole `@qatjs/core` package, all entry points | 6.51 kB | 6.51 kB | `pnpm size` |
| `@qatjs/router` | 2.94 kB | 2.94 kB | `pnpm size` (raised in 0.6 for error routing, hash links and the route announcement; by 38 B for four fixes, D325; by 31 B for one matcher shared with the server, D331) |
| `@qatjs/load` · `@qatjs/store` · `@qatjs/form` · `@qatjs/head` | 1.41 kB · 588 B · 1.19 kB · 397 B | 1.5 · 1.5 · 3 kB · 400 B | `pnpm size` |
| `@qatjs/federate` | 1.94 kB | 2 kB | `pnpm size` |
| **all first-party runtime packages together** | **13.36 kB** | 15 kB | `pnpm size` (`scripts/size/first-party.js`) |
| a new app from `npm create qatjs`, built: initial JS | 5.25 kB | — | `qatjs init`, then `qatjs compress` (its `initial JS` line) |
| examples/shop, built: what the first route loads | 11.41 kB (15.26 kB with the route's lazy chunks) | — | `qatjs compress examples/shop` (`initial JS`; `report.json`, route `/`) |

Measured 2026-11-07. The budgets fail CI when exceeded (`pnpm size`). Comments, license headers
included, are stripped from what is measured, and a package's imports of other packages are
counted by a fixed short name, never by its length (`scripts/size/size.mjs`). The total is within
110 B of its budget.

## Speed against Solid

The in-repo harness (method: `benchmarks/js-framework-benchmark/METHOD.md`), Phase 6a run, 15
samples per row, median of Qat divided by median of Solid; under 1.00 means Qat is faster. Budget:
≤ 1.05 for time, ≤ 1.10 for memory. Source: `benchmarks/js-framework-benchmark/results/phase-6a.txt`.

| Row | raw API | `.qx` | `.tsx` |
|---|---|---|---|
| 01 create 1k rows | 1.036 | 1.045 | 1.020 |
| 02 replace 1k rows | 1.001 | 1.017 | 0.988 |
| 03 update every 10th row | 0.991 | 1.039 | 1.018 ¹ |
| 04 select a row | 0.707 | 0.793 | 0.793 |
| 05 swap rows | 0.883 | 0.927 | 0.885 |
| 06 remove a row | 1.040 | 1.039 | 0.995 ¹ |
| 07 create 10k rows | 1.043 | 1.038 | 1.043 |
| 08 append 1k rows | 1.003 | 1.019 | 1.022 |
| 09 clear 1k rows | 0.991 | 1.013 | 1.028 |
| 21 memory, ready | 0.996 | 1.008 | 1.008 |
| 22 memory, 1k rows | 1.077 | 1.073 | 1.073 |
| 25 memory, created and cleared | 0.988 | 1.000 | 1.000 |

¹ `.tsx` rows 03 and 06 measured 1.053 and 1.062 at 15 samples and 1.018 and 0.995 at 90
(the same file, second block). Every row is within budget in that run. The latest run in the
repository, `results/phase-8.txt`, is not: rows 07 and 08 measure 1.053 to 1.064 in all three
columns. Phase 14 measures every row again on an idle machine.

> **Placeholder — official js-framework-benchmark table.** The in-repo harness is the CI gate, not
> the published number. The official runner's results go here once they are run
> (`node benchmarks/official/run.mjs`; method: `benchmarks/official/METHOD.md`). Its smoke runs
> (`benchmarks/official/results/smoke-*.md`) are checks of the runner, not results.
>
> React has two columns, two builds of the benchmark, and every React number says which one it is:
> the **React hooks build** is the harness's `react-hooks` (React 19.2.0, `useReducer` + `memo`, no
> compiler); the **React Compiler build** is its `react-compiler-hooks` (React 19.0.0, plain hooks
> compiled by babel-plugin-react-compiler 19.0.0-beta-37ed2a7-20241206).
>
> | Row | Qat | Solid | Svelte | Vue | React (hooks build) | React (Compiler build) | Angular |
> |---|---|---|---|---|---|---|---|
> | *(to be filled from the official run)* | | | | | | | |

## Dev server and HMR

| What | Measured | Source |
|---|---|---|
| `qatjs dev` cold start, examples/shop | 20 ms (server ready, median of five new processes) on a laptop; the CI runners' medians, 46–61 ms on Linux and 59–116 ms on Windows | docs/dev.md; `ci.budgets.json` (`gates.dev.cold-start.shop-ms`) |
| `qatjs dev` cold start, a 104,495-line app (1,000 routes) | 12 ms median (53 ms with Node's own start) | docs/scale.md; `benchmarks/scale/results/phase-5.json` |
| first page in dev, that app, a later start | 182 ms (216 ms with the test driver) | docs/scale.md |
| HMR, examples/shop, a component update, the server's part | 1.4–2.6 ms (CI medians; write to DOM is not measured by a committed script) | `ci.budgets.json` (`gates.dev.hmr-component.server-ms`) |
| HMR, that app, a leaf / the shared header (300 components) | 18 ms / 38 ms median | docs/scale.md |
| HMR across federation, two hops | under 100 ms, each update | `examples/federation/e2e/hmr.spec.js` (asserts it, and prints each timing) |

State is kept across a component swap; what each kind of edit keeps is the table in docs/dev.md.
The dev server does not bundle.

## Migrating from React

| App | Constructs converted automatically | Left by hand | Source |
|---|---|---|---|
| RealWorld "Conduit" (React 17, Redux Toolkit, react-router 5; 44 files, 2,423 lines), to `.tsx` | 293 of 299 (98%) | 6 | docs/migrate.md; `benchmarks/migrate/realworld-phase6-tsx.json` |
| the same, to `.qx` | 293 of 300 (97.7%) | 7 | docs/migrate.md; `benchmarks/migrate/realworld-phase6-qx.json` |
| the same, `--keep-unconverted` | 296 of 302 (98%), 1 file bridged as a React island | 0 TODOs after 2 `--ai` proposals | docs/migrate.md |
| examples/migrate/react-checkout (11 files) | 118 of 122 (97%) | 4 | docs/migrate.md |

Coverage counts every React construct met, including React left in the output and every compile
error of the output (docs/migrate.md, "On an app we did not write").

## Federation

| What | Measured | Source |
|---|---|---|
| `@qatjs/federate` runtime | 1.94 kB gzip of a 2 kB budget | `pnpm size` |
| build step a shell needs for a remote | 0: manifests (`qat.json`) become one import map at boot | docs/federation.md |
| copies of `@qatjs/core` on a page with a shell and two Qat remotes | 1 | `examples/federation/e2e/federation.spec.js` ("singleton merge") |
| React remote shell side · Angular remote shell side | 777 B · 777 B gzip | `pnpm size` |
| a remote with its own Angular (zoneless, one component) | about 37 kB gzip | docs/federation.md |

## `qatjs check`

| Project | TypeScript 6 | TypeScript 7 | Source |
|---|---|---|---|
| the 103,472-line app, 1,301 files, compiler + types | 9.0 s | 4.6 s | `node benchmarks/scale/measure.js` (Phase 6a; not run again since) |
| the same in Phase 5 (TypeScript 6) | 11.1 s (compiler checks alone: 2.3 s) | — | docs/scale.md |
| a new app from `npm create qatjs` (2 files) | 1.0–1.4 s over 4 runs, with `npx` and Node's start | — | `node scripts/release-verify.mjs` (the timestamps around `npx qatjs check`) |

Under TypeScript 6 and 7 the 100-file corpus gives the same file, line, column and code for every
diagnostic (`packages/language/test/ts7.test.ts`).

## Scale

On the generated 104,495-line app (`benchmarks/scale`; docs/scale.md):

| | Measured | Target |
|---|---|---|
| `qatjs dev` cold start | 12 ms | < 300 ms |
| HMR, leaf · shared header | 18 ms · 38 ms | < 50 ms |
| `qatjs compress`, 1,000 route chunks | 2.8 s | < 5 s |
| `qatjs compress`, 10,000 lines (100 routes) | 0.35–0.5 s on a laptop (docs/compress.md); the CI runners' medians 1.09–1.20 s on Linux, 0.98–1.56 s on Windows (`ci.budgets.json`, `gates.compress.10k-loc.ms`), over the target | < 1 s |
| `qatjs check` | 11.1 s (TS 6, Phase 5); 9.0 s (TS 6) and 4.6 s (TS 7), Phase 6a | < 15 s |
| completion in VS Code, 2,045-line `.qx` | 98 ms median, p95 140 ms | < 200 ms |
| first dev page, a later start · the first start on a machine | 182 ms · 385 ms | < 300 ms (the second missed) |

## Agents

> **Placeholder — Agent Benchmark pass rates.** 100 tasks, React vs Qat, per model; target ≥ 90%
> for Qat. The table is filled from the harness's JSON when it is run.
>
> | Model | React | Qat |
> |---|---|---|
> | *(to be filled)* | | |
