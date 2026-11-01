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
