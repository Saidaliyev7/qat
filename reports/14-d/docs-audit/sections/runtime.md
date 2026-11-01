## docs/runtime.md

Non-OK: 5

All 38 ```js examples were run twice: by the repo's own `scripts/test/docs.test.ts` (against `packages/qat/src`, 39/39 pass) and by scratch-A/runtime-dist.test.ts against the **built** entries named in `packages/qat/package.json` exports (38/38 pass).

| claim | where in code | verdict | note |
|---|---|---|---|
| `signal/computed/effect/watch/batch/untrack/root/u/SIG` semantics as shown (runtime.md:14-133) | `packages/qat/src/reactive.ts`; examples pass on dist | OK | |
| `onError(handler)`; `render(fn, root, { onError })` (runtime.md:169-172) | `packages/qat/src/render.ts:11` `render(fn, container, options?: { onError? })` | OK | |
| `on(el, event, fn, options?)`: delegated unless `options` given (runtime.md:312-316) | `packages/qat/src/events.ts:16-31` (`DELEGATED.test(name) && !options`) | OK | |
| `{catch (err, retry)}` → `tryCatch(tryFn, catchFn(err, retry))` (runtime.md:407-412) | compiled scratch-A/try.qx: `tryCatch(() => …, (err, retry) => …)`, `err().name` | OK | SPEC's `{catch (err)}` form extended with `retry`; works |
| `define(tag, Comp, { shadow?, props? })` (runtime.md:471) | `packages/qat/src/define.ts:5-24` `DefineOptions { shadow?, props? }` | OK | |
| `scenario` API `of/mutate(target, apply, commit)/diff/commit/discard`, `scoped`, `within`, `Compare` (runtime.md:646-653) | `packages/qat/src/scenario.ts:42-56,202-227` | OK | |
| `qat/sync` `shared(initial, { room })`, `room(doc)` with `status`, `pending`, `present`, `others`, `me`; `replica` (runtime.md:599-604) | `packages/qat/src/sync.ts:36-64,164,355-358` | OK | |
| "Every example below is executed by `scripts/test/docs.test.ts`" (runtime.md:4) | the test only collects ```` ```js ```` fences; the `qat/sync` example (runtime.md:607-613) is ```` ```jsx ```` | MISSING-LIMIT | that one example is never run (it needs a relay); the sentence overstates coverage. The test also runs against `src/`, not the shipped `dist/` (dist passes too) |
| Entry points: "`qat` … and `qat/deep` … `qat/keep`" (runtime.md:7-9) | exports also include `qat/schedule`, `qat/version`, `qat/version/live`, `qat/sync`, `qat/live`, `qat/live/ws`, `qat/secret`, `qat/scenario` — all documented further down this page — plus `qat/events`, `qat/i18n`, `qat/cold`, `qat/collections`, `qat/collections/delta`, `qat/invariant` | STALE | the intro list stops at the Phase-1 entries |
| "whole package ≤ 6.1 kB" (runtime.md:10) | size-limit "qat package, all entry points": limit 6.5 kB, measured 6,486 B | STALE | |
| `keepBranch` "moves into `@qat/router` in Phase 3" (runtime.md:377) | still `qat/keep` (`packages/qat/src/keep.ts:14`); `@qat/router` has no `keepBranch` | STALE | future-tense note from Phase 1, never happened |
| `qat/sync` "opt-in, 2.2 kB with its CRDT" (runtime.md:602) | size-limit "qat/sync (… its CRDT included …)": 2,631 B | STALE | ~20% over the stated size |
| Sizes `qat/version` 399 B, `version/live` 2.4 kB, `qat/live` 499 B, `live/ws` 160 B, `secret` 198 B, `scenario` 1.7 kB (runtime.md:569,581,619-621,633,648) | size-limit: 392, 2,386, 499, 167, 198, 1,665 B | OK | within a few bytes (live/ws 167 vs 160) |
| `css(id, text)` adds a constructed stylesheet (runtime.md:668-676) | `packages/qat/src/style.ts`; example passes | OK | |
