// SPDX-License-Identifier: MIT
// `@qatjs/load/optimistic` (Phase 11a A3, D295): a change shown at once, and undone if the server
// says no. `draft` writes to a deep store (a `state`, a store field, a load's data) through a proxy
// that records each write's inverse; `commit` sends it. A rejection undoes exactly those writes, in
// reverse (others made meanwhile stay: also what another draft appended to the same array). A response that contradicts a value the draft wrote is a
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
  const note = (o: any, k: PropertyKey) => (Array.isArray(o) && !log.some((w) => w[0] === o) && log.push([o, 'length', o.length, true, log]), log.push([o, k, o[k], k in o, undefined]))
  const wrap = (t: any): any =>
    new Proxy(t, {
      // (a method — an array's push — is called with this proxy as `this`: its writes come through here)
      // (a record or a list only: a Date's methods want the Date itself, D356)
      get: (o, k) => {
        const v = o[k]
        return v && (Array.isArray(v) || v.constructor == Object) ? wrap(v) : v
      },
      // (what was written is noted as the target gives it back: a deep store gives a record back
      // as its own reactive one, never the one written — and an undo that looks for it finds that)
      set: (o, k, v) => {
        const w = log[note(o, k) - 1]
        o[k] = v
        w[4] = o[k]
        return true
      },
      deleteProperty: (o, k) => (note(o, k), delete o[k]),
    })
  // (the writes undone in reverse, at once; undone at most once. A field written again since — a
  // later draft's, the user's — is not this draft's to put back, D356)
  // (what the draft appended to an array is taken out of it, wherever it is by then, and what
  // another appended after it moves down: the array's length was put back instead, and with it
  // went everything appended since — a later draft's rows, the server had them, D364. A value
  // that is no object is found only where the draft put it: another such value is not told from it)
  const undo = () =>
    batch(() =>
      log.reverse().forEach(([o, k, v, had, wrote]) => {
        // (the length the draft found: past it, only what is left empty at the end is cut)
        if (wrote === log) while (o.length > (v as number) && !(o.length - 1 in o)) o.length--
        else if (had || !Array.isArray(o) || !/^\d+$/.test(k as string)) o[k] === wrote && (had ? (o[k] = v) : delete o[k])
        else {
          const i = o[k as any] === wrote ? +(k as string) : wrote && typeof wrote == 'object' ? o.indexOf(wrote) : -1
          i < 0 || o.splice(i, 1)
        }
      }),
    )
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
