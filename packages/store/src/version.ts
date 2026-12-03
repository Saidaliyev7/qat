// SPDX-License-Identifier: MIT
// `@qatjs/store/version` (11b B2 level 2, D300): `store({ version: 3, migrate: { 2: (s) => …, 3: … } })`.
// The compiler routes a module whose store literal says `version:` here (@qatjs/store is frozen, as
// `cold:` routes to @qatjs/core/cold). A snapshot from an older version — what `persist` saved, or the
// running build's store at a live switch (@qatjs/core/version/live hands it over) — is migrated before the
// store reads it: the written migrations from its version to this one, in order, then its fields as
// this version has them (one it no longer has dropped, a new one at its initial value). What the
// build cannot migrate by itself (a rename, a split, a type change) is QX-STORE-MIGRATION-NEEDED
// there, so a written migration covers it.
// (built apart: it imports @qatjs/store, external in its build, and must not move its bytes)
import { type StoreDef, keep, kept, store } from '@qatjs/store'

const g: any = globalThis
/** a snapshot `s` of version `from`, as version `def.version` has it */
export function migrate(def: StoreDef<any, any, any>, s: any, from: number): any {
  for (let v = from + 1; v <= (def.version ?? 1); v++) s = def.migrate?.[v]?.(s) ?? s
  const out: any = {}
  for (const k in def.state) out[k] = s && k in s ? s[k] : structuredClone((def.state as any)[k])
  return out
}

/** `store(def)`, its persisted state and a live switch's handoff migrated to `def.version` first */
export function versionStore<S extends object, D = object, A = object>(def: StoreDef<S, D, A>) {
  const key = 'qat:' + (def.name ?? 'store')
  const to = def.version ?? 1
  // (a storage that is refused — reading `localStorage` itself throws there — or full, or holding
  // what does not read: nothing is migrated, and the store starts as @qatjs/store starts it. It
  // threw here, before the store was made, D357; a kept Date is a Date to a migration)
  try {
    const storage = def.persist === 'local' ? g.localStorage : def.persist === 'session' ? g.sessionStorage : def.persist
    if (storage) {
      const saved = storage.getItem(key)
      const from = Number(storage.getItem(key + ':v') ?? 1)
      if (saved && from != to) storage.setItem(key, keep(migrate(def, kept(saved), from)))
      // (the version not written after the state was: the state goes back as it was saved — it was
      // migrated again at the next open, D367)
      try {
        storage.setItem(key + ':v', '' + to)
      } catch {
        if (saved && from != to) storage.setItem(key, saved)
      }
    }
  } catch {}
  const s: any = store(def)
  // (a live switch: the running build's state of this store, by its key)
  const h = g.__qat_handoff?.[key]
  if (h) for (const [k, v] of Object.entries(migrate(def, h.state, h.version))) s[k].set(v)
  ;(g.__qat_stores ??= {})[key] = { store: s, def }
  return s
}
versionStore.scoped = versionStore
