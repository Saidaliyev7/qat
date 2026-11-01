## docs/reactivity.md

Non-OK: 2

Snippets compiled with `reports/14-d/docs-audit/scratch-B/snip.mjs` (compiler `compile()`), deep-state rules executed against `packages/qat/dist` in `scratch-B/deep-rules.mjs`.

| claim | where in code | verdict | note |
|---|---|---|---|
| L11-18 primitives table: `state`→`signal`, `derived`→`computed`, `watch(a, fn)`→`watch(() => a, fn)`, `mount`→`onMount`, `unmount`→`onCleanup` | compiled output of every snippet (e.g. `search.qx`: `watch(() => query(), …)`); `packages/qat/src/index.ts` exports | OK | |
| L20-22 an arrow in `derived`/`watch` is `QX-ARROW-SOURCE` with a fix-it | `scratch-B/r1.qx` → `error QX-ARROW-SOURCE 5:19` (derived), `6:9` (watch) | OK | |
| L38-46 closure rule example; passing `count` as an argument passes its value | snippet L38 compiles; compiler warns `QX-REACTIVE-ARG 7:7 \`count\` is passed to \`track\` by value` | OK | the warning the user sees isn't mentioned on the page |
| L69-72 deep = plain objects/arrays/Map/Set (not subclasses); frozen never proxied; Map/Set need `qat/deep/collections` | `deep-rules.mjs`: Map not proxied before `import 'qat/deep/collections'`, proxied after; `class Sub extends Map` not proxied; frozen object returned as is | OK | |
| L73-75 proxies cached, `raw(p)` | `deep-rules.mjs`: `p().child === p().child` true; `raw` exported from `qat/deep` (`packages/qat/src/deep.ts:3`) | OK | |
| L78-80 array methods notify once at end of call; calling them in an effect doesn't subscribe | `deep-rules.mjs`: `splice` → 1 effect run; `push` inside an effect → effect not re-run by a later `push` | OK | |
| L81-84 iteration re-runs on add/remove/replace | `deep-rules.mjs`: `for…of` effect re-runs when `it()[1] = {…}`, not on `it()[1].v = 3` | OK | consistent with "replaced" wording |
| L85, L32 `Object.is`-equal write notifies nothing (NaN too) | `deep-rules.mjs` rule6 / NaN → 0 runs | OK | |
| L87-91 a proxy stored inside another is stored plain; writes via `raw` untracked; `JSON.stringify` works | `deep-rules.mjs` rule 8/9/10 | OK | |
| L98-109 typed-empty `state<number\|null>(null)` is a plain signal with no `qat/deep`; object type / untyped writes go through `deep()` | `scratch-B/r2.qx` compiled: `n.set(1)`, `user.set(deep({…}))`, `picked.set(deep({…}))`, `rows.set([1])` | OK | |
| L110-113 "select row 1.2–1.5× slower than Solid, bundle 1.4 kB larger … 0.8× Solid" | no benchmark result in the code users get | UNVERIFIABLE | numbers from a past benchmark run, no pointer to where to re-run it |
| L119, L125 `shallow<Row[]>([])` = plain signal, never proxied | `snip` L118 output: `rows` has no `deep(...)` (`tags` does) | OK | |
| L142-158 lifecycle guarantees 1-10, "each guarantee is a test in packages/qat/test/lifecycle.test.ts" | `packages/qat/test/lifecycle.test.ts` has a `describe` per §5.1-§5.10 (27 tests) | OK | the test file is in the repo, not in the published package |
| L164-166 `chunked(list, n)` | `packages/qat/src/schedule.ts:65`; `{for (const row of chunked(big, 500))}` compiles | OK | "< 8 ms per task vs ~30 ms": UNVERIFIABLE timing |
| L172-175 `<VirtualList>`: `role="list"` named by `label`, focusable, rows with `aria-posinset`/`aria-setsize` | `packages/ui/components/virtual-list.qx:30-33` | OK | |
| L183-193 Report example with `{ incremental: true }` | compiles with 0 diagnostics to `incremental(() => rows(), …)` from `qat/collections/delta` | OK | |
| L196-198 `sortBy`, `groupBy`, `sum`, `count`, `avg` from `qat/collections` | `packages/qat/src/collections.ts:11-49` | OK | |
| L201-202, L229 delta mode threshold 500 elements | `packages/qat/src/incremental.ts:35` `MIN = 500`; `packages/compiler/src/macros.ts:745-775` | OK | |
| L213 "a scan of √n records" | `incremental.ts:159` `B = Math.ceil(Math.sqrt(len))` | OK | |
| L220 "one price change about 0.02 ms against 3–6 ms" | no benchmark in user code | UNVERIFIABLE | |
| L235-238 `QX-INCREMENTAL-MISMATCH` in dev, none in a build | `packages/compiler/src/diagnostics.ts:89`; `packages/qat/src/incremental.ts:21` | OK | |
| L240-242 `qat check --suggest` lists unproved chains with the reason; `QX-INCREMENTAL-UNPROVED` when asked for | `scratch-B/sug`: `incremental src/r1.qx:7 late left as written: \`(r) => r.at < Date.now()\` reads the clock`; compile warns `QX-INCREMENTAL-UNPROVED 7:14` | OK | `--suggest` is in `COMMANDS.check.flags` (`cli.js:191`) but missing from `qat --help` |
| L246-255 `watch(query, fn, { debounce: 300 })` | compiles to `watch` from `qat/schedule` (`schedule.ts:77`) | OK | |
| L257 `effect` takes no options | `effect(fn, { debounce: 3 })` → `error QX-MACRO-ARGS` | OK | |
| L262-266 handler errors go to `onError`, `report` from `qat` | `packages/qat/src/index.ts:14-15` (`onError`, `handleError as report`) | OK | |
| L273-297 Ticker / Chat stream examples | both compile; Ticker 0 diagnostics, Chat 0 | OK | |
