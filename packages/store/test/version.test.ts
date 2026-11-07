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
