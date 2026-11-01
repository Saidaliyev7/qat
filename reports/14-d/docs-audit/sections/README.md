## docs/README.md

Non-OK: 6

| claim | where in code | verdict | note |
|---|---|---|---|
| Counter example (README.md:33-46) compiles and runs once; clicking updates one text node | `compile()` of the snippet: `signal(deep(props.start…))`, `on(_button$1,'click',…)`, `insert(…, count)`; no diagnostics | OK | scratch-A/counter.qx |
| `onClick` "is accepted on elements too" (README.md:23) | compiles to `on(el,'click',…)` with no diagnostic | OK | |
| Links (CHANGELOG, SPEC.md, DESIGN.md, ROADMAP, CONTRIBUTING, SECURITY, anchors `compress.md#on-first-render`, `reactivity.md#large-collections`) resolve | check-docs.mjs | OK | |
| `lazy` reserved, components in a closed `{if}` load on first render (README.md:28) | compiler `RESERVED` includes `lazy`; compress "split" first-render chunks | OK | |
| Reserved word list (README.md:27-28) is the full set | `packages/compiler/dist` `RESERVED` = `… defer transition invariant static` | STALE | `invariant` is reserved by the compiler but missing from the doc's list |
| Dictionary: `Suspense` + `use()` → `load` + `{if x.loading}` (README.md:19) | block parser requires parentheses | WRONG | `{if r.loading}…{/if}` → `QX-BLOCK-SYNTAX: Malformed {if}: ( was expected`, `QX-BLOCK-STRAY`, `QX-PARSE` (repro: scratch-A/counter.qx before fix). Must be `{if (r.loading)}` — the first page teaches syntax that does not compile |
| Status table ends at "Phase 6a ✓" and "First prerelease, `0.9.0-next.0` (packed, not published)" (README.md:55-65) | `packages/qat/package.json` version `0.9.0-rc.2`; CHANGELOG has `0.9.0-rc.1` and `Unreleased` above `0.9.0-next.0`; browsers.md/compress.md refer to Phases 7–11 features that ship (server rendering, sync, vault, policy) | STALE | status table is several phases and two prereleases behind |
| `qat/*` entry points list (README.md:72-78) | `packages/qat/package.json` exports also: `./i18n`, `./version`, `./version/live`, `./sync`, `./live`, `./live/ws`, `./secret`, `./scenario`, `./invariant`, `./collections` | STALE | 10 shipped entry points are not listed (runtime.md documents several of them) |
| `@qat/*` packages list (README.md:79-82) | packages also export `@qat/server`, `@qat/resume`, `@qat/vault`, `@qat/policy`, `@qat/vitals`, `@qat/graph`, `@qat/schemas`, `@qat/test`, `@qat/devtools`, `@qat/sync-server`, `@qat/sync-yjs`, `@qat/tanstack-query`, `@qat/bridge-vue`, `@qat/bridge-angular`, `@qat/report-*`, `@qat/stack`, `@qat/eslint-plugin`, `@qat/prettier-plugin`… | STALE | the "packages you import yourself" list omits most packages; Angular/Vue bridges missing although the Status table names the Angular bridge |
| "More" index (README.md:84-100) | docs/ has 33 pages; README links 13 of the other 32 | MISSING-LIMIT | 19 pages are reachable from nowhere on the front page: state, router, form, server, testing, collaboration, vault, secrets, security, threat-model, tsx, styling, components, graph, vitals, scale, head, browsers, backend |
