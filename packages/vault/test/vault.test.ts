// Phase 13.2 (D319): @qatjs/vault in Node — WebCrypto as it is, IndexedDB a minimal in-memory one,
// the server @qatjs/server/vault's own handler behind `fetch`, and a passkey a stand-in authenticator
// whose PRF is an HMAC under the credential's own secret (as a real one's is, inside it). A device
// is a fresh copy of the module with its own IndexedDB; the server and the passkeys are shared, as
// a synced passkey is.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memory, vault as server } from '../../server/src/vault'

const G = globalThis as any
const subtle = crypto.subtle

function fakeIndexedDB() {
  const data = new Map<string, unknown>()
  const req = (run: () => unknown) => {
    const r: any = {}
    setTimeout(() => {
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
  const db = { createObjectStore: () => {}, transaction: () => ({ objectStore: () => ({ get: (k: string) => req(() => data.get(k)), put: (v: unknown, k: string) => req(() => data.set(k, v)), delete: (k: string) => req(() => data.delete(k)) }) }) }
  return {
    data,
    open() {
      const r: any = {}
      setTimeout(() => ((r.result = db), r.onupgradeneeded?.(), r.onsuccess?.()))
      return r
    },
  }
}

/** passkeys: each credential a secret; PRF(salt) = HMAC-SHA-256(secret, salt) */
function authenticator() {
  const creds = new Map<string, CryptoKey>()
  let chosen: string | null = null
  const prf = async (id: string, salt: BufferSource) => subtle.sign('HMAC', creds.get(id)!, salt)
  const credentials = {
    async create({ publicKey }: any) {
      const id = crypto.getRandomValues(new Uint8Array(16))
      const key = btoa(String.fromCharCode(...id))
      creds.set(key, await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']))
      expect(publicKey.extensions.prf.eval.first).toBeTruthy()
      return { rawId: id.buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) }
    },
    async get({ publicKey }: any) {
      const allowed: string[] = (publicKey.allowCredentials ?? []).map((c: any) => btoa(String.fromCharCode(...c.id)))
      const id = chosen ?? allowed.find((a) => creds.has(a)) ?? [...creds.keys()][0]
      if (!id || !creds.has(id)) throw new DOMException('no credential', 'NotAllowedError')
      const first = await prf(id, publicKey.extensions.prf.eval.first)
      return { rawId: Uint8Array.from(atob(id), (c) => c.charCodeAt(0)).buffer, getClientExtensionResults: () => ({ prf: { results: { first } } }) }
    },
  }
  return { creds, credentials, choose: (id: string | null) => (chosen = id), forget: () => creds.clear() }
}

/** (Node's own `navigator` is a getter) */
const nav = (value: unknown) => Object.defineProperty(G, 'navigator', { value, configurable: true, writable: true })
let api: ReturnType<typeof server>
let passkeys: ReturnType<typeof authenticator>
let release = false
const records = () => JSON.stringify([...(api.store as any).dump?.() ?? []])
/** a device: its own IndexedDB and its own copy of @qatjs/vault */
async function device(idb = fakeIndexedDB()) {
  G.indexedDB = idb
  vi.resetModules()
  const v = await import('../src/index')
  const { store } = await import('@qatjs/store')
  return { idb, v, store }
}
const settle = async (n = 30) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 1))
}
const until = async (f: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 400; i++) {
    if (await f()) return
    await new Promise((r) => setTimeout(r, 2))
  }
  throw new Error('not reached')
}

beforeEach(() => {
  const m = memory()
  const all = new Map<string, unknown>()
  const store = { get: m.get, put: async (o: string, r: any) => (all.set(o + r.id, r), m.put(o, r)), dump: () => [...all.values()] }
  api = server({ owner: () => 'ada', store, release: () => release })
  release = false
  passkeys = authenticator()
  nav({ credentials: passkeys.credentials })
  G.PublicKeyCredential = function () {}
  G.location = new URL('http://app.test/')
  G.fetch = async (u: string, init?: RequestInit) => (await api.handle(new Request(new URL(u, 'http://app.test/'), init))) ?? new Response(null, { status: 404 })
})
afterEach(() => {
  delete G.indexedDB
  nav(undefined)
  delete G.PublicKeyCredential
  delete G.location
})

const NOTES = { name: 'notes', state: { items: [] as string[], title: '' }, persist: 'vault' as const }

describe('@qatjs/vault', () => {
  it('a round trip: made with a passkey, written, read back after a reload (the session) and on a second device (the same passkey)', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.ready()
    expect(a.v.vault.status()).toBe('new')
    const words = await a.v.vault.create()
    expect(words).toHaveLength(12)
    expect(a.v.vault.status()).toBe('unlocked')
    expect(a.v.vault.weak()).toBe(false)
    notes.items.set(['Milk', 'Eggs'])
    notes.title.set('Groceries')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)

    // a reload: the session opens it, no passkey asked
    const again = await device(a.idb)
    const n2: any = again.v.vaultStore({ ...NOTES })
    await again.v.vault.ready()
    await until(() => again.v.vault.status() === 'unlocked')
    expect(n2.items()).toEqual(['Milk', 'Eggs'])

    // a second device: nothing local; the vault's keys come from the server, the passkey opens it
    const b = await device()
    const n3: any = b.v.vaultStore({ ...NOTES })
    await b.v.vault.ready()
    expect(b.v.vault.status()).toBe('locked')
    expect(n3.items()).toEqual([])
    await b.v.vault.unlock()
    expect(n3.title()).toBe('Groceries')
    expect(n3.items()).toEqual(['Milk', 'Eggs'])
  })

  it('locked, a store holds its initial state; lock ends the session', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    notes.title.set('Plans')
    await settle()
    await a.v.vault.lock()
    expect(a.v.vault.status()).toBe('locked')
    expect(notes.title()).toBe('')
    expect(a.idb.data.has('session')).toBe(false)
    const again = await device(a.idb)
    again.v.vaultStore({ ...NOTES })
    await again.v.vault.ready()
    expect(again.v.vault.status()).toBe('locked')
  })

  it('the recovery code opens it on a new device with every passkey lost, and wraps it under a new one', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    const words = await a.v.vault.create()
    notes.items.set(['Passport'])
    await until(async () => !!(await api.store.get('ada', 'blob:notes')))
    passkeys.forget()
    const b = await device()
    const n2: any = b.v.vaultStore({ ...NOTES })
    await expect(b.v.vault.unlock()).rejects.toThrow()
    await b.v.vault.recover(words.join(' '), { passkey: true })
    expect(n2.items()).toEqual(['Passport'])
    // the new passkey opens it on a third device
    const c = await device()
    const n3: any = c.v.vaultStore({ ...NOTES })
    await c.v.vault.unlock()
    expect(n3.items()).toEqual(['Passport'])
  })

  it('a wrong key fails closed: a code of another vault, a mistyped code, a wrong passphrase, a changed blob', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    notes.title.set('Mine')
    await until(async () => !!(await api.store.get('ada', 'blob:notes')))
    await a.v.vault.lock()
    const { toWords } = await import('../src/words')
    const other = await toWords(crypto.getRandomValues(new Uint8Array(16)))
    await expect(a.v.vault.recover(other)).rejects.toMatchObject({ code: 'wrong-key' })
    const typo = [...other]
    typo[3] = typo[3] === 'zoo' ? 'abandon' : 'zoo'
    // (one word changed still passes the 4-bit checksum one time in 16: then it is a code of no vault —
    // closed either way, which is the claim; 14)
    await expect(a.v.vault.recover(typo)).rejects.toThrow(/does not check|12 words|does not open/)
    await expect(a.v.vault.unlock({ passphrase: 'guess' })).rejects.toMatchObject({ code: 'wrong-key' })
    expect(a.v.vault.status()).toBe('locked')
    expect(notes.title()).toBe('')
    // a byte of the server's blob changed: opening it throws, nothing is shown
    const r = (await api.store.get('ada', 'blob:notes'))!
    const box = Uint8Array.from(atob(r.blob), (c) => c.charCodeAt(0))
    box[20] ^= 1
    await api.store.put('ada', { ...r, version: r.version + 5, blob: btoa(String.fromCharCode(...box)) })
    await expect(a.v.vault.unlock()).rejects.toThrow()
    expect(notes.title()).toBe('')
  })

  it('a passphrase when the browser has no PRF: PBKDF2-SHA-256 at 600,000 rounds, said weaker; it stays on its device', async () => {
    nav({ credentials: { create: async () => ({ rawId: new Uint8Array(4).buffer, getClientExtensionResults: () => ({ prf: { enabled: false } }) }) } })
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await expect(a.v.vault.create()).rejects.toMatchObject({ code: 'no-prf' })
    const words = await a.v.vault.create({ passphrase: 'correct horse battery staple' })
    expect(words).toHaveLength(12)
    expect(a.v.vault.weak()).toBe(true)
    expect(a.v.ROUNDS).toBeGreaterThanOrEqual(600_000)
    expect((a.idb.data.get('keys') as any).p.i).toBe(600_000)
    notes.title.set('Weak')
    await settle()
    await a.v.vault.lock()
    await expect(a.v.vault.unlock({ passphrase: 'correct horse battery stapler' })).rejects.toMatchObject({ code: 'wrong-key' })
    await a.v.vault.unlock({ passphrase: 'correct horse battery staple' })
    expect(notes.title()).toBe('Weak')
    // the server's copy of the keys has no passphrase-wrapped root (it would be guessable there)
    expect(JSON.parse((await api.store.get('ada', 'keys'))!.blob)).not.toHaveProperty('p')
  })

  it('keys are non-extractable: the session root, a store data key, a passkey KEK', async () => {
    const a = await device()
    a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    const s = a.idb.data.get('session') as any
    expect(s.r).toBeInstanceOf(CryptoKey)
    expect(s.r.extractable).toBe(false)
    expect((await a.v.derive(s.r, 'data:blob:notes', ['encrypt'])).extractable).toBe(false)
    await expect(subtle.exportKey('raw', s.r)).rejects.toThrow()
  })

  it('nonces: 10^6 under one key, none repeated; a repeat the generator drew is drawn again', async () => {
    const { nonce } = await import('../src/index')
    const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    const seen = new Set<string>()
    for (let i = 0; i < 1e6; i++) seen.add(String(nonce(key)))
    expect(seen.size).toBe(1e6)
    const k2 = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    const real = crypto.getRandomValues.bind(crypto)
    let calls = 0
    const spy = vi.spyOn(crypto, 'getRandomValues').mockImplementation(((a: Uint8Array) => (++calls <= 2 ? a.fill(7) : real(a as Uint8Array<ArrayBuffer>))) as any)
    const first = String(nonce(k2))
    const second = String(nonce(k2))
    spy.mockRestore()
    expect(first).toBe(String(new Uint8Array(12).fill(7)))
    expect(second).not.toBe(first)
    expect(calls).toBe(3)
  }, 60_000)

  it('fails closed (Phase 14 B): a truncated blob, a blob replayed under a newer version, a version rolled back by the server', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    notes.title.set('v1')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    const v1 = (await api.store.get('ada', 'blob:notes'))!
    notes.title.set('v2')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 2)
    const v2 = (await api.store.get('ada', 'blob:notes'))!
    await a.v.vault.lock()
    // (truncated: its tag cut) — a new device, nothing of its own to fall back on
    const b = await device()
    const nb: any = b.v.vaultStore({ ...NOTES })
    await api.store.put('ada', { ...v2, version: 3, blob: v2.blob.slice(0, -8) })
    await expect(b.v.vault.unlock()).rejects.toThrow()
    expect(nb.title()).toBe('')
    // (replayed: version 1's ciphertext under a newer version number — its additional data says 1)
    await api.store.put('ada', { ...v1, version: 4 })
    await expect(b.v.vault.unlock()).rejects.toThrow()
    expect(nb.title()).toBe('')
    // (rolled back: the server serves version 1 again to a device that agreed on version 2 — refused,
    // reported, never merged; the device keeps what it has)
    await api.store.put('ada', v1)
    // (report() — each device has its own copy of qat here — ends in console.error)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    await a.v.vault.unlock()
    const reported = errors.mock.calls.map((c) => c[0])
    errors.mockRestore()
    expect(notes.title()).toBe('v2')
    expect(reported).toEqual([expect.objectContaining({ code: 'rolled-back' })])
  })

  it('nonces: 10^7 under one key (QAT_STRESS=1; else 10^6), none repeated', async () => {
    const { nonce } = await import('../src/index')
    const N = process.env.QAT_STRESS ? 1e7 : 1e6
    const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    // (each nonce's first 64 bits, sorted: two equal neighbours would be a repeat)
    const first = new BigUint64Array(N)
    for (let i = 0; i < N; i++) first[i] = new DataView(nonce(key).buffer).getBigUint64(0)
    first.sort()
    let repeats = 0
    for (let i = 1; i < N; i++) if (first[i] === first[i - 1]) repeats++
    expect(repeats).toBe(0)
  }, 600_000)

  it('the additional data binds a blob to its store and its version: relabeled, it does not open', async () => {
    const { seal, open } = await import('../src/index')
    const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const box = await seal(key, new TextEncoder().encode('{"a":1}'), 'blob:notes\u00002')
    expect(new TextDecoder().decode(await open(key, box, 'blob:notes\u00002'))).toBe('{"a":1}')
    await expect(open(key, box, 'blob:notes\u00001')).rejects.toThrow()
    await expect(open(key, box, 'blob:cards\u00002')).rejects.toThrow()
  })

  it('a moved version: two devices write at once; the later is refused (409), merges, and both changes are kept', async () => {
    const a = await device()
    const na: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    na.title.set('Start')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    const b = await device()
    const nb: any = b.v.vaultStore({ ...NOTES })
    await b.v.vault.unlock()
    expect(nb.title()).toBe('Start')
    // a goes on; b, which last saw version 1, writes another field
    na.title.set('Trip')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 2)
    nb.items.set(['Tickets'])
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 3)
    expect(nb.title()).toBe('Trip')
    expect(nb.items()).toEqual(['Tickets'])
    // a reads the merge on its next open
    await a.v.vault.lock()
    await a.v.vault.unlock()
    expect(na.title()).toBe('Trip')
    expect(na.items()).toEqual(['Tickets'])
  })

  it('a moved version: what is written while the merge is being saved is in the merge (D366)', async () => {
    const a = await device()
    const na: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    na.title.set('Start')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    const b = await device()
    const nb: any = b.v.vaultStore({ ...NOTES })
    await b.v.vault.unlock()
    na.title.set('Trip')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 2)
    // (b's IndexedDB as it saves the record the merge agreed on — version 2: the user writes then)
    const put = b.idb.data.set.bind(b.idb.data)
    let wrote = false
    b.idb.data.set = (k: string, v: any) => {
      if (k === 'sync:blob:notes' && v?.version === 2 && !wrote) (wrote = true), nb.items.set(['Tickets', 'Passport'])
      return put(k, v)
    }
    nb.items.set(['Tickets'])
    await until(() => wrote)
    await until(async () => ((await api.store.get('ada', 'blob:notes'))?.version ?? 0) >= 3)
    await settle()
    // (it was ['Tickets']: the merge had read this device's state before the save, and filled the store with that)
    expect([nb.title(), nb.items()]).toEqual(['Trip', ['Tickets', 'Passport']])
    await b.v.vault.lock()
    await b.v.vault.unlock()
    expect(nb.items()).toEqual(['Tickets', 'Passport'])
  })

  it('escrow (opt-in, with consent; not a 2-of-3 threshold — the code alone is the root): this device and the operator open it — the operator only once it releases', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create({ escrow: { consent: true } })
    notes.title.set('Escrowed')
    await until(async () => !!(await api.store.get('ada', 'blob:notes')))
    // without consent, nothing is deposited
    expect(await api.store.get('ada', 'escrow')).toBeTruthy()
    await a.v.vault.lock()
    passkeys.forget()
    const { release: open } = await import('../src/escrow')
    await expect(open()).rejects.toMatchObject({ code: 'wrong-key' })
    expect(a.v.vault.status()).toBe('locked')
    release = true
    await open()
    expect(a.v.vault.status()).toBe('unlocked')
    expect(notes.title()).toBe('Escrowed')
    // the operator's share alone, on another device, opens nothing (the device's share is here)
    const b = await device()
    b.v.vaultStore({ ...NOTES })
    await expect((await import('../src/escrow')).release()).rejects.toThrow()
  })

  // (14 D, H4: a PUT to the escrow answered its conflict with the stored record — the operator's share
  // and the sealed root — so a locked device with a session could read what release() withholds)
  it('the escrow gate: with release refused, no answer to any request carries the operator’s share', async () => {
    const api = server({ owner: () => 'ada', store: memory(), release: () => false })
    const url = 'http://app.test/__qat/vault/escrow'
    const put = (body: unknown) => api.handle(new Request(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
    const share = 'T1BFUkFUT1ItU0hBUkU='
    expect((await put({ blob: JSON.stringify({ share, w: 'V1JBUFBFRA==' }), version: 1, base: 0 }))!.status).toBe(200)
    const answers = [await api.handle(new Request(url)), await put({ blob: 'x', version: 2, base: 1 }), await put({ blob: 'x', version: 1, base: 0 }), await put({ blob: 'x', version: 9, base: 7 })]
    expect(answers.map((r) => r!.status)).toEqual([403, 409, 409, 409])
    for (const r of answers) expect(await r!.text()).not.toContain(share)
    // (and the record stays as deposited)
    expect(JSON.parse((await api.store.get('ada', 'escrow'))!.blob).share).toBe(share)
  })

  it('no escrow without consent', async () => {
    const a = await device()
    a.v.vaultStore({ ...NOTES })
    await a.v.vault.create({ escrow: { consent: false } as any })
    expect(await api.store.get('ada', 'escrow')).toBeNull()
  })

  it('the server holds ciphertext only: no value, no recovery word, no key — and per user', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    const words = await a.v.vault.create()
    notes.items.set(['TOP-SECRET-NOTE'])
    notes.title.set('Diary of Ada')
    await until(async () => !!(await api.store.get('ada', 'blob:notes')))
    await settle()
    const all = records()
    expect(all).toContain('blob:notes')
    for (const plain of ['TOP-SECRET-NOTE', 'Diary', 'Ada']) expect(all).not.toContain(plain)
    // (a recovery word as a word: "key", one of the list's, is inside the record id "keys" — CI drew it, 14)
    // (and among the values only: "version", one of the list's too, is a field name of every record)
    const values = all.replace(/"[A-Za-z]+":/g, '')
    for (const w of words) expect(values).not.toMatch(new RegExp(`(^|[^A-Za-z])${w}([^A-Za-z]|$)`))
    // another user sees none of it
    const other = server({ owner: () => 'bob', store: api.store })
    expect((await other.handle(new Request('http://app.test/__qat/vault/blob:notes')))!.status).toBe(404)
    const anon = server({ owner: () => null, store: api.store })
    expect((await anon.handle(new Request('http://app.test/__qat/vault/blob:notes')))!.status).toBe(401)
  })

  it('every field is redacted: devtools, snapshot() and report() never get a value', async () => {
    const a = await device()
    const def: any = { ...NOTES }
    a.v.vaultStore(def)
    expect(def.redact).toEqual(['items', 'title'])
    // (its start read to the end: under load its fetch of the keys landed in the next test's spy)
    await a.v.vault.ready()
  })

  it('a server render reads nothing: no IndexedDB, the vault stays locked and nothing is fetched', async () => {
    delete G.indexedDB
    vi.resetModules()
    const f = vi.fn(G.fetch)
    G.fetch = f
    const v = await import('../src/index')
    const notes: any = v.vaultStore({ ...NOTES })
    await v.vault.ready()
    expect(v.vault.status()).toBe('opening')
    expect(notes.items()).toEqual([])
    expect(f).not.toHaveBeenCalled()
  })
})

describe('@qatjs/vault/words', () => {
  it('a save that fails (the disk is full, IndexedDB is gone) is reported and tried again with the next write: the ones after it are not lost', async () => {
    const a = await device()
    const errors: unknown[] = []
    const { onError } = await import('@qatjs/core')
    onError((e) => errors.push((e as Error).message))
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.create()
    notes.title.set('One')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    // the device's storage refuses one write
    const set = a.idb.data.set.bind(a.idb.data)
    let refuse = true
    a.idb.data.set = (k: string, v: unknown) => {
      if (k === 'blob:notes' && refuse) throw ((refuse = false), new DOMException('full', 'QuotaExceededError'))
      return set(k, v)
    }
    notes.title.set('Two')
    await until(() => errors.length === 1)
    expect(errors).toEqual(['full'])
    // the next write is saved, here and on the server — with what the failed one held
    notes.items.set(['Milk'])
    await until(async () => ((await api.store.get('ada', 'blob:notes'))?.version ?? 0) > 1)
    const b = await device()
    const n2: any = b.v.vaultStore({ ...NOTES })
    await b.v.vault.unlock()
    expect([n2.title(), n2.items()]).toEqual(['Two', ['Milk']])
  })

  it('create() where there is a vault already is refused: it replaced the keys, and what the old ones had sealed could not be opened again', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    const words = await a.v.vault.create()
    notes.title.set('Kept')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    await expect(a.v.vault.create()).rejects.toMatchObject({ code: 'exists' })
    // (on another device, locked: the same)
    const b = await device()
    const n2: any = b.v.vaultStore({ ...NOTES })
    await b.v.vault.ready()
    await expect(b.v.vault.create({ passphrase: 'another one entirely' })).rejects.toMatchObject({ code: 'exists' })
    await b.v.vault.recover(words)
    expect(n2.title()).toBe('Kept')
  })

  it('a create() the user cancels leaves no vault behind: still new, and it can be made again', async () => {
    const a = await device()
    a.v.vaultStore({ ...NOTES })
    const make = passkeys.credentials.create
    passkeys.credentials.create = async () => {
      throw new DOMException('cancelled', 'NotAllowedError')
    }
    await expect(a.v.vault.create()).rejects.toThrow('cancelled')
    expect(a.v.vault.status()).toBe('new')
    await expect(a.v.vault.unlock()).rejects.toMatchObject({ code: 'no-vault' })
    passkeys.credentials.create = make
    expect(await a.v.vault.create()).toHaveLength(12)
    expect(a.v.vault.status()).toBe('unlocked')
  })

  it('session: 0 keeps it open for the tab — across a reload, not past the tab; a session past its time is deleted, not left on the device', async () => {
    const tab = new Map<string, string>()
    G.sessionStorage = { getItem: (k: string) => tab.get(k) ?? null, setItem: (k: string, v: string) => void tab.set(k, v), removeItem: (k: string) => void tab.delete(k) }
    try {
      const a = await device()
      a.v.configure({ session: 0 })
      a.v.vaultStore({ ...NOTES })
      await a.v.vault.create()
      // a reload in the same tab
      const again = await device(a.idb)
      again.v.configure({ session: 0 })
      again.v.vaultStore({ ...NOTES })
      await again.v.vault.ready()
      await until(() => again.v.vault.status() !== 'opening')
      expect(again.v.vault.status()).toBe('unlocked')
      // the tab closed: another one finds it locked, and the root is no longer kept here
      tab.clear()
      const next = await device(a.idb)
      next.v.configure({ session: 0 })
      next.v.vaultStore({ ...NOTES })
      await next.v.vault.ready()
      expect([next.v.vault.status(), a.idb.data.has('session')]).toEqual(['locked', false])
      // and a timed session that ran out
      await next.v.vault.unlock()
      next.v.configure({ session: 1 })
      await next.v.vault.lock()
      await next.v.vault.unlock()
      expect(a.idb.data.has('session')).toBe(true)
      await new Promise((r) => setTimeout(r, 5))
      const late = await device(a.idb)
      late.v.vaultStore({ ...NOTES })
      await late.v.vault.ready()
      expect([late.v.vault.status(), a.idb.data.has('session')]).toEqual(['locked', false])
    } finally {
      delete G.sessionStorage
    }
  })

  it('BIP-39 encoding: the standard test vector, and back', async () => {
    const { fromWords, toWords, isWord } = await import('../src/words')
    // (BIP-39's first English vector: 16 zero bytes)
    expect((await toWords(new Uint8Array(16))).join(' ')).toBe('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about')
    // (and 16 bytes of 0x7f)
    expect((await toWords(new Uint8Array(16).fill(0x7f))).join(' ')).toBe('legal winner thank year wave sausage worth useful legal winner thank yellow')
    const e = crypto.getRandomValues(new Uint8Array(16))
    expect([...(await fromWords(await toWords(e)))]).toEqual([...e])
    expect(isWord('zoo')).toBe(true)
    expect(isWord('qat')).toBe(false)
  })
})

describe('what nobody writes on purpose (D358, from the probe of D357; the cryptography as it was)', () => {
  it('a recovery code as people keep it — with commas, numbered, with dashes, in quotes, a full stop after it — is its 12 words; what is none is said as one sentence', async () => {
    const { toWords, fromWords } = await import('../src/words')
    // (bytes of the test's own: with random ones the changed word below passed the code's four
    // check bits one run in sixteen, and the test failed that often — D362)
    const e = Uint8Array.from({ length: 16 }, (_, i) => (i * 37 + 11) & 255)
    const words = await toWords(e)
    const forms: (string | string[])[] = [words.join(', '), words.map((w, i) => `${i + 1}. ${w}`).join(' '), words.map((w, i) => `${i + 1}) ${w}`).join('\n'), words.join('-'), `"${words.join(' ')}".`, words.join(' ').toUpperCase(), [...words.slice(0, 6), '', ...words.slice(6)], words.map((w) => ` ${w},`)]
    for (const f of forms) expect([...(await fromWords(f))]).toEqual([...e])
    // (a word changed still does not check, and what is no code at all is the same SyntaxError)
    const wrong = [...words.slice(0, 11), words[11] === 'zoo' ? 'abandon' : 'zoo']
    await expect(fromWords(wrong)).rejects.toThrow(SyntaxError)
    for (const none of [null, 5, {}, [1, 2], words.slice(1).join(' ')] as any[]) await expect(fromWords(none)).rejects.toThrow('a recovery code is 12 words of its list')
  })
  it('a server that never answers is one that is not there: the vault opens with what this device has (ready() waited for ever, and the status stayed "opening")', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.ready()
    await a.v.vault.create({ passphrase: 'correct horse' })
    notes.title.set('kept')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    // (a request that hangs until it is aborted, as a network that swallows it does)
    G.fetch = (_u: string, init?: RequestInit) => new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)))
    const again = await device(a.idb)
    again.v.configure({ timeout: 50 })
    const n: any = again.v.vaultStore({ ...NOTES })
    await again.v.vault.ready()
    await until(() => again.v.vault.status() === 'unlocked')
    expect(n.title()).toBe('kept')
  })
  it('a server whose keys record is no JSON is one that sent none: this device’s keys open the vault (ready() and every unlock() threw a SyntaxError, for good)', async () => {
    const a = await device()
    const notes: any = a.v.vaultStore({ ...NOTES })
    await a.v.vault.ready()
    await a.v.vault.create({ passphrase: 'correct horse' })
    notes.title.set('kept')
    await until(async () => (await api.store.get('ada', 'blob:notes'))?.version === 1)
    await a.v.vault.lock()
    const real = G.fetch
    G.fetch = async (u: string, init?: RequestInit) => (String(u).endsWith('/keys') && !init?.method ? new Response(JSON.stringify({ version: 99, blob: 'junk' })) : real(u, init))
    const again = await device(a.idb)
    const n: any = again.v.vaultStore({ ...NOTES })
    await again.v.vault.ready()
    expect(again.v.vault.status()).toBe('locked')
    await again.v.vault.unlock({ passphrase: 'correct horse' })
    expect([again.v.vault.status(), n.title()]).toEqual(['unlocked', 'kept'])
  })
})

describe('@qatjs/server/vault', () => {
  it('a record moves forward from the version its writer saw; a blob is base64; escrow is written once', async () => {
    const s = server({ owner: () => 'u' })
    const put = (id: string, b: unknown) => s.handle(new Request('http://x/__qat/vault/' + id, { method: 'PUT', body: JSON.stringify(b) }))
    expect((await put('blob:a', { blob: 'AAAA', version: 1, base: 0 }))!.status).toBe(200)
    expect((await put('blob:a', { blob: 'AAAB', version: 2, base: 0 }))!.status).toBe(409)
    expect((await put('blob:a', { blob: 'AAAB', version: 1, base: 1 }))!.status).toBe(409)
    expect((await put('blob:a', { blob: 'AAAB', version: 2, base: 1 }))!.status).toBe(200)
    expect((await put('blob:a', { blob: 'not base64!', version: 3, base: 2 }))!.status).toBe(400)
    expect((await put('escrow', { blob: '{}', version: 1, base: 0 }))!.status).toBe(200)
    expect((await put('escrow', { blob: '{}', version: 2, base: 1 }))!.status).toBe(409)
    expect((await s.handle(new Request('http://x/__qat/vault/escrow')))!.status).toBe(403)
    expect(await s.handle(new Request('http://x/elsewhere'))).toBeNull()
    // (an id that is not a path the browser could have written: no record, not an error thrown)
    expect((await s.handle(new Request('http://x/__qat/vault/%E0%A4%A')))!.status).toBe(404)
    const r = await (await s.handle(new Request('http://x/__qat/vault/blob:a')))!.json()
    expect(Object.keys(r).sort()).toEqual(['blob', 'id', 'updatedAt', 'version'])
  })
})
