// @vitest-environment happy-dom
// @qatjs/core/scenario (Phase 12 B3, D314): a branch isolated from the page's state, read through to it
// until written (an object by key, an array whole); its diff; mutates queued and committed in
// order — a failure stops the commit, puts that step back and leaves the rest open; a field changed
// meanwhile is QX-SCENARIO-CONFLICT and commits nothing, but a shared document's merges; the
// reserved transaction; scoped() under within(), <Compare>, a scenario's own load cache; a derived
// chain re-run on the copy; discard.
import { describe, expect, it } from 'vitest'
import { component, computed, effect, inject, root } from '@qatjs/core'
import { deep as deepOf } from '@qatjs/core/deep'

const { scenario, scoped, within, Compare } = await import('../src/scenario')
const G: any = globalThis
const orders = () => deepOf([
  { id: '10482', status: 'Delivered', total: 84 },
  { id: '10479', status: 'New', total: 47 },
  { id: '10478', status: 'New', total: 19 },
])

describe('@qatjs/core/scenario', () => {
  it('isolation: the branch writes its own; what it did not write it reads through, live', () => {
    const main = orders()
    const s = scenario({ name: 'Try' })
    const b = s.of(main, 'orders')
    b[1].status = 'On the way'
    expect([main[1].status, b[1].status]).toEqual(['New', 'On the way'])
    // (not written: the page's own value, as it changes)
    main[2].status = 'Failed'
    expect(b[2].status).toBe('Failed')
    // (an array is copied whole when the branch changes it)
    b.push({ id: '1', status: 'New', total: 1 })
    expect([main.length, b.length]).toEqual([3, 4])
    // (reactive: a read of the branch reruns when the branch writes)
    const seen: string[] = []
    const stop = root((d) => (effect(() => void seen.push(b[0].status)), d))
    b[0].status = 'Failed'
    expect(seen).toEqual(['Delivered', 'Failed'])
    stop()
  })

  it('diff: each field the branch wrote — an element named by its id — before and after', () => {
    const main = orders()
    const s = scenario({ name: 'Try' })
    const b = s.of(main, 'orders')
    b[0].status = 'Failed'
    b[1].total = 50
    expect(s.diff()).toEqual([
      { path: 'orders[10482].status', before: 'Delivered', after: 'Failed' },
      { path: 'orders[10479].total', before: 47, after: 50 },
    ])
  })

  it('commit: ordered; a mutate goes through its request; the first failure stops, puts its step back, leaves the rest open', async () => {
    const main = orders()
    const s = scenario({ name: 'Move to courier' })
    const asked: string[] = []
    for (const o of main.slice(1)) s.mutate(o, (d) => (d.status = 'On the way'), () => (asked.push(o.id), o.id === '10478' ? Promise.reject(new Error('refused')) : Promise.resolve()))
    expect([main[1].status, s.of(main)[1].status, asked]).toEqual(['New', 'On the way', []])
    const r = await s.commit()
    expect(r).toMatchObject({ ok: false, done: 1, failed: { step: 1 }, left: 1 })
    expect(asked).toEqual(['10479', '10478'])
    expect([main[1].status, main[2].status, s.state()]).toEqual(['On the way', 'New', 'failed'])
    // (the rest is still the branch's)
    expect(s.of(main)[2].status).toBe('On the way')
  })

  it('a field changed meanwhile is QX-SCENARIO-CONFLICT: listed, nothing committed; a shared document merges instead', async () => {
    const main = orders()
    const s = scenario({ name: 'Try' })
    const asked: string[] = []
    // (the root named first: the diff and the conflicts call its fields by it)
    s.of(main, 'orders')[1]
    s.mutate(main[1], (d) => (d.status = 'On the way'), () => void asked.push('1'))
    // (another session: a live push moved it)
    main[1].status = 'Failed'
    expect(await s.commit()).toEqual({ ok: false, done: 0, code: 'QX-SCENARIO-CONFLICT', fields: ['orders[10479].status'] })
    expect([asked, main[1].status, s.state()]).toEqual([[], 'Failed', 'conflict'])
    // (a shared document's field: the CRDT merges it)
    const doc = { title: 'a' }
    ;(G.__qat_shared ??= new WeakSet()).add(doc)
    const t = scenario({ name: 'Shared' })
    t.of(doc).title = 'b'
    doc.title = 'c'
    expect((await t.commit()).ok).toBe(true)
    expect(doc.title).toBe('b')
  })

  it('commit({ transaction }) is reserved', async () => {
    await expect(scenario({ name: 'x' }).commit({ transaction: true })).rejects.toThrow(/reserved/)
  })

  it('scoped() under within() and run(); <Compare> renders both sides; a scenario has its own load cache', () => {
    const main = orders()
    const s = scenario({ name: 'Try' })
    s.of(main)[1].status = 'On the way'
    expect(scoped(main)).toBe(main)
    expect(s.run(() => scoped(main)[1].status)).toBe('On the way')
    const CACHE = Symbol('cache')
    let cache: unknown
    const Kpi = () => {
      cache = inject(CACHE)
      return document.createTextNode(String(scoped(main).filter((o: any) => o.status === 'On the way').length))
    }
    const host = document.createElement('div')
    root(() => host.append(...(Compare({ scope: s, children: () => component(Kpi, {}) }) as Node[])))
    expect([...host.children].map((d) => [(d as HTMLElement).dataset.side, d.textContent])).toEqual([['main', '0'], ['scenario', '1']])
    // (each side keeps to its own, as it reruns: the scenario's is not seen by the main side)
    const Live = () => {
      const t = document.createTextNode('')
      effect(() => void (t.data = String(scoped(main).filter((o: any) => o.status === 'On the way').length)))
      return t
    }
    const two = document.createElement('div')
    root(() => two.append(...(Compare({ scope: s, children: () => component(Live, {}) }) as Node[])))
    main[2].status = 'On the way'
    expect([...two.children].map((d) => d.textContent)).toEqual(['1', '2'])
    root(() => within(s, () => component(Kpi, {}), CACHE))
    expect(cache).toBeInstanceOf(Map)
    expect(cache).toBe((s as any).cache)
  })

  it('a derived chain over the branch runs on the copy; discard drops the branch', () => {
    const main = orders()
    const s = scenario({ name: 'Try' })
    const b = s.of(main)
    const onTheWay = computed(() => b.filter((o: any) => o.status === 'On the way').length)
    const stop = root((d) => (effect(() => void onTheWay()), d))
    expect(onTheWay()).toBe(0)
    b[1].status = b[2].status = 'On the way'
    expect(onTheWay()).toBe(2)
    s.discard()
    expect([onTheWay(), s.state(), s.diff()]).toEqual([0, 'discarded', []])
    stop()

  })
})
