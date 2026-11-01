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
