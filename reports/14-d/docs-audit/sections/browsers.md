## docs/browsers.md

Non-OK: 2

| claim | where in code | verdict | note |
|---|---|---|---|
| Scoped CSS by attribute selector everywhere; `@scope` only with `<style scope="native">` (browsers.md:13-14) | `packages/compiler/src/css.ts:4`, `src/index.ts:145` (`st.attrs.scope === 'native'`) | OK | |
| View Transitions used for route changes when available (browsers.md:15) | `packages/router/src/index.ts:303` (`document.startViewTransition` feature-detected) | OK | |
| `idle()`/`defer()` use `scheduler.postTask` / `requestIdleCallback`, else `setTimeout` (browsers.md:16) | `packages/qat/src/schedule.ts:15` | OK | |
| CSS prefixed/lowered for `browserslist` with Lightning CSS; JS not transpiled (browsers.md:21-22) | `packages/toolchain/src/css.js:97-109` | OK | |
| Declarative Shadow DOM: "server rendering of `define(…, { shadow: true })` (Phase 7)", without it "`attachShadow` on the client, as today" (browsers.md:17) | `@qat/server/element` (`packages/server/src/element.ts`) and `@qat/resume/element` are exported and size-gated ("Declarative Shadow DOM") | STALE | written as future work; the feature ships |
| "Tested in Chrome, by every Playwright suite" (browsers.md:23) | not checked (no browser run in this audit) | UNVERIFIABLE | |
