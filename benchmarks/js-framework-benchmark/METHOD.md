# Method: Qat vs SolidJS harness

This harness is Qat's **CI gate** against SolidJS. It is not the number we publish: in Phase 6 the
official [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
runner is the source of truth (DECISIONS D5).

## What is compared

| | Qat | SolidJS |
|---|---|---|
| Source | `src/qat/main.js` — raw runtime API, no compiler | `src/solid/main.jsx` — the keyed implementation from js-framework-benchmark |
| Build | esbuild, minified, ESM | `babel-preset-solid` → esbuild, minified, ESM |
| Version | workspace `qat` | `solid-js` from `package.json` (1.9.x) |

Both pages share the same HTML, the same data generator (`src/shared/data.js`, identical to
js-framework-benchmark's) and the same stylesheet (`src/shared/style.css`, a small stand-in for
bootstrap 3, so layout cost is equal and realistic). Both implementations use their framework's
idiomatic tools: Solid uses `createSelector` and `textContent={…}`; Qat uses `selector()` and
`prop(el, 'textContent', …)`.

## Operations

The nine keyed operations of js-framework-benchmark, with the same warmups and CPU throttling
factors:

| id | operation | warmup | CPU throttling |
|---|---|---|---|
| 01 | create 1,000 rows | 5× create + clear | 1× |
| 02 | replace all 1,000 rows | 5× create | 1× |
| 03 | update every 10th row | create, 3× update | 4× |
| 04 | select a row | create, 5× select | 4× |
| 05 | swap rows 2 and 999 | create, 5× swap | 4× |
| 06 | remove one row | create, 5× remove | 2× |
| 07 | create 10,000 rows | 5× create + clear | 1× |
| 08 | append 1,000 rows to 1,000 | create, 5× (add, clear, create) | 1× |
| 09 | clear 1,000 rows | 5× create + clear, then create | 4× |

Memory: `21` after page load, `22` after creating 1,000 rows, `25` after five create/clear cycles.

## What is timed

- Each sample loads a **fresh page** in headless Chrome (Playwright, the locally installed Chrome
  channel, or `CHROME_PATH`), runs the warmup, waits for a frame, forces a GC, then applies CPU
  throttling through CDP.
- The timed region is measured **inside the page**: `performance.now()` before `button.click()`, then
  a forced synchronous layout (`document.body.offsetHeight`), then `performance.now()` again. It
  covers event dispatch, framework work, DOM mutation, style recalculation and layout. **Paint is
  not included**: both frameworks produce identical DOM, so paint cost is the same for both, and the
  in-page measurement is far less noisy than trace-based paint timing.
- Pages are cross-origin isolated (COOP/COEP), giving `performance.now()` ~5 µs resolution.
- Memory is `Runtime.getHeapUsage().usedSize` after three `HeapProfiler.collectGarbage` calls.

## Runs and statistics

- 15 samples per operation and framework (`--runs 15`, the CI setting), interleaved and alternating
  which framework goes first, to cancel drift. Memory: 5 samples.
- The reported figure is the **median**; standard deviation is shown for context. `--op-runs 03:30`
  collects more samples for one row and prints its spread (min / p25 / median / p75 / max) — used for
  the partial-update row, whose median moves between 0.95× and 1.08× across 15-run passes.
- Budget (spec §10): Qat median ≤ 1.05 × Solid median for every time row, ≤ 1.10 × for memory.
  `--strict` makes the process exit 1 if any row is over.

## Reference run (Phase 1)

`results/phase-1.json` / `results/phase-1.txt` — 2026-10-19, Chrome 155.0.8059.82 headless, Apple
M3 Pro, macOS 27.0.1, Node 22.22.0, 15 runs.

| row | ratio |  | row | ratio |
|---|---|---|---|---|
| 01 create 1k | 1.023 | | 06 remove | 0.950 |
| 02 replace | 0.971 | | 07 create 10k | 1.028 |
| 03 partial update | 1.043 | | 08 append | 1.026 |
| 04 select | 0.991 | | 09 clear | 0.986 |
| 05 swap | 0.956 | | 22 run memory | 1.073 |

That run predates the `SIG` tag (fix prompt B1). An 11-run check after B1: 01 1.022, 03 1.041,
07 1.032, 22 1.073.

## Reference run (Phase 2)

`results/phase-2.json` / `results/phase-2.txt` — same machine and Chrome, 15 runs, three
implementations: `qat` (raw runtime API), `qat-qx` (the same app written in `.qx`, compiled by
`@qatjs/compiler`) and `solid`. Every row of both Qat builds is within budget; the `.qx` build is
within ±2% of the raw-API build on every row (run memory 3.131 MB vs 3.138 MB).

## Commands

```sh
pnpm --filter js-framework-benchmark bench -- --runs 15 --strict   # the CI gate
node bench.js --runs 5 --ops 03,07,08                              # quick subset
node profile.js '#runlots' qat solid                               # CPU self time by function
node heap.js                                                       # heap snapshot by constructor
```
