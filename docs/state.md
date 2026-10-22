# State

**Use `store()` when you need `persist`, `devtools` or named actions; otherwise a module-scope
`signal`/`computed` is the same thing with less ceremony.** A store is a convention over signals,
not a second system: every `state` field is a signal, every `derived` entry a computed, every action
a function run in `batch`.

## Three levels

1. **Component state**: `state` and `derived` inside a component (see [reactivity](reactivity.md)).
2. **Module state**: a `signal` or `computed` exported from a plain `.js`/`.ts` module. Any `.qx`
   file that imports it reads it like its own state — no provider tree.
3. **A store**: `store({ state, derived, actions, persist, devtools })` for shared state with named
   actions, persistence and an action log.

```js
// count.js — module state
import { computed, signal } from 'qat'

export const count = signal(0)
export const doubled = computed(() => count() * 2)
```

```jsx
// counter.qx — an imported signal reads (and is tracked) like local state
import { count, doubled } from './count.js'

export default function Counter() {
  return <button on:click={() => count.set(count() + 1)}>{count} × 2 = {doubled}</button>
}
```

## `store()`

```js
// cart.js
import { store } from '@qat/store'

export const cart = store({
  name: 'cart',
  state: { items: [] },
  // the one place `derived` is a function: it receives the state
  derived: { count: (s) => s.items.reduce((n, i) => n + i.qty, 0) },
  actions: {
    add(s, product) {
      const line = s.items.find((i) => i.id === product.id)
      if (line) line.qty++
      else s.items.push({ ...product, qty: 1 })
    },
    clear(s) {
      s.items = []
    },
  },
  persist: 'local',
})
```

- **Actions** receive the state as their first argument and run batched: observers run once per
  action. An async action is an ordinary `async` function; only its synchronous part is batched.
- **State is deep** for plain objects, arrays, Maps and Sets, like `state()`: `line.qty++` notifies.
- **Reading**: in `.qx`, a store reads like a signal — `cart.count` is the value, `cart.add(p)` calls
  the action, `cart.coupon = 'X'` writes. In `.ts`, `cart.count()` reads the computed and
  `cart.items.set([...])` writes; `const { items } = cart` takes out the underlying signal.
- **`persist`**: `'local'`, `'session'`, or any object with `getItem`/`setItem`. The state hydrates
  when the store is created and is saved on every change, under `qat:<name>`.
- **`devtools: true`** logs every action with a snapshot to `window.__QAT_DEVTOOLS__.log`, and
  `window.__QAT_DEVTOOLS__.stores[name]()` returns the current state.
- **`redact: ['token']`**: those fields' values never leave the page through `@qat/devtools`
  (`snapshot()`, `report()`, the action log): their ids are listed instead ([dev](dev.md#snapshot-replay-repro)).

```jsx
// cart-button.qx
import { cart } from './cart.js'

export default function CartButton({ product }) {
  return <button on:click={() => cart.add(product)}>Add ({cart.count} in cart)</button>
}
```

## One store per tree: `store.scoped`

A module-scope store is one global instance — right in the browser. When each subtree needs its
own instance (a wizard, a panel opened twice; and on a server, every request), create it in the
component that owns the tree and provide it:

```jsx
// panel.qx
import { store } from '@qat/store'
import { Filters } from './tokens.js'

export default function Panel({ children }) {
  provide(Filters, store.scoped({ state: { query: '' }, actions: { clear: (s) => (s.query = '') } }))
  return <section>{children}</section>
}
```

```jsx
// search-box.qx — anywhere below the panel
import { Filters } from './tokens.js'

export default function SearchBox() {
  const filters = inject(Filters)
  return <input bind:value={filters.query} />
}
```

`store.scoped(def)` creates an instance owned by the calling component: its effects (persistence)
are disposed with it.

## What is deliberately absent

No middleware, no undo/redo, no transactions beyond `load`'s `mutate`. These are recorded non-goals
(additions §4.3): a store is signals plus a naming convention, and staying small is the point.
