# js-framework-benchmark (in-repo harness)

The CI gate for Qat's speed and memory against SolidJS: the js-framework-benchmark rows and memory
measurements, run in local headless Chrome. The method (what is timed, throttling, run counts,
Chrome version) is in [METHOD.md](METHOD.md); results of each phase are in [results/](results/).

```sh
pnpm --filter js-framework-benchmark bench -- --runs 15 --only qat,qat-qx,solid --op-runs 03:30
```

Implementations: `qat` (raw runtime API), `qat-qx` (the same app in `.qx`, compiled), `solid`.
The Qat apps are built with the core `qatjs compress` would ship them: trimmed to the units they use
(`core, selector, list, prop, events.delegated` and, compiled, `attr`); `node build.js --full-core`
builds them with the whole core.
Budget: every row within 1.05× Solid's median time, memory within 1.10×. The `.qx` app is
type-checked by `qatjs check` in the bench CI job.

## Closed: partial update (row 03) variance

The partial-update row moved between 0.95× and 1.08× Solid from run to run at 15 runs. At 30 runs
(Phase 2b, Chrome 155, ms) the spreads of all three builds overlap from end to end, so the
difference is measurement noise, not a regression (closed by the owner, 2026-10-19):

| build | min | p25 | median | p75 | max | median / Solid |
|---|---|---|---|---|---|---|
| qat | 6.58 | 7.14 | 7.65 | 8.06 | 9.84 | 0.970 |
| qat-qx | 6.40 | 7.07 | 7.31 | 7.75 | 8.97 | 0.935 |
| solid | 6.44 | 7.13 | 7.83 | 8.18 | 9.44 | — |

## Open: select row (row 04)

Sub-millisecond and noisy: Solid's own median moved between 0.54 and 0.91 ms across runs of the
same build. The harness always prints min / p25 / median / p75 / max for this row, and reports quote
min / median / max for it.
