# The program graph

The compiler already knows what each component declares, what reads each signal and what each
handler writes. The program graph is that knowledge for the whole app, in one versioned file,
so that a tool reads the graph instead of reading the source.

- `qat compress` writes `dist/graph.json`, and a slice per route under `dist/graph/`.
- `qat dev` keeps `.qat/graph.json`, updated on every transform (a file's part is replaced, the
  rest stays).
- `qat graph` prints a part of it; `@qat/graph` reads it.

## What is in it

**Nodes** — the modules, components and their props, signals (`state`, `derived`, store fields,
module `signal`/`computed`), `load`s, `form`s, effects, watches and mounts, template blocks
(`{if}`, `{for}`, `{switch}`, `{try}`), bound DOM nodes, event handlers, declared events,
`provide`/`inject`, routes, chunks and federation exposes. Each has its source span
(`[line, col, endLine, endCol]` in the `.qx` or `.tsx` file) and `in`, what declares it.

**Edges** — `[from, kind, to]`:

| kind | from → to |
|---|---|
| `reads` | a DOM node, block, derived value, load, effect, watch or child prop → the signal it depends on |
| `writes` | a handler, effect, mount or store action → the state it assigns |
| `calls` | a handler → the load it reloads, the form it submits, the action or event it calls |
| `renders` | a component or route → a component |
| `imports` | a module → a module (a route → a remote's expose) |
| `emits` | a child's event → the parent's handler for it |
| `provides` | a `provide` → each `inject` of the same key |
| `chunk` | a route → the chunks of what it renders (graph.json; a chunk `imports` the chunks it loads) |

Edges across files are resolved: a store field read in five components has five readers, and an
event emitted three components down reaches the handler at the top.

**Handlers** carry their *write set* (`writes`) and *call set* (`calls`). Bodies are opaque beyond
that: a local function the handler calls is followed, nothing else.

**Value domains** (`domain`) — per signal, from its declaration: `['false', 'true']`, union
members (`state<'grid' | 'list'>`), `['null', 'non-null']`, a `load`'s
`idle | pending | ready | error`, a `form`'s `pristine | dirty | submitting | submitted | invalid`;
anything else is `'opaque'`. Nothing at runtime depends on it.

## Ids

An id is the file's path from the app (always with `/`) and the declaration:

```
src/pages/cart.qx                      the module
src/pages/cart.qx#Cart                 a component
src/pages/cart.qx#Cart.count           its state
src/stores/cart.js#cart.items          a store field
src/pages/cart.qx#Cart.emit:remove     a declared event
src/pages/cart.qx#Cart.on:click<button>    a handler; the second of its name is …#2
src/pages/cart.qx#Cart.{if}            a block; Cart.<p> a bound DOM node; Cart.effect, Cart.provide:Theme
src/routes.js#/cart                    a route
chunk:cart                             a chunk (its name, not its hashed file)
```

Ids are names, never positions: an edit elsewhere renames nothing, so a diff between two builds
shows what changed. Moving a file changes the path part of its ids and nothing else. In `qat dev`,
`__qat.explain(element)` gives the same ids (`id`, each signal's `id`, `ownerIds`), so what is on
screen and the graph join by id.

## The route slices

`dist/graph/routes/<route>.json` is the subgraph reachable from a route's chunk set, for code
that runs in production (devtools through `report()`, a version switch): the route and its
chunks, by name. Each chunk's part, `dist/graph/chunks/<chunk>.json`, holds the ids and kinds of
what its modules declare and the edges they make, and is shared by every route that loads the
chunk, as the JavaScript chunks are. A route's slice is at most 2 kB gzipped. `graph.json`
itself is a dev and CI file; nothing loads it in the browser.

## `qat graph`

```sh
qat graph                              # counts by kind
qat graph --component Cart             # the component, what it declares, every edge in or out
qat graph --signal cart.items          # who reads it, who writes it
qat graph --route /checkout --mermaid  # as a Mermaid graph, for docs and pull requests
qat graph --signal cart.items --json   # the nodes and edges
```

It reads `dist/graph.json`, else `.qat/graph.json`, else makes the graph from the source (the
same compile; nothing is written). `--from <file>` reads another.

## `@qat/graph`

```js
import { readFileSync } from 'node:fs'
import { diff, merge, readGraph } from '@qat/graph'

const g = readGraph(readFileSync('dist/graph.json', 'utf8'))
g.readers('src/stores/cart.js#cart.items') // what reads it (or, for a store, any of its fields)
g.writers('src/stores/cart.js#cart.items') // the handlers, effects and actions that assign it
g.reach('src/routes.js#/checkout')         // everything the route renders, reads and calls
g.find('cart.items')                       // the nodes a short name may mean
diff(before, after)                        // nodes added, removed and changed (by field), edges added and removed
merge(shell, remote)                       // a federation: a remote's ids get its name, its exposes meet the shell's
```

`readGraph(json, { validate: true })` checks the file against its schema (`graph` in
`@qat/schemas`) first.
