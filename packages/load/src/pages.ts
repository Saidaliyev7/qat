// SPDX-License-Identifier: MIT
// `@qatjs/load/pages` (Phase 11a A3, D295): a paged or endless list. `fetch(cursor)` answers
// `{ items, next?, prev? }`; the first page is an ordinary load (cached by `key`, rendered on a
// server, resumed), the pages after it — and before it, with `prev` — are added to `items`, a deep
// store, so a page is element changes, not a new list (a virtual window, a delta-mode chain over it,
// redo only what is new). `prev()` loads the page before the first, when the first had a `prev`.
// A virtual window asks for the next page when it nears the end, one line:
//   effect(() => v.last > orders.items.length - 20 && orders.next())
// A later page's failure rejects its `next()`/`prev()`; `error()` is the first page's.
//   let orders = pages(['orders', q], (cursor, { signal }) => api.orders.list({ cursor, q, signal }))   (a third argument: the first page's cursor)
//   const v = virtual(orders.items, { size: 48 })
import { effect, signal, untrack } from '@qatjs/core'
import { deep } from '@qatjs/core/deep'
import { createLoad, keyOf } from '@qatjs/load'

export interface Page<T, C> {
  items: T[]
  next?: C | null
  prev?: C | null
}

/** a cursor there is: not null, and not the empty text some servers end a list with (D356: asked with it, they answered the first page again) */
const has = (cursor: unknown) => cursor != null && cursor !== ''

export function pages<T, C = unknown>(key: unknown, fetch: (cursor: C | undefined, ctx: { signal?: AbortSignal }) => Promise<Page<T, C>>, from?: C) {
  // (the key as the load last read it: a first page is the list's only once the load is at the
  // list's key. Whichever of the two — the load, the list below — follows the key first is the
  // signals' business: when it was the list, as beside anything else that reads the key and the
  // list, it took the page the load still held, the key before's, for the new key's — its items,
  // and its cursors, with which next() then asked the new key, D370)
  let seen: string | undefined
  const of = () => {
    let k: any = key
    while (typeof k == 'function') k = k()
    return k
  }
  const first = createLoad((ctx) => fetch(from, ctx), {
    key: () => {
      const k = of()
      seen = keyOf(k)
      return k
    },
  })
  const items = deep([] as T[])
  // (the cursors before the first page and after the last, [prev, next]; while a page loads, `busy`)
  const at = signal<(C | null | undefined)[]>([])
  const busy = signal(false)
  // (a new first page — a new key, a reload — starts the list again)
  // (a new key, and the cursors are the list's before it: let go at once, so a page of that list
  // that comes while the new first page is on its way is dropped, and none is asked of the new key
  // with the old cursor, D368. By the key, not by the load being on its way: a reload that failed
  // left the list it showed with no cursor, and no page after it could be asked, D369)
  let id: string | undefined
  let last: unknown
  effect(() => {
    const n = keyOf(of())
    const p = first.data()
    untrack(() => {
      if (n !== id) (id = n), (last = 0), at.set([])
      if (p && p !== last && n === seen) (last = p), (items.length = 0), items.push(...p.items), at.set([p.prev, p.next])
    })
  })
  /** the page after (1) or before (0); a failure rejects the call (the first page's is `error()`) */
  const more = async (d: 0 | 1) => {
    const a = at()
    if (!has(a[d]) || busy()) return
    busy.set(true)
    // (a later page has no signal: it is the user's to stop, not a key's; `busy` until its items and
    // cursor are in, so a follower woken by it never asks for the same page twice. A page that comes
    // after a new first page — a new key, a reload — belongs to the list before it: dropped)
    try {
      const p = await fetch(a[d] as C, {})
      if (at() != a) return
      items[d ? 'push' : 'unshift'](...p.items)
      const x = [...a]
      x[d] = p[d ? 'next' : 'prev']
      at.set(x)
    } finally {
      busy.set(false)
    }
  }
  // (the first page's load — its `error`, `reload`, its `data` the first page itself — and the list)
  return {
    ...first,
    items,
    loading: () => first.loading() || busy(),
    hasNext: () => has(at()[1]),
    next: () => more(1),
    prev: () => more(0),
  }
}
