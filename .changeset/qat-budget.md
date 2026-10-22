---
'@qat/toolchain': minor
'@qat/graph': minor
'@qat/schemas': minor
---

`qat budget`: one table per route — `route · build kB · limit · p75 LCP · p75 INP · p75 CLS · target · status` — joining the build (the route's initial chunk set from `dist/graph.json`, the sizes from `dist/report.json`, `page(…, { budget })`) with the field (`@qat/vitals` rows from `--endpoint <url | file>` over `--window 28d`). Missing field data is `—` and never fails; `--fail-on build|field|both` sets the exit code; `--json` is schema `budget` v1. The table is `budgetTable()` from the new `@qat/graph/budget`, which the devtools Routes panel can call.
