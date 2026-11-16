// SPDX-License-Identifier: MIT
/**
 * `@qatjs/server/vault` (Phase 13.2, D319): the server's copy of `@qatjs/vault`'s stores — blobs it
 * cannot open. A record is `{ id, blob, version, updatedAt }`, per user: the blob is ciphertext (or,
 * for `keys`, the vault's root wrapped under each passkey's key: nothing the server can unwrap),
 * the version moves forward only from the version the writer last saw (else 409 and the record, so
 * the device merges), and nothing here reads, logs or indexes what a blob holds.
 *
 *   // server/vault.js — qatjs dev and qatjs preview serve it at /__qat/vault
 *   import { file, vault } from '@qatjs/server/vault'
 *   export default vault({ store: file('./vaults'), owner: (req) => sessionUser(req) })
 *
 * Its endpoint: `GET /__qat/vault/<id>` (the record, or 404), `PUT /__qat/vault/<id>` with
 * `{ blob, version, base }`. `owner(request)` names whose vault a request is (null: 401) — the app's
 * own auth; there is no default, so one user's records are never another's. Escrow (opt-in, D319):
 * `escrow` is written once, and read only when `release(request)` allows it — the operator's
 * decision, after its own check of who asks.
 */
// (built apart: a server entry of its own; @qatjs/server's bytes do not move)
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** a record: ciphertext and its version */
export interface VaultRecord {
  id: string
  blob: string
  version: number
  updatedAt: string
}
/** where records are kept, per owner */
export interface VaultStore {
  get(owner: string, id: string): Promise<VaultRecord | null>
  put(owner: string, record: VaultRecord): Promise<void>
}
export interface VaultOptions {
  /** whose vault this request is: the app's own auth (null: not signed in, 401) */
  owner: (req: Request) => string | null | Promise<string | null>
  store?: VaultStore
  /** may this request read the escrow share (opt-in escrow; default: never) */
  release?: (req: Request, owner: string) => boolean | Promise<boolean>
  /** a blob's size cap, in bytes (default 5 MB): a bigger one is 413 */
  cap?: number
}

/** records in memory only (a restart empties them) */
export const memory = (): VaultStore => {
  const m = new Map<string, VaultRecord>()
  return { get: async (o, id) => m.get(o + '\0' + id) ?? null, put: async (o, r) => void m.set(o + '\0' + r.id, { ...r }) }
}
/** records as files in `dir`, one per owner and id (written whole, then renamed) */
export const file = (dir: string): VaultStore => {
  const at = (o: string, id: string) => join(dir, Buffer.from(o).toString('base64url') + '.' + Buffer.from(id).toString('base64url') + '.json')
  return {
    get: async (o, id) => {
      try {
        return JSON.parse(readFileSync(at(o, id), 'utf8'))
      } catch {
        return null
      }
    },
    put: async (o, r) => {
      mkdirSync(dir, { recursive: true })
      writeFileSync(at(o, r.id) + '.tmp', JSON.stringify(r))
      renameSync(at(o, r.id) + '.tmp', at(o, r.id))
    },
  }
}

const PATH = '/__qat/vault/'
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const B64 = /^[A-Za-z0-9+/=]*$/

/** the vault endpoint: `handle(request)` answers `/__qat/vault/<id>`, null for anything else */
export function vault(o: VaultOptions) {
  const store = o.store ?? memory()
  const cap = o.cap ?? 5e6
  // (one write per owner and id at a time: a version check and its write are one step)
  const locks = new Map<string, Promise<unknown>>()
  const one = <T>(k: string, f: () => Promise<T>): Promise<T> => {
    const p = (locks.get(k) ?? Promise.resolve()).then(f, f)
    const done = p.catch(() => {})
    locks.set(k, done)
    // (the last write of a record leaves no entry: the map held one for every record ever written)
    done.then(() => locks.get(k) == done && locks.delete(k))
    return p
  }
  return {
    store,
    async handle(req: Request): Promise<Response | null> {
      const url = new URL(req.url)
      if (!url.pathname.startsWith(PATH)) return null
      let id = ''
      try {
        id = decodeURIComponent(url.pathname.slice(PATH.length))
      } catch {
        // (a malformed %-escape names no record)
      }
      if (!id || id.length > 200) return json({ error: 'no such record' }, 404)
      const owner = await o.owner(req)
      if (owner == null) return json({ error: 'sign in first' }, 401)
      if (req.method == 'GET') {
        if (id == 'escrow' && !(await o.release?.(req, owner))) return json({ error: 'the operator has not released the escrow share' }, 403)
        const r = await store.get(owner, id)
        return r ? json(r) : json({ error: 'no such record' }, 404)
      }
      if (req.method != 'PUT') return new Response(null, { status: 405, headers: { allow: 'GET, PUT' } })
      const text = await req.text()
      if (text.length > cap) return json({ error: 'too big' }, 413)
      let b: any
      try {
        b = JSON.parse(text)
      } catch {
        return json({ error: 'not JSON' }, 400)
      }
      // (a blob is base64 ciphertext; `keys` and `escrow` are JSON of base64 fields — never read here)
      if (typeof b?.blob != 'string' || !Number.isInteger(b.version) || !Number.isInteger(b.base) || (id.startsWith('blob:') && !B64.test(b.blob))) return json({ error: 'a record is { blob, version, base }' }, 400)
      return one(owner + '\0' + id, async () => {
        const now = await store.get(owner, id)
        // (the escrow is written once and read only when release() allows: a second write is refused
        // with nothing of it — the record held the operator's share, 14 D H4)
        if (id == 'escrow' && now) return json({ error: 'the escrow is set' }, 409)
        if (now && (now.version != b.base || b.version <= now.version)) return json(now, 409)
        const r: VaultRecord = { id, blob: b.blob, version: b.version, updatedAt: new Date().toISOString() }
        await store.put(owner, r)
        return json(r)
      })
    },
  }
}
