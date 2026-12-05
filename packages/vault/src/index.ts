// SPDX-License-Identifier: MIT
/**
 * `@qatjs/vault` (Phase 13.2, D319): device-encrypted, server-blind stores. `store({ persist: 'vault' })`
 * (the compiler routes it here; @qatjs/store is frozen) keeps its state as AES-256-GCM ciphertext in
 * IndexedDB and, when the app's server has `@qatjs/server/vault`, a copy of the ciphertext there for
 * the user's other devices. The server never holds a key that opens it.
 *
 * Losing every key without the recovery code loses the data: nobody — not the app, not its server —
 * can open the vault then.
 *
 * The keys, all WebCrypto (no primitive of Qat's own):
 *   - the vault's root: 128 random bits, shown once as the 12-word recovery code; every key is
 *     derived from it with HKDF-SHA-256 (a store's data key from the store's name);
 *   - a passkey (WebAuthn PRF) wraps the root: the same passkey on another device opens the same
 *     vault; a passphrase (PBKDF2-SHA-256, 600,000 rounds) when the browser has no PRF — weaker;
 *   - unlocked, this device keeps a session: the root as a non-extractable key in IndexedDB.
 * A blob is the nonce (96 random bits, never one this page issued before under that key) and the
 * ciphertext; its additional data is the store's id and the blob's version, so a blob cannot be
 * swapped for another store's or an older one's. The root is in JavaScript's memory only when it is
 * made (to show its words) and when its words are typed back.
 * @example export const notes = store({ name: 'notes', state: { items: [] }, persist: 'vault' })
 */
import { type Signal, batch, effect, report, signal } from '@qatjs/core'
import { type Store, type StoreDef, store } from '@qatjs/store'

/** where the vault stands: 'opening' (reading IndexedDB), 'new' (no vault yet), 'locked', 'unlocked' */
export type Status = 'opening' | 'new' | 'locked' | 'unlocked'
/** a vault error's `code`: 'no-prf' (the browser or the passkey cannot derive a key), 'wrong-key' (the passkey, passphrase or code does not open this vault), 'no-vault', 'rolled-back' (the server's copy is older than this device's: refused) */
export type Code = 'no-prf' | 'wrong-key' | 'no-vault' | 'rolled-back' | 'exists'
/** a server record, as `@qatjs/server/vault` keeps it: ciphertext and a version, nothing else */
export interface Blob {
  id?: string
  blob: string
  version: number
  updatedAt?: string
}
/** @internal the wrapped root: by passkey id, the check, the passphrase's (this device only) */
export type Keys = { v: number; k: Record<string, string>; c: string; p?: { s: string; i: number; w: string } }

const G: any = globalThis
const C = () => crypto.subtle
/** @internal */
export const te = (s: string) => new TextEncoder().encode(s)
/** @internal */
export const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n))
/** bytes as base64 */
export const b64 = (b: ArrayBuffer | Uint8Array): string => {
  let s = ''
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x)
  return btoa(s)
}
/** base64 as bytes */
export const bytes = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
/** @internal */
export const fail = (code: Code, m: string) => Object.assign(new Error('qat vault: ' + m), { code })

// ---- AES-GCM with nonces never issued twice under one key
const issued = new WeakMap<CryptoKey, Set<string>>()
/**
 * A 96-bit nonce for `key`: random — which is what keeps one from being used twice under a key
 * (about 2^-49 among 2^24) — and, beside that, checked against every nonce this page issued under
 * it since it loaded (a repeat is drawn again; the record is the page's own, not kept). Past 2^24 under one key it throws: a key that has sealed that much is
 * rotated (NIST SP 800-38D's bound for random nonces is 2^32).
 */
export function nonce(key: CryptoKey): Uint8Array {
  let seen = issued.get(key)
  seen || issued.set(key, (seen = new Set()))
  if (seen.size >= 1 << 24) throw fail('wrong-key', 'this key has sealed too much: rotate it')
  for (;;) {
    const n = rand(12)
    const k = String(n)
    if (!seen.has(k)) return seen.add(k), n
  }
}
const GCM = (iv: Uint8Array, aad: string) => ({ name: 'AES-GCM', iv, additionalData: te(aad) }) as AesGcmParams
/** `data` sealed under `key`: the nonce, then the ciphertext and its tag; `aad` is bound to it */
export async function seal(key: CryptoKey, data: Uint8Array, aad: string): Promise<Uint8Array> {
  const iv = nonce(key)
  const ct = new Uint8Array(await C().encrypt(GCM(iv, aad), key, data as BufferSource))
  const out = new Uint8Array(12 + ct.length)
  out.set(iv)
  out.set(ct, 12)
  return out
}
/** what `seal` sealed; a wrong key, a changed byte or another `aad` throws (nothing is returned) */
export const open = async (key: CryptoKey, box: Uint8Array, aad: string): Promise<Uint8Array> => new Uint8Array(await C().decrypt(GCM(box.subarray(0, 12), aad), key, box.subarray(12) as BufferSource))

// ---- keys: HKDF from the root, the root wrapped under a passkey's or a passphrase's key
/** raw key material as an HKDF key: non-extractable */
export const hkdf = (ikm: Uint8Array): Promise<CryptoKey> => C().importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveKey'])
/** an AES-256-GCM key derived from `base` for `info`: non-extractable */
export const derive = (base: CryptoKey, info: string, use: KeyUsage[]): Promise<CryptoKey> =>
  C().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: te('qat-vault'), info: te(info) }, base, { name: 'AES-GCM', length: 256 }, false, use)
const ROOT = 'qat-vault:root'
/** the root's entropy sealed under a key-encryption key */
export const wrap = (kek: CryptoKey, entropy: Uint8Array): Promise<Uint8Array> => seal(kek, entropy, ROOT)
/** the root back as a non-extractable HKDF key: the entropy is unwrapped inside WebCrypto */
export const unwrap = (kek: CryptoKey, box: Uint8Array) => C().unwrapKey('raw', box.subarray(12) as BufferSource, kek, GCM(box.subarray(0, 12), ROOT), 'HKDF', false, ['deriveKey'])
/** @internal */
export const KEK: KeyUsage[] = ['encrypt', 'unwrapKey']
/** PBKDF2-SHA-256's rounds for a passphrase (OWASP's 2023 figure) */
export const ROUNDS = 600_000
/** @internal */
export const pbkdf = async (pass: string, salt: Uint8Array, iterations: number) =>
  C().deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, await C().importKey('raw', te(pass), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, KEK)

// ---- passkeys: the PRF extension's output is the key-encryption key's material
const SALT = te('qat-vault/prf/1')
/** @internal */
export const ext = { prf: { eval: { first: SALT } } }
/** @internal */
export const kek = async (out: ArrayBuffer) => derive(await hkdf(new Uint8Array(out)), 'kek', KEK)
/** the browser can derive a key from a passkey (WebAuthn PRF): false means a passphrase */
export async function passkeys(): Promise<boolean> {
  const P = G.PublicKeyCredential
  return !!P && ((await P.getClientCapabilities?.().catch(() => null))?.['extension:prf'] ?? true)
}
/** @internal a passkey this vault knows (`ids`), asked for: its id and its key-encryption key */
export async function ask(ids?: string[]): Promise<[string, CryptoKey]> {
  const a = await G.navigator.credentials.get({ publicKey: { challenge: rand(32), userVerification: 'required', allowCredentials: ids?.map((i) => ({ type: 'public-key', id: bytes(i) })), extensions: ext } })
  const out = a.getClientExtensionResults().prf?.results?.first
  if (!out) throw fail('no-prf', 'this passkey cannot derive a key')
  return [b64(a.rawId), await kek(out)]
}

// ---- IndexedDB (one object store) and the app's server
let db: Promise<any> | undefined
const tx = (mode: string, f: (s: any) => any): Promise<any> =>
  (db ??= new Promise((ok, no) => {
    const r = G.indexedDB.open('qat-vault', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('kv')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
  })).then(
    (d) =>
      new Promise((ok, no) => {
        const q = f(d.transaction('kv', mode).objectStore('kv'))
        q.onsuccess = () => ok(q.result)
        q.onerror = () => no(q.error)
      }),
  )
/** @internal what this device keeps: blobs, the wrapped root, the session */
export const local = {
  get: (k: string): Promise<any> => tx('readonly', (s) => s.get(k)),
  put: (k: string, v: unknown): Promise<unknown> => tx('readwrite', (s) => s.put(v, k)),
  del: (k: string): Promise<unknown> => tx('readwrite', (s) => s.delete(k)),
}
const o = { url: '/__qat/vault', session: 12 * 36e5, timeout: 8e3 }
/**
 * Where the server's copy is (default `/__qat/vault`, what `@qatjs/server/vault` answers), and how
 * long an unlocked device stays unlocked across reloads (default 12 hours; 0: until the tab closes).
 */
export const configure = (options: { url?: string; session?: number; /** how long the server's copy is waited for, in ms (8,000): after it the server is not there, as offline */ timeout?: number }): void => void Object.assign(o, options)
/**
 * @internal the server's record of `id` (null: none, or no server), or — with `put` — store it: the
 * stored record, or `{ moved }` when another device stored a version after `put.base`
 */
export async function remote(id: string, put?: Blob & { base: number }): Promise<any> {
  try {
    // (a server that never answers is one that is not there: the request ends, and the vault opens
    // with what this device has — it waited for ever, its status 'opening', D358)
    const r = await fetch(o.url + '/' + encodeURIComponent(id), { signal: AbortSignal.timeout(o.timeout), ...(put && { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(put) }) })
    return r.status == 409 ? { moved: await r.json() } : r.ok ? await r.json() : null
  } catch {
    return null
  }
}

// ---- the vault
const status = signal<Status>('opening')
const weak = signal(false)
/** @internal this vault's keys */
export const K: { keys: Keys | null } = { keys: null }
let started: Promise<void> | undefined
/** the vault stores: each opens with the root, and closes (null) */
const stores = new Set<(root: CryptoKey | null) => Promise<void>>()

/** @internal a vault store: opened with the root when the vault unlocks, closed (null) when it locks */
export const join = (f: (root: CryptoKey | null) => Promise<void>): void => void (stores.add(f), start())
/** @internal unlocked with `root` (checked first: a root that is not this vault's throws) */
export async function enter(root: CryptoKey, passphrase?: boolean): Promise<void> {
  try {
    await open(await derive(root, 'check', ['decrypt']), bytes(K.keys!.c), 'check')
  } catch {
    throw fail('wrong-key', 'that does not open this vault')
  }
  // (a store whose blob does not open — changed, or another key's — fails the unlock: every store closes)
  try {
    await Promise.all([...stores].map((f) => f(root)))
  } catch (e) {
    await Promise.all([...stores].map((f) => f(null)))
    throw e
  }
  weak.set(!!passphrase)
  // (the session: the root, non-extractable, until `u` — or, with `session: 0`, for as long as
  // the tab's own storage says the tab is the one that opened it)
  await local.put('session', { r: root, u: o.session ? Date.now() + o.session : 0, w: !!passphrase })
  o.session || G.sessionStorage?.setItem('qat-vault', '1')
  status.set('unlocked')
}
/** @internal read this device's keys (and its session) once */
export const start = (): Promise<void> =>
  (started ??= (async () => {
    // (a server render: no IndexedDB, nothing read — the vault stays locked there)
    if (!G.indexedDB) return
    let keys: Keys | null = (await local.get('keys')) ?? null
    const theirs = await remote('keys')
    // (a record whose blob is no JSON is no record: the device's own keys stand. It threw here,
    // and `ready()` and every `unlock()` with it, for good, D358)
    try {
      if (theirs && theirs.version > (keys?.v ?? 0)) keys = { ...JSON.parse(theirs.blob), v: theirs.version, p: keys?.p }
    } catch {}
    K.keys = keys
    const s = await local.get('session')
    if (keys && s && (s.u ? s.u > Date.now() : G.sessionStorage?.getItem('qat-vault'))) return enter(s.r, s.w).catch(() => void status.set('locked'))
    // (a session that ran out, or another tab's: the root is not left on the device)
    if (s) await local.del('session')
    status.set(keys ? 'locked' : 'new')
  })())

/**
 * The app's vault: one per origin, opened by the user. Every `persist: 'vault'` store opens with it.
 * @example const code = await vault.create() // show the 12 words once; later: await vault.unlock()
 */
export const vault = {
  /** 'opening', 'new', 'locked' or 'unlocked' */
  status: status as Signal<Status>,
  /** opened with a passphrase, not a passkey: say so (a passphrase can be guessed; a passkey cannot) */
  weak: weak as Signal<boolean>,
  /** read this device's keys (the stores start it themselves) */
  ready: (): Promise<void> => start(),
  /** the browser can derive a key from a passkey (WebAuthn PRF): false means a passphrase */
  passkeys,
  /**
   * Make the vault: its root, wrapped under a new passkey (or `passphrase`). Returns the recovery
   * code, to show once — it is the only way back when every passkey is lost.
   * `escrow` (opt-in, with the user's consent): a share for the app's operator, which with this
   * device's share opens the vault without the code (the code alone always does: it is the root —
   * this is not a 2-of-3 threshold; `@qatjs/vault/escrow`).
   * Where there is a vault already it throws (`code: 'exists'`): a second one took the first one's
   * place, and what the first had sealed could never be opened again.
   */
  create: (options: { passphrase?: string; name?: string; escrow?: { consent: true } } = {}): Promise<string[]> => import('./setup').then((m) => m.create(options)),
  /** open it with a passkey this vault knows, or with its passphrase */
  async unlock(options: { passphrase?: string } = {}): Promise<void> {
    await start()
    const keys = K.keys
    if (!keys) throw fail('no-vault', 'there is no vault here yet')
    const p = options.passphrase
    let root
    try {
      if (p != null) root = keys.p && (await unwrap(await pbkdf(p, bytes(keys.p.s), keys.p.i), bytes(keys.p.w)))
      else {
        const [id, x] = await ask(Object.keys(keys.k))
        root = keys.k[id] && (await unwrap(x, bytes(keys.k[id])))
      }
    } catch (e: any) {
      if (e.code) throw e
    }
    if (!root) throw fail('wrong-key', 'that does not open this vault')
    await enter(root, p != null)
  },
  /**
   * Open it with its recovery code — on a new device, or with every passkey lost — and wrap it under
   * a new passkey (`passkey: true`) or passphrase. A code that does not check throws first.
   */
  recover: (code: string | string[], options: { passkey?: boolean; passphrase?: string; name?: string } = {}): Promise<void> => import('./setup').then((m) => m.recover(code, options)),
  /** close it: the session ends, every vault store goes back to its initial state */
  async lock(): Promise<void> {
    await local.del('session')
    G.sessionStorage?.removeItem('qat-vault')
    await Promise.all([...stores].map((f) => f(null)))
    weak.set(false)
    status.set(K.keys ? 'locked' : 'new')
  },
}

/**
 * `store(def)` kept in the vault — what `store({ persist: 'vault' })` compiles to. Locked, it holds
 * its initial state; unlocked, its saved one. Every write is sealed and saved (this device, then the
 * server's copy). When another device saved first, its fields are taken, and those this one
 * changed since the two last agreed are kept. Its values never reach devtools, `snapshot()` or
 * `report()` (every field is redacted).
 */
export function vaultStore<S extends object, D = object, A = object>(def: StoreDef<S, D, A>): Store<S, D, A> {
  // (the module's other stores: the compiler routed its `store` import here)
  if ((def as any).persist != 'vault') return store(def)
  const id = 'blob:' + (def.name ?? 'store')
  const names = Object.keys(def.state)
  ;(def as any).redact = names
  const s: any = store({ ...def, persist: undefined })
  const norm = (v: any) => JSON.stringify(Object.fromEntries(names.map((k) => [k, v[k]])))
  const fresh = norm(def.state)
  const aad = (v: number) => id + '\0' + v
  let key: CryptoKey | null = null
  let last = fresh
  let version = 0
  /** the server's record this state last agreed with */
  let synced: Blob | null = null
  let dirty = false
  let chain: Promise<unknown> = Promise.resolve()
  const fill = (j: string) => {
    const v = JSON.parse((last = j))
    batch(() => names.forEach((k) => s[k].set(v[k])))
  }
  const state = async (r: Blob | null) => JSON.parse(r ? new TextDecoder().decode(await open(key!, bytes(r.blob), aad(r.version))) : fresh)
  const settle = async (theirs: Blob | null) => {
    // (older than the version this device last agreed on: the server rolled it back — refused, never
    // merged, and the server's copy left alone; the app's error handlers are told)
    if (theirs && theirs.version < (synced?.version ?? 0)) return report(fail('rolled-back', 'the server sent an older copy of this vault'))
    if (theirs && theirs.version != (synced?.version ?? 0)) {
      const t = await state(theirs)
      const b = await state(synced)
      synced = theirs
      await local.put('sync:' + id, theirs)
      // (this device's state read now, after the last wait, and filled in the same turn: read
      // before the save, what was written while it saved was no part of the merge, and the fill
      // put the store back to before it — the write was gone, here and on the server, D366)
      const m = JSON.parse(last)
      for (const k of names) if (JSON.stringify(m[k]) != JSON.stringify(b[k])) t[k] = m[k]
      fill(norm(t))
    }
    if (last != norm(await state(synced))) push()
    // (another device's version taken with nothing of this one's to send: it is this device's
    // record now. Only the agreed one was kept — the next unlock, or reload, opened this device's
    // older record, found it differed from the agreed one, and saved it over the other device's
    // writes, here and on the server, D370)
    else if (theirs && theirs == synced) await local.put(id, theirs)
  }
  const push = () => {
    dirty = true
    chain = chain
      .then(async () => {
        if (!key || !dirty) return
        dirty = false
        const j = last
        const v = (version = Math.max(version, synced?.version ?? 0) + 1)
        const rec: Blob = { blob: b64(await seal(key, te(j), aad(v))), version: v }
        await local.put(id, rec)
        const r = await remote(id, { ...rec, base: synced?.version ?? 0 })
        if (r?.moved) await settle(r.moved)
        else if (r) await local.put('sync:' + id, (synced = rec))
      })
      // A save that fails — the disk full, IndexedDB gone — is the app's to know of, and is tried
      // again with the next write. (The chain went on rejected: every write after it was dropped,
      // without a word.)
      .catch((e) => ((dirty = true), report(e)))
    return chain
  }
  join(async (root) => {
    key = synced = null
    version = 0
    if (!root) return fill(fresh)
    const k = await derive(root, 'data:' + id, ['encrypt', 'decrypt'])
    const [mine, base, theirs] = await Promise.all([local.get(id), local.get('sync:' + id), remote(id)])
    key = k
    synced = base ?? null
    version = mine?.version ?? 0
    fill(norm(await state(mine ?? synced)))
    await settle(theirs)
  })
  effect(() => {
    const j = norm(s())
    if (key && j != last) (last = j), push()
  })
  return s
}
vaultStore.scoped = vaultStore
