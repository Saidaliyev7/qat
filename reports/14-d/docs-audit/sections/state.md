## docs/state.md

Non-OK: 6

| claim | where in code | verdict | note |
|---|---|---|---|
| Actions get the state first and are batched; `persist` hydrates on creation and saves under `qat:<name>` (:58-65) | store/src/index.ts:73-110 | OK | Ran the cart example (scratch-D/store.mjs). Hydrated from localStorage, count 2 → 3 → 4, the effect re-ran once per action, and `qat:cart` was saved. |
| `devtools: true` → `__QAT_DEVTOOLS__.log` and `.stores[name]()` (:66-67) | store/src/index.ts:94-102 | OK | The log had 2 entries and `stores.cart()` returned the snapshot. |
| In `.qx` a store reads like a signal (`cart.count`, `cart.add(p)`, `cart.coupon = 'X'`); in `.ts` `cart.items.set([...])` (:61-63) | compiled output `u(cart).count`, `u(cart).add(...)` | OK | Examples counter.qx, cart-button.qx, panel.qx and search-box.qx compile (search-box gets a `QX-A11Y-LABEL` warning). |
| `@qat/store/version` "(442 B over the store)" (:160) | size-limit: 442 B | OK | |
| `cold: true` = 60 s (:89) | qat/src/cold.ts:147 | OK | A field goes cold after 3 sweeps of `after/2`, so 1–1.5× `after` (cold.ts:174-181). Close enough. |
| "State is deep for plain objects, arrays, Maps and Sets, like `state()`" (:60) | store/src/index.ts:13 imports only `qat/deep`; Map/Set handling is `qat/deep/collections`, which the compiler imports only for a `.qx` `state(new Map…)` (compiler/src/macros.ts:526, :1273) | WRONG | Repro (scratch-D/store.mjs): `store({ state: { tags: new Map() }, actions: { tag(s,k){ s.tags.set(k,1) } } })` plus an effect reading `m.tags().size`. After `m.tag('a')` the effect has run 1 time, not 2: no notification. |
| `persist` saves "the state" (:64-65) | store/src/index.ts:93 (`JSON.parse(JSON.stringify(…))`) | MISSING-LIMIT | Persistence is JSON, so a Map/Set/Date field is lost: `state: { tags: new Map([['a',1]]) }` is saved as `{"tags":{}}`. |
| key `qat:<name>` (:65) | store/src/index.ts:67 (`name ?? 'store'`) | MISSING-LIMIT | `name` is optional. Two unnamed persisted stores share `qat:store` and overwrite each other (repro: the second store's `{"b":2}` replaced the first's). |
| "`qat compress` compares each store with the same store in the builds it keeps" (:151-158) | toolchain/src/versions.js:83-118, :133 | MISSING-LIMIT | Only `export const x = store({ … })` literals in `src/**/*.{js,ts}` are compared (not `.qx`, not unexported ones), and only persisted stores (or every store in a live build). Other changes go unchecked. |
| "`keep` pages do not go cold yet (that needs the router's keep, which is frozen; after Phase 14)" (:128) | — | STALE | Internal roadmap wording. Phase 14 is the current verification phase. |
| "What it saves … is measured in DECISIONS (D292)" (:110) | — | UNVERIFIABLE | Points readers at an internal decision log instead of a number. |
