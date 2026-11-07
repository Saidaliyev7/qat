// 10b B3, D288 (option B): a module with a `store({ … cold: true })` uses @qat/core/cold's store — its
// `store` import routed there, aliased, on the import's own line; every other module unchanged.
import { describe, expect, it } from 'vitest'
import { coldStores, vaultStores, versionStores } from '../src/index'

const STORE = "import { store, type Store } from '@qat/store'\n"
describe('coldStores', () => {
  it('routes the import when a store literal says cold; the lines after it do not move', () => {
    const src = STORE + "export const report = store({\n  state: { rows: [] },\n  cold: true,\n})\nexport const ui = store({ state: { open: false } })\n"
    const out = coldStores(src, 'src/stores.ts')!
    expect(out).toContain("import { type Store } from '@qat/store'; import { coldStore as store } from '@qat/core/cold'")
    expect(out.split('\n').length).toBe(src.split('\n').length)
    expect(out.slice(out.indexOf('\n'))).toBe(src.slice(src.indexOf('\n')))
  })
  it('store.scoped, `cold: { after }`, and the dev instrumentation passing `store` along', () => {
    expect(coldStores("import { store } from '@qat/store'\nconst c = store.scoped({ state: { a: [] }, cold: { after: 30000 } })\n", 'a.js')).toContain("import { coldStore as store } from '@qat/core/cold'")
    expect(coldStores("import { store } from '@qat/store'\nexport const c = __qat_hot.store(import.meta.url, \"c\", store, { state: { a: [] }, cold: true })\n", 'a.js')).toContain("import { coldStore as store } from '@qat/core/cold'")
    expect(coldStores("import { store as make } from '@qat/store'\nexport const c = make({ state: {}, cold: true })\n", 'a.js')).toContain("import { coldStore as make } from '@qat/core/cold'")
  })
  it('left as it is: no cold store, `cold: false`, a type import, cold elsewhere', () => {
    for (const src of [
      "import { store } from '@qat/store'\nexport const s = store({ state: { a: 1 } })\n",
      "import { store } from '@qat/store'\nexport const s = store({ state: { a: 1 }, cold: false })\n",
      "import type { store } from '@qat/store'\nconst x = { cold: true }\n",
      "import { store } from '@qat/store'\nconst cold = true\nexport const s = store({ state: { a: 1 } })\n",
      "import { other } from 'x'\nexport const s = other({ cold: true })\n",
    ])
      expect(coldStores(src, 'a.ts'), src).toBe(null)
  })
})

// 11b B2, D300: `store({ … version: 2, migrate })` the same way, to @qat/store/version's versionStore
describe('versionStores', () => {
  it('routes the import when a store literal says version; not otherwise', () => {
    const src = STORE + "export const draft = store({\n  name: 'draft',\n  state: { name: '', address: null },\n  version: 2,\n  migrate: { 2: (s) => s },\n  persist: 'session',\n})\n"
    const out = versionStores(src, 'src/stores/draft.ts')!
    expect(out).toContain("import { type Store } from '@qat/store'; import { versionStore as store } from '@qat/store/version'")
    expect(out.split('\n').length).toBe(src.split('\n').length)
    expect(versionStores("import { store } from '@qat/store'\nexport const s = store({ state: { version: 1 } })\n", 'a.js')).toBe(null)
    expect(versionStores("import { store } from '@qat/store'\nexport const s = store({ state: {}, version: 3 })\n", 'a.js')).toContain("import { versionStore as store } from '@qat/store/version'")
  })
})

// Phase 13.2, D319: `store({ … persist: 'vault' })` to @qat/vault's vaultStore; with `sync`, to
// @qat/vault/sync's syncStore
describe('vaultStores', () => {
  it("routes the import when a store literal says persist: 'vault' (and sync); not otherwise", () => {
    const src = STORE + "export const notes = store({\n  name: 'notes',\n  state: { items: [] },\n  persist: 'vault',\n})\n"
    const out = vaultStores(src, 'src/notes.ts')!
    expect(out).toContain("import { type Store } from '@qat/store'; import { vaultStore as store } from '@qat/vault'")
    expect(out.split('\n').length).toBe(src.split('\n').length)
    expect(vaultStores(STORE + "export const n = store({ state: {}, persist: 'vault', sync: true })\n", 'a.ts')).toContain("import { syncStore as store } from '@qat/vault/sync'")
    expect(vaultStores(STORE + "export const n = __qat_hot.store(import.meta.url, 'n', store, { state: {}, persist: 'vault' })\n", 'a.ts')).toContain("import { vaultStore as store } from '@qat/vault'")
    for (const s of [STORE + "export const n = store({ state: { vault: 1 }, persist: 'local' })\n", STORE + "export const n = store({ state: {}, sync: true })\n", "import { vault } from '@qat/vault'\n"]) expect(vaultStores(s, 'a.ts'), s).toBe(null)
  })
})
