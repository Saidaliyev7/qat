// SPDX-License-Identifier: MIT
// `@qatjs/load/optimistic` (Phase 11a A3, D295): a change shown at once, and undone if the server
// says no. `draft` writes to a deep store (a `state`, a store field, a load's data) through a proxy
// that records each write's inverse; `commit` sends it. A rejection undoes exactly those writes, in
// reverse (others made meanwhile stay). A response that contradicts a value the draft wrote is a
// conflict: undone, and the server's values put in their place (the server wins). Otherwise the
// server's values are taken (reconciled).
//   await optimistic(order, (o) => (o.status = 'paid'), () => api.orders.update({ id: order.id, status: 'paid' }))
// (built apart: it shares nothing with @qatjs/load's core and must not move its bytes)
import { batch } from '@qatjs/core'

type Write = [target: any, key: PropertyKey, before: unknown, had: boolean]

/** apply `draft` to `target` now, then `commit()`; undo the draft if it fails or contradicts it; take the server's values when it resolves */
export async function optimistic<T extends object, R>(target: T, draft: (d: T) => void, commit: () => Promise<R>): Promise<R> {
  const log: Write[] = []
  // (an array's first write records its length first: undone last, it drops what was appended)
  const note = (o: any, k: PropertyKey) => (Array.isArray(o) && !log.some((w) => w[0] === o) && log.push([o, 'length', o.length, true]), log.push([o, k, o[k], k in o]))
  const wrap = (t: any): any =>
    new Proxy(t, {
      // (a method — an array's push — is called with this proxy as `this`: its writes come through here)
      get: (o, k) => {
        const v = o[k]
        return v && typeof v == 'object' ? wrap(v) : v
      },
      set: (o, k, v) => (note(o, k), (o[k] = v), true),
      deleteProperty: (o, k) => (note(o, k), delete o[k]),
    })
  batch(() => draft(wrap(target)))
  // (the writes undone in reverse, at once; undone at most once)
  const undo = () => batch(() => log.reverse().forEach(([o, k, v, had]) => (had ? (o[k] = v) : delete o[k])))
  const r: any = await commit().catch((e) => {
    undo()
    throw e
  })
  if (r?.constructor === Object) {
    // (a top-level field the draft wrote, answered otherwise: a conflict — undone, the server wins)
    if (log.some(([o, k]) => o === target && k in r && r[k] !== (target as any)[k])) undo()
    Object.assign(target, r)
  }
  return r
}
