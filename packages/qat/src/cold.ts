// SPDX-License-Identifier: MIT
// `@qatjs/core/cold` (10b B3, D288 option B): cold signals for `store({ cold: true })`. The core is frozen
// and has no read hook, subscriber count or value release (B3's finding), and so is @qatjs/store. So
// the compiler routes a module whose `store({ … cold: true })` it sees to `coldStore` here: the
// same store (fields, derived, batched actions, persist, devtools), its state fields cold-capable
// signals built on the core's public `signal`.
//
// A field nothing has read for `cold.after` (default 60 s) is written to IndexedDB (a structured
// clone of its raw value) and released: only a WeakRef to it is kept. The signal is not written,
// so nothing bound to it changes. The next read restores it: synchronously while the browser still
// has the value (the WeakRef, the in-memory index), else from IndexedDB, asynchronously — the read
// returns a copy of the field's initial value and `pending(store)` is true until it is back, then
// whatever read it reruns (a write with `set()` meanwhile wins; one in place into the copy is lost). Elements still referenced elsewhere (a derived's filtered rows) are taken back
// as they are, so their identity and their later writes hold.
//
// Never cold: a value IndexedDB cannot clone (functions, DOM nodes), a `redact` field (its value
// never leaves the page), anything on a server or without IndexedDB. A wrapper cannot count
// subscribers, so "cold" is "no read for `cold.after`" (D288).
// (built apart: it shares no code with the core's split and must not move its bytes)
import { SIG, batch, computed, effect, report, signal, untrack } from '@qatjs/core'
import { deep, raw } from '@qatjs/core/deep'

const G = globalThis as any
/** this page's database (`qat-cold-<id>`): what a closed page left is deleted by the next one */
const page = 'qat-cold-' + Math.random().toString(36).slice(2)
let db: Promise<IDBDatabase> | null = null
let dbOf: unknown = null
const open = () =>
  (dbOf === G.indexedDB && db) ||
  ((dbOf = G.indexedDB),
  (db = new Promise((ok, fail) => {
    // (a database another open page holds is deleted once that page closes: the request waits)
    G.indexedDB.databases?.().then((all: { name: string }[]) => all.forEach((d) => d.name !== page && d.name.startsWith('qat-cold-') && G.indexedDB.deleteDatabase(d.name)), () => {})
    const r = G.indexedDB.open(page, 1)
    r.onupgradeneeded = () => r.result.createObjectStore('v')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })))
let stores = 0
const request = (mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest | void) =>
  open().then(
    (d) =>
      new Promise<any>((ok, fail) => {
        const r = run(d.transaction('v', mode).objectStore('v'))
        if (r) (r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))
        else ok(undefined)
      }),
  )

/** a cold-capable signal: the value in a closure, a core signal as its notifier only */
function field(key: string, initial: unknown, canCold: boolean, clock: { t: number }, pend: { n: number; s: any }) {
  const ver = signal(0)
  let n = 0
  let value: any = deep(initial)
  let seen = clock.t
  /** 0 hot, 1 cold (in IndexedDB, a WeakRef kept), 2 coming back from IndexedDB */
  let state = 0
  let ref: WeakRef<object> | null = null
  let parts: [string, WeakRef<object>][] | null = null
  let size = 0
  /** while it comes back: a copy of the initial value (writes into it are not kept, D288) */
  let stand: any = null
  const notify = () => ver.set(++n)
  const hot = () => {
    state = 0
    ref = parts = null
    request('readwrite', (s) => void s.delete(key)).catch(() => {})
  }
  const restore = () => {
    const live = ref?.deref()
    if (live) return (value = deep(live)), hot()
    if (state === 2) return
    state = 2
    stand = deep(structuredClone(raw(initial)))
    pend.s.set(++pend.n)
    request('readonly', (s) => s.get(key))
      .then((v) => {
        if (state !== 2) return
        // (elements still referenced elsewhere come back as they are: the same objects)
        // (each under its own name: they were kept by their place among the keys, which is a
        // list's index and no record's name — a record's part came back as `0`, beside the
        // stored copy of it under its name, D366)
        if (v && typeof v === 'object' && parts) for (const [k, w] of parts) w.deref() && (v[k] = w.deref())
        // (dev: what was written into the stand-in meanwhile is lost — said, not hidden)
        if (G.__qat_dev && JSON.stringify(raw(stand)) !== JSON.stringify(raw(initial))) console.warn(`@qatjs/core/cold: ${key} was written in place while it came back from IndexedDB; the write is lost (write it with set(), or after pending())`)
        value = deep(v)
        stand = null
        hot()
        batch(() => (notify(), pend.s.set(--pend.n)))
      }, report)
  }
  const f: any = () => {
    ver()
    seen = clock.t
    if (state) untrack(restore)
    return state === 2 ? stand : value
  }
  f.set = (v: unknown) => {
    v = deep(v)
    if (!state && Object.is(value, v)) return
    if (state === 2) batch(() => pend.s.set(--pend.n)), (stand = null)
    value = v
    if (state) hot()
    notify()
  }
  f.update = (fn: (v: any) => unknown) => f.set(fn(untrack(f)))
  // (its notifier's node: what tools see as the field — its subscribers are the field's)
  f[SIG] = (ver as any)[SIG]
  /** the value without a read (devtools: a cold field stays cold) */
  f.peek = () => (state ? undefined : value)
  /** (the sweep) cold, if unread for three sweeps (at least `after`) and clonable */
  f.sweep = () => {
    if (state || !canCold || clock.t - seen < 3 || !value || typeof value !== 'object') return
    const r = raw(value) as any
    let text: string
    try {
      text = JSON.stringify(r)
    } catch {
      return
    }
    request('readwrite', (s) => s.put(r, key)).then(() => {
      // (read or written while it was being written: it stays)
      if (state || clock.t - seen < 3 || raw(value) !== r) return
      ref = new WeakRef(r)
      parts = Object.keys(r).flatMap((k): [string, WeakRef<object>][] => (r[k] && typeof r[k] === 'object' ? [[k, new WeakRef(r[k])]] : []))
      size = text.length
      value = null
      state = 1
    }, () => {})
  }
  // (@qatjs/devtools: shown greyed with its size, without being read)
  Object.defineProperties(f, { cold: { get: () => state > 0 }, size: { get: () => (state ? size : 0) } })
  return f
}

/** a `store()` (the same definition) whose state fields may go cold: `store({ state, cold: true })` */
export function coldStore(def: any): any {
  const name = def.name ?? 'store'
  const view: any = {}
  // (the store itself holds its fields, defined: a function's own `name` is read-only — D307)
  const fields: any = () => view
  const add = (k: string, f: any, set?: (v: unknown) => void) => {
    Object.defineProperty(fields, k, { value: f, enumerable: true })
    Object.defineProperty(view, k, { get: f, set, enumerable: true })
  }
  const storage = def.persist === 'local' ? G.localStorage : def.persist === 'session' ? G.sessionStorage : def.persist
  const key = 'qat:' + name
  const saved = storage && JSON.parse(storage.getItem(key) || 'null')
  const opts = def.cold === true ? {} : def.cold || null
  const after = typeof opts?.after === 'number' ? opts.after : 60_000
  const on = !!opts && typeof G.indexedDB === 'object' && typeof WeakRef === 'function'
  const clock = { t: 0 }
  const pend = { n: 0, s: signal(0) }
  const cold: any[] = []
  const id = `${name}#${stores++}`
  for (const k in def.state) {
    const f = field(`${id}.${k}`, saved && k in saved ? saved[k] : def.state[k], on && !def.redact?.includes(k), clock, pend)
    cold.push(f)
    add(k, f, f.set)
  }
  for (const k in def.derived) add(k, computed(() => def.derived[k](view)))
  const snapshot = () => JSON.parse(JSON.stringify(Object.fromEntries(Object.keys(def.state).map((k) => [k, fields[k]()]))))
  // (@qatjs/store's devtools global; its name spelled in two, since `__QAT_…__` names are this package's unit flags)
  const tools = def.devtools && typeof window !== 'undefined' ? (G['__QAT_' + 'DEVTOOLS__'] ??= { log: [], stores: {} }) : null
  if (tools) tools.stores[name] = snapshot
  for (const k in def.actions) {
    const act = (...args: unknown[]) => {
      let r: any
      batch(() => (r = def.actions[k](view, ...args)))
      tools?.log.push({ store: name, action: k, args, state: snapshot() })
      r?.catch?.(report)
      return r
    }
    fields[k] = view[k] = act
  }
  if (storage) effect(() => storage.setItem(key, JSON.stringify(snapshot())))
  // the sweep: every half of `after` the clock advances; a field unread for three ticks goes cold
  if (on) {
    const sweep = () => {
      clock.t++
      for (const f of cold) f.sweep()
      setTimeout(sweep, after / 2)
    }
    setTimeout(sweep, after / 2)
  }
  fields[SIG] = true
  fields[PENDING] = pend.s
  return fields
}
coldStore.scoped = (def: any) => coldStore(def)

const PENDING = Symbol()

/**
 * Whether a cold store is bringing a field back from IndexedDB (reactive): its reads return the
 * field's initial value meanwhile.
 * @example {if (pending(cart))} <Spinner /> {/if}
 */
export const pending = (s: any): boolean => !!s?.[PENDING]?.()
