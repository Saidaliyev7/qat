// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/live` (Phase 12 B2, D313): a load the server keeps current. `load(fn, { live: true, key })`
 * in `.qx` compiles to `live(createLoad, fn, options)`: the load runs as any other, and the page's
 * one session with the app's server (`/__qat/live`, @qatjs/server/live) subscribes to its key. When
 * what the key names changes there, the server pushes the new value — at most once per 50 ms per
 * session — and it is the load's data, written as `mutate` writes it: only the nodes bound to it
 * change. The connection lost, `stale` is true; back, every live load fetches again as usual.
 * Server-Sent Events by default; `import '@qatjs/core/live/ws'` uses a WebSocket to the same path instead
 * (served by `@qatjs/sync-server`'s `attach(…, { live })`, beside @qatjs/core/sync's relay).
 * @example let stock = load(({ signal }) => fetch(`/api/stock/${id}`, { signal }).then((r) => r.json()), { live: true, key: ['stock', id] })
 */
// (built apart: it shares no code with the core's split and must not move its bytes)
import { effect, signal } from '@qatjs/core'

type Live = { reload(): void; mutate(fn: (d: unknown) => unknown): unknown }
const G: any = globalThis
/** true while the page has no session with the server: its live loads show what they last had */
export const stale = signal(false)
/** each key the page subscribes to (as JSON: the server answers with the same text), and its loads */
const subs = new Map<string, Set<Live>>()
let s: any, id: string, q: unknown
/** the session's keys, sent once the current burst of changes is over */
const send = () =>
  (q ||= (setTimeout(() => {
    q = 0
    const keys = JSON.stringify([...subs.keys()])
    // (once the server named the session: a socket is open by then)
    id && (s.send ? s.send(keys) : fetch('/__qat/live?s=' + id, { method: 'POST', body: keys }))
  }), 1))
const open = () => {
  // (Server-Sent Events, which reconnect by themselves; or a WebSocket, `@qatjs/core/live/ws`)
  s = G.__qat_live_ws?.(open) ?? new EventSource('/__qat/live')
  s.onmessage = (e: { data: string }) => {
    const m = JSON.parse(e.data)
    if (m.s) {
      id = m.s
      // (back after a loss: what each load shows may be old — fetched again, as any load is)
      if (stale()) subs.forEach((ls) => ls.forEach((l) => l.reload()))
      stale.set(false)
      send()
    } else for (const [k, v] of m) subs.get(k)?.forEach((l) => l.mutate(() => v))
  }
  s.onerror = () => stale.set(true)
}

/**
 * A live load: `create(fn, options)` (@qatjs/load's `createLoad`), subscribed to `options.key` while it
 * is in use; a key that changes moves the subscription.
 */
export function live<L extends Live>(create: (fn: any, o: any) => L, fn: unknown, o: { key?: unknown }): L {
  const l = create(fn, o)
  G.document &&
    effect(() => {
      let k = o.key
      while (typeof k == 'function') k = k()
      const key = JSON.stringify(k)
      // (what follows reads no signal: the key is all the effect tracks; the session opened first —
      // a page that cannot open one, no EventSource there, throws before the load is held: 14 C)
      s || open()
      ;(subs.get(key) ?? subs.set(key, new Set()).get(key)!).add(l)
      send()
      return () => {
        const set = subs.get(key)!
        set.delete(l)
        set.size || subs.delete(key)
        send()
      }
    })
  return l
}
