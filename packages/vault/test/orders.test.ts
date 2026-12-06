// A vault store's conflict under every order of the same events (D370): two devices of one user;
// one has saved a newer version when the other writes. The other's writes, the answers to its PUTs
// (given, or lost on the way back — the server has the record then), its IndexedDB keeping each
// record, and the first device writing again are steps. WebCrypto as it is (waited for by count,
// not by time), IndexedDB a memory one whose puts are waits, the server @qatjs/server/vault's own.
// At the end, with the network back and each device opened again: both hold what each wrote last.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memory, vault as server } from '../../server/src/vault'
import { orders, replay, said, type Scenario } from '../../test/test/orders'

// (a search of every order is counted, not timed: the time is the machine's, and a run beside
// many others took longer than a test is given)
vi.setConfig({ testTimeout: 60_000 })

const G = globalThis as any
const subtle = crypto.subtle as any

/** what is on its way: WebCrypto's calls, the requests, IndexedDB's — a step is over when none is */
let busy = 0
const counted = <T>(p: Promise<T>): Promise<T> => (busy++, p.finally(() => busy--))
/** a wait that is the order's to end is not on its way: it does not hold a step open */
const held = <T>(p: Promise<T>): Promise<T> => (busy--, p.finally(() => busy++))
// (it waits while something is on its way, however long that takes: it gave up after 5000 turns of
// the loop — a few milliseconds — and a WebCrypto call that a CI runner's busy thread pool kept
// longer was left behind; the step ended before the write it had started, and the scenario was
// "not the same each run". 30 s of nothing ending is said, not passed over, D379)
const quiet = async () => {
  const end = Date.now() + 30_000
  for (let calm = 0; calm < 4; ) {
    await new Promise((ok) => setImmediate(ok))
    calm = busy ? 0 : calm + 1
    if (busy && Date.now() > end) throw new Error(`orders: ${busy} still on its way after 30 s`)
  }
}
const names = Object.getOwnPropertyNames(Object.getPrototypeOf(subtle)).filter((k) => k != 'constructor' && typeof subtle[k] == 'function')
const real: Record<string, any> = {}

/** IndexedDB in memory; `gate(key)` makes a put of that key a wait */
function idb(gate?: (key: string) => Promise<unknown> | undefined) {
  const data = new Map<string, unknown>()
  const req = (run: () => unknown, wait?: Promise<unknown>) => {
    const r: any = {}
    counted(wait ? held(wait) : Promise.resolve()).then(() => ((r.result = run()), r.onsuccess?.()), (e) => ((r.error = e), r.onerror?.()))
    return r
  }
  const db = { createObjectStore: () => {}, transaction: () => ({ objectStore: () => ({ get: (k: string) => req(() => data.get(k)), put: (v: unknown, k: string) => req(() => data.set(k, v), gate?.(k)), delete: (k: string) => req(() => data.delete(k)) }) }) }
  return {
    data,
    open() {
      const r: any = {}
      queueMicrotask(() => ((r.result = db), r.onupgradeneeded?.(), r.onsuccess?.()))
      return r
    },
  }
}
/** passkeys: each credential a secret; PRF(salt) = HMAC-SHA-256(secret, salt) */
function authenticator() {
  const creds = new Map<string, CryptoKey>()
  return {
    async create() {
      const id = crypto.getRandomValues(new Uint8Array(16))
      creds.set(btoa(String.fromCharCode(...id)), await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign']))
      return { rawId: id.buffer, getClientExtensionResults: () => ({ prf: { enabled: true } }) }
    },
    async get({ publicKey }: any) {
      const id = [...creds.keys()][0]
      const first = await subtle.sign('HMAC', creds.get(id)!, publicKey.extensions.prf.eval.first)
      return { rawId: Uint8Array.from(atob(id), (c) => c.charCodeAt(0)).buffer, getClientExtensionResults: () => ({ prf: { results: { first } } }) }
    },
  }
}
async function device(db: ReturnType<typeof idb>) {
  G.indexedDB = db
  vi.resetModules()
  const v = await import('../src/index')
  return { v, db }
}

beforeEach(() => {
  busy = 0
  for (const k of names) (real[k] = subtle[k]), (subtle[k] = (...a: unknown[]) => counted(real[k].apply(subtle, a)))
  Object.defineProperty(G, 'navigator', { value: { credentials: authenticator() }, configurable: true, writable: true })
  G.PublicKeyCredential = function () {}
  G.location = new URL('http://app.test/')
})
afterEach(() => {
  for (const k of names) subtle[k] = real[k]
  Object.defineProperty(G, 'navigator', { value: undefined, configurable: true, writable: true })
  delete G.indexedDB
  delete G.PublicKeyCredential
  delete G.location
  delete G.fetch
})

const NOTES = { name: 'notes', state: { items: [] as string[], title: '' }, persist: 'vault' as const }

const scenario = (o: { again?: boolean; lock?: boolean } = {}) => async (s: Scenario) => {
  const api = server({ owner: () => 'ada', store: memory() })
  const gate = { on: false }
  let puts = 0
  let keeps = 0
  // (device b's requests are its own: `/b/…`; a PUT reaches the server, and its answer is the wait —
  // given, or lost on the way back)
  G.fetch = (u: string, init?: RequestInit) =>
    counted(
      (async () => {
        const mine = u.startsWith('/b/')
        const res = (await api.handle(new Request(new URL(mine ? u.slice(2) : u, 'http://app.test/'), init))) ?? new Response(null, { status: 404 })
        if (mine && gate.on && init?.method == 'PUT' && u.endsWith('blob%3Anotes')) await held(s.defer(`the answer to b's PUT ${++puts}`)).catch(() => Promise.reject(new TypeError('Failed to fetch')))
        // (and the reading of its body is on its way too: `await r.json()` after the answer was
        // counted by nobody — under Node 24 on a CI runner it took longer than quiet() waits, the
        // step ended before the write it started, and the scenario was "not the same each run")
        for (const k of ['json', 'text', 'arrayBuffer'] as const) {
          const read = res[k].bind(res) as () => Promise<unknown>
          ;(res as any)[k] = () => counted(read())
        }
        return res
      })(),
    )
  const a = await device(idb())
  const na: any = a.v.vaultStore({ ...NOTES })
  await a.v.vault.create()
  na.title.set('Start')
  await quiet()
  const b = await device(idb((k) => (gate.on && k.endsWith('blob:notes') ? s.defer(`b keeps ${k.startsWith('sync') ? 'the agreed record' : 'its record'} ${++keeps}`, undefined, { fails: false }) : undefined)))
  b.v.configure({ url: '/b/__qat/vault' })
  const nb: any = b.v.vaultStore({ ...NOTES })
  await b.v.vault.unlock()
  await quiet()
  // a goes on: the server has version 2, b last saw 1
  na.title.set('Trip')
  await quiet()
  expect((await api.store.get('ada', 'blob:notes'))?.version).toBe(2)
  gate.on = true
  const want = { title: 'Trip', items: [] as string[] }
  const unlocked = () => b.v.vault.status() == 'unlocked'
  s.step('b writes its items', () => (nb.items.set(['Tickets']), (want.items = ['Tickets'])), { when: unlocked })
  s.step('b writes its items again', () => (nb.items.set(['Tickets', 'Passport']), (want.items = ['Tickets', 'Passport'])), { when: unlocked })
  if (o.again) s.step('a writes its title again', () => (na.title.set('Journey'), (want.title = 'Journey')))
  if (o.lock) {
    s.step('b locks', () => b.v.vault.lock(), { when: unlocked })
    s.step('b unlocks', () => void b.v.vault.unlock().catch(() => {}), { when: () => b.v.vault.status() == 'locked' })
  }
  s.atEnd('opening a device again sends nothing: the server keeps the version it had', async () => {
    const v = (await api.store.get('ada', 'blob:notes'))?.version
    for (const d of [a, b]) {
      await d.v.vault.lock()
      await d.v.vault.unlock()
      await quiet()
    }
    expect((await api.store.get('ada', 'blob:notes'))?.version).toBe(v)
  })
  s.atEnd('both devices hold what each wrote last', () => {
    // (said whole: an assertion's message is cut short)
    const got = JSON.stringify({ b: { title: nb.title(), items: nb.items() }, a: { title: na.title(), items: na.items() } })
    if (got != JSON.stringify({ b: want, a: want })) throw new Error(`${got}, and each should be ${JSON.stringify(want)}`)
  })
  return async () => {
    // (the network and the disk answer from now on; each device opened again, so that each has sent
    // what it holds and taken what the server has)
    gate.on = false
    await quiet()
    for (const d of [b, a, b, a]) {
      await d.v.vault.lock()
      await d.v.vault.unlock()
      await quiet()
    }
  }
}

describe('@qatjs/vault: every order of a write, a PUT’s answer and a record kept, at a moved version', () => {
  it('two writes on the device that is behind: both are kept, with the other device’s field', async () => {
    const r = await orders(scenario(), { settle: quiet, name: 'vault: two writes' })
    expect(said(r)).toBe('')
  }, 120_000)
  it('and the device that is ahead writing again meanwhile', async () => {
    const r = await orders(scenario({ again: true }), { settle: quiet, max: 1000, walks: 300, name: 'vault: both write' })
    expect(said(r)).toBe('')
  }, 120_000)
  // (not fixed, D370: the store's saves are one chain with no notion of which unlock they belong to — a lock drops the key
  // under a write that waits behind a save still out, and the save that was out goes on against the next unlock's state)
  it.fails('a write made while an earlier save is still out, then lock(): the write is kept (it is lost — never sealed, gone at the next unlock)', async () => {
    const r = await replay(scenario({ lock: true }), ['b writes its items', 'b keeps its record 1 ok', 'b writes its items again', 'b locks', 'b unlocks', "the answer to b's PUT 1 ok"], { settle: quiet })
    expect(said(r)).toBe('')
  })
  it('the order found: a device that took the other’s version and is opened twice still holds it, and saves nothing over it (D370)', async () => {
    // (as declared — the plain order: its second opening read its own older record and saved that as the newest)
    expect(said(await replay(scenario(), [], { settle: quiet }))).toBe('')
  })
})
