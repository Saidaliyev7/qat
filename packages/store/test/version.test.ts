// @qatjs/store/version (11b B2 level 2, D300): `store({ version, migrate })`. A state saved by an
// older version is migrated before the store reads it — the written migrations in order, then the
// fields as this version has them — and the version is kept beside it; a live switch's handoff the
// same way.
import { afterEach, describe, expect, it } from 'vitest'
import { migrate, versionStore } from '../src/version'

class Memory {
  m = new Map<string, string>()
  getItem = (k: string) => this.m.get(k) ?? null
  setItem = (k: string, v: string) => void this.m.set(k, v)
  removeItem = (k: string) => void this.m.delete(k)
}
afterEach(() => delete (globalThis as any).__qat_handoff)

describe('@qatjs/store/version', () => {
  it('migrate: the written steps from the saved version, in order; then the fields as this version has them', () => {
    const def = { state: { fullName: '', address: null as null | string, items: [] as string[] }, version: 3, migrate: { 2: (s: any) => ({ ...s, fullName: s.name }), 3: (s: any) => ({ ...s, items: s.items.map((x: string) => x.toUpperCase()) }) } }
    expect(migrate(def, { name: 'Ada', items: ['a'], gone: 1 }, 1)).toEqual({ fullName: 'Ada', address: null, items: ['A'] })
    expect(migrate(def, { fullName: 'Ada', items: ['B'] }, 3)).toEqual({ fullName: 'Ada', address: null, items: ['B'] })
  })
  it('persisted: a state saved by version 1 is migrated before the store reads it, and saved as version 2', () => {
    const storage = new Memory()
    storage.setItem('qat:draft', JSON.stringify({ name: 'Ada', email: 'a@b.c' }))
    const s: any = versionStore({ name: 'draft', persist: storage as any, state: { fullName: '', email: '', address: null }, version: 2, migrate: { 2: (x: any) => ({ ...x, fullName: x.name }) } })
    expect([s.fullName(), s.email(), s.address()]).toEqual(['Ada', 'a@b.c', null])
    expect([JSON.parse(storage.getItem('qat:draft')!), storage.getItem('qat:draft:v')]).toEqual([{ fullName: 'Ada', email: 'a@b.c', address: null }, '2'])
    // (on its version: read as it is)
    const again: any = versionStore({ name: 'draft', persist: storage as any, state: { fullName: '', email: '', address: null }, version: 2, migrate: { 2: () => ({ fullName: 'wrong' }) } })
    expect(again.fullName()).toBe('Ada')
  })
  it('a live switch hands the running state over: migrated, then the store holds it', () => {
    ;(globalThis as any).__qat_handoff = { 'qat:cart': { state: { items: ['x'] }, version: 1 } }
    const s: any = versionStore({ name: 'cart', state: { items: [] as string[], coupon: '' }, version: 2 })
    expect([s.items(), s.coupon()]).toEqual([['x'], ''])
    expect((globalThis as any).__qat_stores['qat:cart'].store).toBe(s)
  })
})

describe('what nobody writes on purpose (D357)', () => {
  it('a storage that is refused or full does not stop a versioned store being made; a kept Date is a Date to its migration', () => {
    const g: any = globalThis
    const real = Object.getOwnPropertyDescriptor(g, 'localStorage')
    Object.defineProperty(g, 'localStorage', { configurable: true, get: () => { throw new Error('denied') } })
    try {
      const s: any = versionStore({ name: 'refused', version: 2, state: { n: 1 }, persist: 'local' })
      expect(s.n()).toBe(1)
    } finally {
      real ? Object.defineProperty(g, 'localStorage', real) : delete g.localStorage
    }
    const full: any = { getItem: () => null, setItem: () => { throw new Error('full') } }
    expect((versionStore({ name: 'full', version: 2, state: { n: 1 }, persist: full }) as any).n()).toBe(1)
    const m = new Memory()
    const v1: any = versionStore({ name: 'dated', version: 1, state: { at: new Date(0) }, persist: m as any })
    expect(v1.at() instanceof Date).toBe(true)
    let seen: unknown
    const v2: any = versionStore({ name: 'dated', version: 2, state: { at: new Date(0), year: 0 }, migrate: { 2: (st: any) => ((seen = st.at), { ...st, year: st.at.getUTCFullYear() }) }, persist: m as any })
    expect([seen instanceof Date, v2.year(), v2.at() instanceof Date]).toEqual([true, 1970, true])
  })
  it('the version not written after the state was: the state is put back, and is not migrated twice (D367)', () => {
    const m = new Memory()
    m.setItem('qat:count', JSON.stringify({ n: 1 }))
    let fails = 1
    const storage: any = { getItem: m.getItem, setItem: (k: string, v: string) => { if (k.endsWith(':v') && fails-- > 0) throw new Error('full'); m.setItem(k, v) } }
    const open = () => (versionStore({ name: 'count', version: 2, state: { n: 0 }, migrate: { 2: (s: any) => ({ n: s.n + 1 }) }, persist: storage }) as any).n()
    // (the first open is a storage that failed: nothing is migrated, and the state stays the saved one's)
    expect([open(), m.getItem('qat:count'), m.getItem('qat:count:v')]).toEqual([1, JSON.stringify({ n: 1 }), null])
    expect([open(), m.getItem('qat:count:v')]).toEqual([2, '2'])
    expect(open()).toBe(2)
  })
})

