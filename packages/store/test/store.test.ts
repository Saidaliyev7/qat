// @vitest-environment happy-dom
import { effect, inject, onError, provide, root, u } from '@qatjs/core'
import '@qatjs/core/deep/collections'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dispose, hydrate, store } from '../src'

afterEach(() => {
  localStorage.clear()
  delete (window as any).__QAT_DEVTOOLS__
})

const cartDef = () => ({
  name: 'cart',
  state: { items: [] as { sku: string; qty: number }[], coupon: '' },
  derived: { count: (s: { items: { qty: number }[] }) => s.items.reduce((n, i) => n + i.qty, 0) },
  actions: {
    add(s: { items: { sku: string; qty: number }[] }, sku: string) {
      const line = s.items.find((i) => i.sku === sku)
      if (line) line.qty++
      else s.items.push({ sku, qty: 1 })
    },
    clear(s: { items: unknown[]; coupon: string }) {
      s.items = []
      s.coupon = ''
    },
  },
})

describe('store()', () => {
  it('fields are signals, derived are computeds, actions mutate the state view', () => {
    const cart = store(cartDef())
    cart.add('a')
    cart.add('a')
    cart.add('b')
    expect(cart.count()).toBe(3)
    expect(cart.items().map((i) => i.sku)).toEqual(['a', 'b'])
    cart.coupon.set('X')
    expect(cart.coupon()).toBe('X')
  })
  it('taking it apart yields the underlying signals', () => {
    const cart = store(cartDef())
    const { items, count } = cart
    cart.add('a')
    expect([items().length, count()]).toEqual([1, 1])
  })
  it('deep: nested writes notify; objects written later are proxied too', () => {
    const cart = store(cartDef())
    const seen: number[] = []
    root(() => effect(() => void seen.push(cart.count())))
    cart.add('a')
    cart.add('a') // nested qty++ through the proxy
    cart.items.set([{ sku: 'z', qty: 5 }])
    cart.items()[0].qty = 6 // proxied after set()
    expect(seen).toEqual([0, 1, 2, 5, 6])
  })
  it('actions are batched: observers run once per action', () => {
    const cart = store(cartDef())
    cart.add('a')
    cart.coupon.set('C')
    let runs = 0
    root(() => effect(() => void (runs++, cart.items(), cart.coupon())))
    runs = 0
    cart.clear()
    expect(runs).toBe(1)
  })
  it('in .qx it reads like a signal: u(store) is a live view (values, writes, actions)', () => {
    const cart = store(cartDef())
    const view = u(cart) as any
    view.add('a')
    expect(view.count).toBe(1)
    view.coupon = 'Q'
    expect(cart.coupon()).toBe('Q')
    expect(Object.keys(view)).toContain('items')
  })
  it('persist: hydrates on creation and saves on change', () => {
    const a = store({ ...cartDef(), persist: 'local' })
    a.add('p')
    expect(JSON.parse(localStorage.getItem('qat:cart')!).items).toEqual([{ sku: 'p', qty: 1 }])
    const b = store({ ...cartDef(), persist: 'local' })
    expect(b.count()).toBe(1)
  })
  it('persist: any Storage-shaped adapter', () => {
    const data = new Map<string, string>()
    const adapter = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
    const s = store({ name: 'prefs', state: { theme: 'light' }, persist: adapter })
    s.theme.set('dark')
    expect(JSON.parse(data.get('qat:prefs')!)).toEqual({ theme: 'dark' })
  })
  it('devtools: an action log with snapshots', () => {
    const cart = store({ ...cartDef(), devtools: true })
    cart.add('d')
    const tools = (window as any).__QAT_DEVTOOLS__
    expect(tools.log).toEqual([{ store: 'cart', action: 'add', args: ['d'], state: { items: [{ sku: 'd', qty: 1 }], coupon: '' } }])
    expect(tools.stores.cart()).toEqual({ items: [{ sku: 'd', qty: 1 }], coupon: '' })
  })
  it('async actions are ordinary async functions', async () => {
    const s = store({ state: { n: 0 }, actions: { async later(st: { n: number }) { await Promise.resolve(); st.n = 5 } } })
    await s.later()
    expect(s.n()).toBe(5)
  })
  it('store.scoped: one instance per owner tree via provide/inject, disposed with it', () => {
    const Cart = Symbol('cart')
    const trees = [1, 2].map(() =>
      root((dispose) => {
        provide(Cart, store.scoped({ ...cartDef(), persist: 'session' }))
        return { cart: inject<ReturnType<typeof store>>(Cart) as any, dispose }
      }),
    )
    trees[0].cart.add('x')
    expect([trees[0].cart.count(), trees[1].cart.count()]).toEqual([1, 0])
    trees[0].dispose()
    trees[0].cart.add('y') // its persist effect is gone with the tree
    expect(JSON.parse(sessionStorage.getItem('qat:cart')!).items).toEqual([{ sku: 'x', qty: 1 }]) // no 'y'
  })
})

describe('async actions', () => {
  it('a rejected async action goes to onError; the caller can still catch it', async () => {
    const seen: unknown[] = []
    onError((e) => seen.push((e as Error).message))
    // (onError, then console.error by design: captured, the log stays clean)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const s = store({ state: { n: 0 }, actions: { async save() { await 0; throw new Error('save failed') } } })
      await expect(s.save()).rejects.toThrow('save failed')
      expect(seen).toEqual(['save failed'])
      expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: 'save failed' }))
    } finally {
      log.mockRestore()
      onError(undefined as any)
    }
  })
})

// D307 (Phase 12 A): a store is a function (it reads its view), and a function's own `name` and
// `length` are read-only — a state field of that name could not be set on it. The fields are
// defined on the store now, not assigned.
describe('a state field named as a function’s own property', () => {
  it('`name` and `length` read, write, persist and show in the view', () => {
    const saved = new Map<string, string>()
    const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) }
    const s: any = store({ name: 'who', state: { name: 'Ada', length: 3 }, persist: storage as any })
    expect([s.name(), s.length(), s().name, s().length]).toEqual(['Ada', 3, 'Ada', 3])
    s.name.set('Grace')
    s().length = 5
    expect([s.name(), s.length()]).toEqual(['Grace', 5])
    expect(JSON.parse(saved.get('qat:who')!)).toEqual({ name: 'Grace', length: 5 })
  })
})

describe('persist: what was saved', () => {
  it('a saved state that does not parse is ignored: the store starts from its state and saves over it', () => {
    localStorage.setItem('qat:broken', '{"n": 1')
    const s = store({ name: 'broken', state: { n: 5 }, persist: 'local' })
    expect(s.n()).toBe(5)
    s.n.set(6)
    expect(JSON.parse(localStorage.getItem('qat:broken')!)).toEqual({ n: 6 })
  })
  it('session and an adapter are found as before', () => {
    sessionStorage.setItem('qat:sess', '{"n": 2}')
    expect(store({ name: 'sess', state: { n: 0 }, persist: 'session' }).n()).toBe(2)
    const kept: Record<string, string> = { 'qat:mine': '{"n": 3}' }
    const mine = store({ name: 'mine', state: { n: 0 }, persist: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => void (kept[k] = v) } })
    expect(mine.n()).toBe(3)
    sessionStorage.clear()
  })
})

describe('persist: what is kept is not the app’s to trust (D355)', () => {
  const def = (name: string) => ({ name, state: { n: 0, items: [] as number[], nested: { a: 1 }, when: null as unknown }, actions: { inc(s: { n: number }) { s.n++ }, add(s: { items: number[] }, x: number) { s.items.push(x) } }, persist: 'local' as const })
  it('a kept value that is no record — a text, a number — starts the store from its state (it threw as the store was made: the app did not start)', () => {
    for (const text of ['"hi"', '5', 'true', '[1,2]', 'null', '{oops']) {
      localStorage.setItem('qat:odd', text)
      const s: any = store(def('odd'))
      s.inc()
      expect([s.n(), s.items()], text).toEqual([1, []])
    }
  })
  it('a kept field of another kind than the state’s — an older version’s — is not taken: the action that pushes to a list still has a list', () => {
    localStorage.setItem('qat:drift', JSON.stringify({ n: 'many', items: { 0: 1 }, nested: [1], when: 'kept' }))
    const s: any = store(def('drift'))
    s.inc()
    s.add(7)
    // (a field whose state is null has no kind to hold it to: it takes what was kept)
    expect([s.n(), s.items(), s.nested(), s.when()]).toEqual([1, [7], { a: 1 }, 'kept'])
    // (the same kinds are taken as they were — and null, which any field may have been set to)
    localStorage.setItem('qat:same', JSON.stringify({ n: 4, items: [1], nested: null }))
    const t: any = store(def('same'))
    expect([t.n(), t.items(), t.nested()]).toEqual([4, [1], null])
  })
  it('a browser that refuses storage — reading `localStorage` itself throws there — has a store that works and keeps nothing', () => {
    const d = Object.getOwnPropertyDescriptor(window, 'localStorage')!
    const g = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    const refuse = { configurable: true, get() { throw new DOMException('The operation is insecure', 'SecurityError') } }
    Object.defineProperty(window, 'localStorage', refuse)
    Object.defineProperty(globalThis, 'localStorage', refuse)
    try {
      const s: any = store(def('refused'))
      s.inc()
      expect(s.n()).toBe(1)
    } finally {
      Object.defineProperty(window, 'localStorage', d)
      g ? Object.defineProperty(globalThis, 'localStorage', g) : delete (globalThis as any).localStorage
    }
  })
})

describe('persist: a Date, a full storage, another tab (D357)', () => {
  it('a Date that was kept is a Date when it is read — at the top it was not taken at all (a text where a Date is), below it it was a text', () => {
    const def = () => ({ name: 'dated', state: { at: new Date(0), order: { placed: null as Date | null, notes: ['x'] } }, actions: { place(s: any, d: Date) { s.at = d; s.order.placed = d } }, persist: 'local' as const })
    const a: any = store(def())
    const when = new Date(Date.UTC(2026, 10, 28, 9))
    a.place(when)
    const b: any = store(def())
    expect([b.at() instanceof Date, b.at().getTime(), b.order().placed instanceof Date, b.order().placed.getUTCFullYear(), [...b.order().notes]]).toEqual([true, when.getTime(), true, 2026, ['x']])
    // (a text that only looks like a date stays a text)
    const t: any = store({ name: 'text', state: { iso: '' }, actions: { set(s: any, v: string) { s.iso = v } }, persist: 'local' })
    t.set('2026-11-28T09:00:00.000Z')
    expect((store({ name: 'text', state: { iso: '' }, persist: 'local' }) as any).iso()).toBe('2026-11-28T09:00:00.000Z')
  })
  it('a storage that is full does not stop the store: every write reported a QuotaExceededError', () => {
    const errors: unknown[] = []
    onError((e) => errors.push(e))
    const full = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError') } }
    const s: any = store({ name: 'full', state: { n: 0 }, actions: { inc(st: any) { st.n++ } }, persist: full })
    s.inc()
    s.inc()
    onError((e) => console.error(e))
    expect([s.n(), errors]).toEqual([2, []])
  })
  it('persist: "local" follows another tab’s write — the tab that wrote next put back what it had, and the other’s change was gone', () => {
    const def = () => ({ name: 'tabs', state: { items: [] as string[], n: 0 }, actions: { add(s: any, x: string) { s.items.push(x) } }, persist: 'local' as const })
    const here: any = store(def())
    const seen: number[] = []
    root(() => effect(() => void seen.push(here.items().length)))
    // (the other tab's write, as the browser tells this one)
    const other = JSON.stringify({ items: ['from the other tab'], n: 5 })
    localStorage.setItem('qat:tabs', other)
    window.dispatchEvent(new StorageEvent('storage', { key: 'qat:tabs', newValue: other, storageArea: localStorage }))
    expect([[...here.items()], here.n(), seen]).toEqual([['from the other tab'], 5, [0, 1]])
    here.add('mine')
    expect(JSON.parse(localStorage.getItem('qat:tabs')!).items).toEqual(['from the other tab', 'mine'])
    // (another store's key, a value that does not read, a field of another kind: left alone)
    for (const [key, value] of [['qat:else', other], ['qat:tabs', '{oops'], ['qat:tabs', JSON.stringify({ items: 'none', n: 9 })]]) window.dispatchEvent(new StorageEvent('storage', { key, newValue: value, storageArea: localStorage }))
    expect([[...here.items()], here.n()]).toEqual([['from the other tab', 'mine'], 9])
  })
})


// D375: what the mark of a kept Date must not take, and whose the other tab's listener is
describe('persist: a text that starts with the Date mark; the storage listener of a scoped store', () => {
  it('a text of the state that starts with U+E000 is that text when it is read, not a Date', () => {
    const def = () => ({ name: 'marked', state: { icon: '', at: null as Date | null, tags: [] as string[] }, actions: { set(s: any, icon: string, at: Date, tags: string[]) { s.icon = icon; s.at = at; s.tags = tags } }, persist: 'local' as const })
    const a: any = store(def())
    const when = new Date(Date.UTC(2026, 11, 5))
    a.set('glyph', when, ['', 'x', 'plain'])
    const b: any = store(def())
    expect([b.icon(), [...b.tags()], b.at() instanceof Date, b.at().getTime()]).toEqual(['glyph', ['', 'x', 'plain'], true, when.getTime()])
    // (what an earlier version kept reads as it did: a Date marked once)
    localStorage.setItem('qat:marked', JSON.stringify({ icon: 'i', at: '' + when.toISOString(), tags: [] }))
    expect((store(def()) as any).at().getTime()).toBe(when.getTime())
  })
  it('a scoped store’s listener for the other tab goes with its owner; a module’s store lives as long as the page', () => {
    const added: unknown[] = []
    const removed: unknown[] = []
    const add = vi.spyOn(window, 'addEventListener').mockImplementation(((t: string, f: unknown) => void (t === 'storage' && added.push(f))) as any)
    const remove = vi.spyOn(window, 'removeEventListener').mockImplementation(((t: string, f: unknown) => void (t === 'storage' && removed.push(f))) as any)
    try {
      const dispose = root((d) => (store.scoped({ name: 'owned', state: { n: 0 }, persist: 'local' }), d))
      expect([added.length, removed.length]).toEqual([1, 0])
      dispose()
      expect(removed).toEqual(added)
    } finally {
      add.mockRestore()
      remove.mockRestore()
    }
  })
})

// D376: the storage read again when asked, and a module-scope store let go
describe('hydrate(store) and dispose(store)', () => {
  it('hydrate: what was put in storage after the store was made is taken, and not written back as a change', () => {
    const s: any = store({ name: 'late', state: { n: 0, tags: ['a'] }, persist: 'local' })
    expect(s.n()).toBe(0)
    localStorage.setItem('qat:late', JSON.stringify({ n: 7, tags: 'not a list', gone: 1 }))
    hydrate(s)
    // (a field of another kind than the state's is not taken, as at creation)
    expect([s.n(), [...s.tags()]]).toEqual([7, ['a']])
    // (a store that keeps nothing has nothing to read)
    const plain: any = store({ name: 'plain', state: { n: 1 } })
    hydrate(plain)
    expect(plain.n()).toBe(1)
  })
  it('dispose: a module-scope store’s listener is removed, and it saves no more', () => {
    const added: unknown[] = []
    const removed: unknown[] = []
    const add = vi.spyOn(window, 'addEventListener').mockImplementation(((t: string, f: unknown) => void (t === 'storage' && added.push(f))) as any)
    const remove = vi.spyOn(window, 'removeEventListener').mockImplementation(((t: string, f: unknown) => void (t === 'storage' && removed.push(f))) as any)
    try {
      const s: any = store({ name: 'let-go', state: { n: 0 }, actions: { inc(st: any) { st.n++ } }, persist: 'local' })
      s.inc()
      expect(JSON.parse(localStorage.getItem('qat:let-go')!).n).toBe(1)
      dispose(s)
      expect(removed).toEqual(added)
      s.inc()
      expect([s.n(), JSON.parse(localStorage.getItem('qat:let-go')!).n]).toEqual([2, 1])
    } finally {
      add.mockRestore()
      remove.mockRestore()
    }
  })
})
