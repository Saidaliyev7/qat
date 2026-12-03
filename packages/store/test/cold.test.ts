// 10b B3, D288 (option B): `@qatjs/core/cold`'s `coldStore`, what `store({ … cold: true })` compiles to. A
// field nothing reads for `cold.after` goes to IndexedDB and is released (a WeakRef kept); its
// next read restores it — at once while the browser still has it, else from IndexedDB with
// `pending`. The rest is @qatjs/store's behavior, unchanged. IndexedDB here is a minimal in-memory
// one (structured clones, asynchronous requests); a WeakRef the GC cleared is a stub's choice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effect, root } from '@qatjs/core'
import { coldStore, pending } from '@qatjs/core/cold'
import { store } from '../src/index'

/** an IndexedDB of one object store per database, enough for @qatjs/core/cold */
function fakeIndexedDB() {
  const dbs = new Map<string, Map<string, unknown>>()
  const req = (run: () => unknown) => {
    const r: any = {}
    queueMicrotask(() => {
      try {
        r.result = run()
        r.onsuccess?.()
      } catch (e) {
        r.error = e
        r.onerror?.()
      }
    })
    return r
  }
  return {
    dbs,
    open(name: string) {
      const r: any = {}
      queueMicrotask(() => {
        const fresh = !dbs.has(name)
        if (fresh) dbs.set(name, new Map())
        const data = dbs.get(name)!
        r.result = {
          createObjectStore: () => {},
          transaction: () => ({ objectStore: () => ({ put: (v: unknown, k: string) => (data.set(k, structuredClone(v)), req(() => k)), get: (k: string) => req(() => structuredClone(data.get(k))), delete: (k: string) => req(() => data.delete(k)) }) }),
        }
        if (fresh) r.onupgradeneeded?.()
        r.onsuccess?.()
      })
      return r
    },
    databases: () => Promise.resolve([...dbs.keys()].map((name) => ({ name }))),
    deleteDatabase: (name: string) => dbs.delete(name),
  }
}
const G = globalThis as any
const RealWeakRef = WeakRef
/** what the GC has cleared: a stub's choice */
let collected: (x: object) => boolean = () => false
let idb: ReturnType<typeof fakeIndexedDB>
const rows = () => Array.from({ length: 50 }, (_, i) => ({ id: i, name: 'row ' + i, qty: i % 3 }))
const AFTER = 1000
/** three sweeps (each after/2): what was not read goes cold, and IndexedDB has answered */
const idle = async () => {
  for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(AFTER / 2)
}

beforeEach(() => {
  vi.useFakeTimers()
  idb = fakeIndexedDB()
  G.indexedDB = idb
  collected = () => false
  G.WeakRef = class<T extends object> {
    #t: T
    constructor(t: T) {
      this.#t = t
    }
    deref() {
      return collected(this.#t) ? undefined : this.#t
    }
  }
})
afterEach(() => {
  vi.useRealTimers()
  delete G.indexedDB
  G.WeakRef = RealWeakRef
})

const make = (extra = {}) =>
  coldStore({
    name: 'report',
    state: { rows: rows(), title: 'Orders', meta: { at: 1 } },
    // (the definition is not written by a stand-in: checked after each test)
    derived: { open: (s: any) => s.rows.filter((r: any) => r.qty > 0) },
    actions: { add: (s: any, r: any) => s.rows.push(r) },
    cold: { after: AFTER },
    ...extra,
  })

describe('@qatjs/core/cold: coldStore', () => {
  it('is a store: fields, derived, batched actions, scoped — as @qatjs/store does them', () => {
    const def = () => ({ state: { n: 1, list: [1, 2] }, derived: { total: (s: any) => s.list.length + s.n }, actions: { bump: (s: any) => ((s.n += 1), s.list.push(s.n)) } })
    const a: any = store(def())
    const b: any = coldStore(def())
    for (const s of [a, b]) s.bump(), s.n.set(5), s.list.update((l: number[]) => [...l, 9])
    expect([b.n(), [...b.list()], b.total(), Object.keys(b())]).toEqual([a.n(), [...a.list()], a.total(), Object.keys(a())])
    expect(typeof coldStore.scoped).toBe('function')
  })
  it('a field nothing reads for `after` goes cold (IndexedDB, released); its next read brings it back at once while the browser has it', async () => {
    const s = make()
    const before = s.rows()
    await idle()
    expect(s.rows.cold).toBe(true)
    expect(s.rows.size).toBeGreaterThan(500)
    expect([...idb.dbs.values()][0].size).toBe(2) // (rows and meta; a string is never cold)
    expect(s.title.cold).toBe(false)
    // (what tools see: its subscribers' node, and the value without a read — it stays cold)
    expect(typeof s.rows[Symbol.for('qat')]).toBe('object')
    expect([s.rows.peek(), s.rows.cold]).toEqual([undefined, true])
    expect(s.rows()).toBe(before)
    expect(s.rows.cold).toBe(false)
  })
  it('a field read meanwhile stays hot', async () => {
    const s = make()
    for (let i = 0; i < 6; i++) s.rows(), await vi.advanceTimersByTimeAsync(AFTER / 2)
    expect(s.rows.cold).toBe(false)
  })
  it('collected: the read returns the initial value, pending() is true, and the field comes back from IndexedDB; what read it reruns', async () => {
    const s = make()
    const seen: number[] = []
    root(() => effect(() => seen.push(s.rows().length)))
    s.rows.set(rows().slice(0, 7))
    await idle()
    expect(s.rows.cold).toBe(true)
    collected = (x) => Array.isArray(x)
    // (meanwhile: a copy of the initial value — not the definition's own array)
    expect(s.rows().length).toBe(50)
    expect(pending(s)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(pending(s)).toBe(false)
    expect(s.rows().length).toBe(7)
    expect(seen.at(-1)).toBe(7)
    // (a set() while it comes back wins over the restore)
    await idle()
    s.rows()
    s.rows.set(rows().slice(0, 2))
    await vi.advanceTimersByTimeAsync(0)
    expect([s.rows().length, pending(s)]).toEqual([2, false])
  })
  it('collected: rows still referenced elsewhere (a derived’s) come back as the same objects, with what was written to them while cold', async () => {
    const s = make()
    const open = s.open()
    await idle()
    expect(s.rows.cold).toBe(true)
    open[0].qty = 7 // (through a reference the store's derived holds)
    collected = (x) => Array.isArray(x)
    s.rows()
    expect(pending(s)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(pending(s)).toBe(false)
    const back = s.rows()
    expect(back.find((r: any) => r.id === open[0].id)).toBe(open[0])
    expect(back.find((r: any) => r.id === open[0].id).qty).toBe(7)
  })
  it('collected: a record’s part still referenced elsewhere comes back under its own name (D366)', async () => {
    const s = coldStore({ name: 'profile', state: { profile: { settings: { theme: 'dark' }, name: 'Ada' } }, cold: { after: AFTER } })
    const settings = s.profile().settings
    await idle()
    expect(s.profile.cold).toBe(true)
    settings.theme = 'blue' // (through the reference something else holds)
    collected = (x: any) => 'settings' in x
    s.profile()
    await vi.advanceTimersByTimeAsync(0)
    // (it was { '0': { theme: 'blue' }, settings: { theme: 'dark' }, name: 'Ada' }: kept by its place among the keys)
    expect(JSON.parse(JSON.stringify(s.profile()))).toEqual({ settings: { theme: 'blue' }, name: 'Ada' })
    expect(s.profile().settings).toBe(settings)
  })
  it('release writes nothing: what is bound to the field does not rerun', async () => {
    const s = make()
    let runs = 0
    root(() => effect(() => (s.meta().at, runs++)))
    await idle()
    expect(s.meta.cold).toBe(true)
    expect(runs).toBe(1)
  })
  it('a write while cold: the field is hot with the new value, its IndexedDB entry gone', async () => {
    const s = make()
    await idle()
    s.meta.set({ at: 2 })
    expect(s.meta.cold).toBe(false)
    expect(s.meta().at).toBe(2)
    await vi.advanceTimersByTimeAsync(0)
    expect([...[...idb.dbs.values()][0].keys()].some((k) => k.endsWith('.meta'))).toBe(false)
  })
  it('never cold: a value IndexedDB cannot clone, a redact field, no IndexedDB, no `cold`', async () => {
    const a = make({ state: { fn: { run: () => 1 }, secret: { pin: 1 } }, redact: ['secret'] })
    await idle()
    expect([a.fn.cold, a.secret.cold]).toEqual([false, false])
    delete G.indexedDB
    const b = make()
    const c = make({ cold: undefined })
    await idle()
    expect([b.rows.cold, c.rows.cold]).toEqual([false, false])
  })
})
