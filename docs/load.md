# Loading data: `load`

`load(fn, options?)` runs an async function for a component and gives you its state as values:

```jsx
// user.qx
export default function User({ id }) {
  let user = load(({ signal }) => fetch(`/api/users/${id}`, { signal }).then((r) => r.json()))
  return (
    <section>
      {if (user.loading)}<p>Loading…</p>
      {else if (user.error)}<p>Could not load: {String(user.error)}</p>
      {else}<h1>{user.data.name}</h1>
      {/if}
    </section>
  )
}
```

- `user.loading`, `user.data`, `user.error` are reactive values; an error is a value, not a throw.
- **It refetches** when anything `fn` read changes (here the `id` prop), and the superseded request
  is aborted through `signal`. It is aborted too when the component goes away.
- Inside `fn`, signals read as values, exactly as in `derived` and `effect`: `state`, props, and
  imported signals such as `const page = query('page', 1)` (`${page}` is the number). Reads after
  an `await` are not tracked.
- `user.reload()` fetches again now (see below).

## Reloading: `reload()`

```jsx
// orders.qx
export default function Orders() {
  let orders = load(() => fetch('/api/orders').then((r) => r.json()))
  return (
    <section>
      <button on:click={() => orders.reload()} disabled={orders.loading}>Refresh</button>
      <button on:click={() => orders.reload({ clear: true })}>Start over</button>
      {if (orders.loading)}<p>Refreshing…</p>{/if}
      <p>{orders.data?.length ?? 0} orders</p>
    </section>
  )
}
```

`loading` is true for the whole of a `reload()` (retries included), and `pending()` counts it.
The previous `data` stays visible until the new result arrives; `reload({ clear: true })` clears
it at the start instead. A refetch because something `fn` read changed sets `loading` only while
there is no data yet.

## Shared data: `key`

With a `key`, every `load` of an equal key (compared structurally: `['user', { id: 1 }]` equals
`['user', { id: 1 }]`) shares one cache entry — one request, the same data everywhere.

The key is reactive, like `fn`: state, props and imported signals in it are read as values. When
the `id` prop below changes, the load moves to the entry of `['reviews', <new id>]` and fetches
once (aborting the request for the old id); the old entry keeps its data, and every
`<ReviewCount>` showing the same product shares one request:

```jsx
// review-count.qx
export default function ReviewCount({ id }) {
  let reviews = load(() => fetch(`/api/products/${id}/reviews`).then((r) => r.json()), { key: ['reviews', id] })
  return <span>{reviews.data?.length ?? 0} reviews</span>
}
```

| option | default | meaning |
|---|---|---|
| `key` | none | share a cache entry; read reactively, written as a value (`['reviews', id]`) or a function (`() => [...]`) |
| `stale` | `0` | ms during which cached data is reused without a request; after that it is shown while it revalidates |
| `dedupe` | `true` | loads of the same key share an in-flight request |
| `retry` | `0` | retries after a failure: a count (300 ms × 2ⁿ backoff), or `{ count, delay }` (delay × 2ⁿ) |
| `refetch` | none | refetch every `ms`, paused while the document is hidden |
| `refetchOnFocus` | `false` | refetch when the window regains focus |
| `cache` | none | on a server-rendered route: `'static'`, a duration (`'5m'`) or `'user'` — see [server rendering](server.md) |
| `then` | none | `'user'`: render the `cache` value on the server, then load the user's own in the browser |
| `stream` | deferred | `'critical'`: the server waits for it before sending the page |

A shared request is aborted only when its last subscriber is gone.

`stale` also reaches the service worker of a [`qat compress --pwa`](compress.md#offline-and-installable---pwa)
build, which keeps each load's GET response. If you pass `signal` to `fetch`, as above, a reload
within `stale` is answered from the worker's cache, and offline the last response is the answer.
(`signal.qatStale` carries the value. Without `--pwa` nothing reads it.)

## Optimistic updates: `mutate`

```jsx
// reviews.qx
export default function Reviews({ id }) {
  let reviews = load(() => api.reviews(id), { key: ['reviews', id] })
  const post = (text) => reviews.mutate((list) => [...(list ?? []), { text }], api.addReview(id, text))
  return <button on:click={() => post('Great')}>Post a review ({reviews.data?.length ?? 0})</button>
}
```

`mutate(fn)` shows `fn(data)` at once, to every load of the key. With a second argument (a promise
or a function returning one), a rejection rolls back to the previous data and sets `error`; a
resolved value other than `undefined` becomes the data.

## One spinner per page: `pending()`

```jsx
// dashboard.qx
import { pending } from '@qat/load'

export default function Dashboard() {
  const busy = pending() // before the loads below it
  let stats = load(() => api.stats())
  let feed = load(() => api.feed())
  return <main>{if (busy)}<div class="spinner" />{/if}<p>{stats.data?.users} users</p></main>
}
```

`pending()` is true while any `load` in the component's subtree — this component and everything it
renders, nested `pending()` scopes included — is loading. A load that goes away stops counting.

## From plain code

```js
import { invalidate, prefetch } from '@qat/load'

await prefetch(['reviews', '3'], () => api.reviews('3')) // fill the cache ahead of use
invalidate(['reviews', '3']) // mark stale and refetch for every live load of the key
```

## The cache is per root

The cache is global by default. `provide(LoadCache, createCache())` (from `@qat/load`) gives a tree
its own. The server renderer does this for every request, so one user's data never reaches another
(see [server rendering](server.md)).
