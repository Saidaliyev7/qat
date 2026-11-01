## docs/graph.md

Non-OK: 1

| claim | where in code | verdict | note |
|---|---|---|---|
| `qat graph` reads dist/graph.json, else .qat/graph.json, else builds the graph from source (:128-129) | toolchain/src/graph-cli.js; run on examples/shop | OK | Output `(made from the source): 334 nodes, 295 edges` with counts by kind. |
| `--signal cart.items`, `--component Cart`, `--route /checkout --mermaid` (:121-125) | run on examples/shop | OK | Readers/writers listed (`reads src/pages/cart.tsx#Cart.{for} → src/stores/cart.js#cart.items`). The Mermaid output starts `graph LR`. |
| Edge kinds reads/writes/calls/renders/catches/imports/emits/provides/chunk (:22-32) | graph/src/index.d.ts:3 `EdgeKind` | OK | |
| Ids like `src/stores/cart.js#cart.items`, `Cart.on:click<button>`, `Cart.{if}` (:60-70) | shop graph output (`src/pages/cart.tsx#Cart.on:click<button>`, `#Cart.{if}`) | OK | |
| Value domains: load `idle\|pending\|ready\|error`, form `pristine\|dirty\|submitting\|submitted\|invalid`, `['null','non-null']`, `'opaque'` (:43-46) | compiler/src/program.ts:137-139, :386 | OK | |
| `@qat/graph`: `readGraph(json, { validate })`, `readers`, `writers`, `reach`, `find`, `diff`, `merge` (:133-147) | graph/src/index.d.ts:21-55 | OK | |
| `graph/index.json` is `no-cache`; hashed parts are `immutable` in `qat preview` (:97-102) | toolchain/src/preview.js:116 | OK | |
| A route slice is "At most 2 kB gzipped" (:86) | toolchain/src/program-graph.js:749 `gzipSize` is defined and never called; no test uses it | UNVERIFIABLE | Nothing enforces or measures the 2 kB bound, so a route with a large chunk set can exceed it silently. |
