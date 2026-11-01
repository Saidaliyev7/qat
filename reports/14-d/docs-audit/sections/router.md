## docs/router.md

Non-OK: 7

| claim | where in code | verdict | note |
|---|---|---|---|
| `page('./pages/home.qx')` string specifiers become split points (router itself takes a loader fn) (router.md:5-28) | compiler/src/routes.ts:9-11, :305 (`() => import(…)`); router/src/index.ts:112 | OK | The doc table compiles, and `qat check` passes on a scratch app (scratch-D/app). |
| Loads of the chain run in parallel; `parent()` for the layout's data; superseded nav aborted (:74-76) | router/src/index.ts:215-220 (`prepare`), :236-239, :270 | OK | |
| `throw redirect()` / `notFound()`; `catch` resolution route → layout → router (:77-80) | index.ts:274-283 | OK | |
| `keep: true` ≡ `{ max: 5 }`, keyed by `key(params)` (default path+query), LRU (:138-140) | index.ts:245, :320-326 | OK | |
| `query('page', 1)` returns numbers; writing replaces the history entry (:151-156) | index.ts:144-160 | OK | |
| Typed routes: `routes.d.ts` with `to.users.detail({ id })`; `<a href="/userz/7">` is a type error (:160-173) | compiler/src/routes.ts:379; written by `qat check` | OK | Repro: scratch-D/app/src/nav.qx → `TS2322 Type '"/userz/7"' is not assignable to type '"/" \| "/users" \| …'`. |
| Examples compile (detail.qx, shell.qx, products.qx, nav.qx) | compiler `compile()` | OK | products.qx gets a `QX-A11Y-LABEL` warning (its `<input>` has no label). |
| "the router has no separate live region (it does not fit its 2.7 kB budget)" (:121-122) | router/src/index.ts:211-212, :299, :368-370 | WRONG | The router appends `<p aria-live=polite>` to `body` and writes `document.title` into it after each client navigation. |
| "2.7 kB budget" (:122) | package.json size-limit `@qat/router` limit "2.9 kB"; measured 2876 B | STALE | The budget is 2.9 kB, and the router is already at 2.88 kB. |
| `routes.onNavigate((from, to) => …)` "runs before each navigation, and returning `false` cancels it (unsaved changes)" (:123-124) | index.ts:234 `if (mode) for (const h of hooks) …` | MISSING-LIMIT | The hooks are skipped for back/forward (popstate calls `go(at())` with mode undefined, :373) and for the first render. So Back is never cancelled, and an "unsaved changes" guard does not cover it. |
| Focus goes to "the new page's `[autofocus]` element or its `<h1>`, else … the deepest `<qat-outlet>`" (:116-118) | index.ts:296 `querySelectorAll('a[href],body,qat-outlet,h1,[autofocus]')`, the last match wins | WRONG | There is no priority. Focus goes to whichever of `[autofocus]`, `h1` or `qat-outlet` comes last in document order. A page whose `<input autofocus>` comes before its `<h1>` gets the `<h1>` focused. |
| `@qat/router/speculate` "(1.4 kB)" (:134) | size-limit: 1456 B (limit 1.5 kB) | STALE | It is 1.46 kB, so "1.5 kB" is the honest rounding. |
| "links do it themselves: modules when a link enters the viewport, modules and loads on hover" (:125-126) | index.ts:344 `r._chain.some((d) => d._o.prefetch === false \|\| d._g)` | MISSING-LIMIT | A guarded route (`guard(…)`) is never hover-prefetched (neither modules nor loads). That is reasonable, but the page does not say so. |
| Typed routes are checked by `qat check` (:160) | toolchain check; `--no-types` | MISSING-LIMIT | `qat check --no-types` neither writes `routes.d.ts` nor reports a link to no route: the check is TypeScript only (scratch-D/app: 0 diagnostics with `--no-types`). |
