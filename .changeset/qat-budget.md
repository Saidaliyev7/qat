---
'@qatjs/toolchain': minor
'@qatjs/graph': minor
'@qatjs/schemas': minor
---

`qatjs budget`: one table per route — `route · build kB · limit · p75 LCP · p75 INP · p75 CLS · target · status` — joining the build (the route's initial chunk set from `dist/graph.json`, the sizes from `dist/report.json`, `page(…, { budget })`) with the field (`@qatjs/vitals` rows from `--endpoint <url | file>` over `--window 28d`). Missing field data is `—` and never fails; `--fail-on build|field|both` sets the exit code; `--json` is schema `budget` v1. The table is `budgetTable()` from the new `@qatjs/graph/budget`, which the devtools Routes panel can call.
