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

type Write = [target: any, key: PropertyKey, before: unknown, had: boolean, wrote?: unknown]

/** apply `draft` to `target` now, then `commit()`; undo the draft if it fails or contradicts it; take the server's values when it resolves */
export async function optimistic<T extends object, R>(target: T, draft: (d: T) => void, commit: () => Promise<R>): Promise<R> {
  const log: Write[] = []
  // (an array's first write records its length first: undone last, it drops what was appended)
  const note = (o: any, k: PropertyKey, v?: unknown) => (Array.isArray(o) && !log.some((w) => w[0] === o) && log.push([o, 'length', o.length, true, log]), log.push([o, k, o[k], k in o, v]))
  const wrap = (t: any): any =>
    new Proxy(t, {
      // (a method — an array's push — is called with this proxy as `this`: its writes come through here)
      // (a record or a list only: a Date's methods want the Date itself, D356)
      get: (o, k) => {
        const v = o[k]
        return v && (Array.isArray(v) || v.constructor == Object) ? wrap(v) : v
      },
      set: (o, k, v) => (note(o, k, v), (o[k] = v), true),
      deleteProperty: (o, k) => (note(o, k), delete o[k]),
    })
  // (the writes undone in reverse, at once; undone at most once. A field written again since — a
  // later draft's, the user's — is not this draft's to put back, D356)
  const undo = () => batch(() => log.reverse().forEach(([o, k, v, had, wrote]) => (wrote === log || o[k] === wrote) && (had ? (o[k] = v) : delete o[k])))
  // (a draft that throws half way, or a commit that throws as it is called, has failed: undone, D356)
  const r: any = await (async () => (batch(() => draft(wrap(target))), commit()))().catch((e) => {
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
