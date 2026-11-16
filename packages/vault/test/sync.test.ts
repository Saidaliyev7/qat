// Phase 13.2 (D319): @qatjs/vault/sync — two devices of one user, the reference relay
// (@qatjs/sync-server) between them over a stand-in WebSocket that can go offline. The relay keeps and
// passes what it is given; the test reads what it kept: ciphertext only. Both devices edit offline,
// reconnect, and converge on the same document.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { relay as makeRelay } from '../../sync-server/src/index'
import { vault as server } from '../../server/src/vault'

const G = globalThis as any
const subtle = crypto.subtle
const nav = (value: unknown) => Object.defineProperty(G, 'navigator', { value, configurable: true, writable: true })

function fakeIndexedDB() {
  const data = new Map<string, unknown>()
  const req = (run: () => unknown) => {
    const r: any = {}
    setTimeout(() => ((r.result = run()), r.onsuccess?.()))
    return r
  }
  const db = { createObjectStore: () => {}, transaction: () => ({ objectStore: () => ({ get: (k: string) => req(() => data.get(k)), put: (v: unknown, k: string) => req(() => data.set(k, v)), delete: (k: string) => req(() => data.delete(k)) }) }) }
  return { data, open: () => { const r: any = {}; setTimeout(() => ((r.result = db), r.onupgradeneeded?.(), r.onsuccess?.())); return r } }
}

let relay: ReturnType<typeof makeRelay>
/** what went through the relay, as it was sent */
let wire: string[]
const sockets = new Set<any>()
let offline = new Set<string>()

/** a WebSocket onto the relay; a device that is offline cannot connect (and its socket closes) */
function socketsFor(device: string) {
  return class {
    readyState = 0
    onopen?: () => void
    onmessage?: (e: { data: string }) => void
    onclose?: (e: { code: number }) => void
    conn: any
    constructor(url: URL) {
      const room = new URL(String(url)).searchParams.get('room')!
      sockets.add(this)
      ;(this as any).device = device
      setTimeout(() => {
        if (offline.has(device)) return this.drop()
        this.conn = relay.join(room, { send: (d: string) => setTimeout(() => this.readyState == 1 && this.onmessage?.({ data: d })), close: (code?: number) => this.drop(code) })
        this.readyState = 1
        this.onopen?.()
      })
    }
    send(d: string) {
      wire.push(d)
      this.conn?.message(d)
    }
    drop(code = 1006) {
      if (this.readyState == 3) return
      this.readyState = 3
      this.conn?.close()
      sockets.delete(this)
      this.onclose?.({ code })
    }
    close() {
      this.drop(1000)
    }
  }
}

let creds: Map<string, CryptoKey>
const passkey = {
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
let api: ReturnType<typeof server>

/** every device a test made: locked after it, which ends its reconnects for good (14 D) */
const made: { v: any }[] = []
async function device(name: string) {
  G.indexedDB = fakeIndexedDB()
  G.WebSocket = socketsFor(name)
  vi.resetModules()
  const v = await import('../src/index')
  const { syncStore } = await import('../src/sync')
  const board: any = syncStore({ name: 'board', state: { cards: [] as { text: string; done: boolean }[], title: '' }, persist: 'vault', sync: true } as any)
  const d = { v, board, ws: G.WebSocket }
  made.push(d)
  return d
}
const until = async (f: () => boolean, ms = 8000) => {
  const end = Date.now() + ms
  while (!f()) {
    if (Date.now() > end) throw new Error('not reached')
    await new Promise((r) => setTimeout(r, 5))
  }
}
const plain = (b: any) => JSON.parse(JSON.stringify({ cards: b.cards(), title: b.title() }))

beforeEach(() => {
  relay = makeRelay({})
  wire = []
  offline = new Set()
  creds = new Map()
  api = server({ owner: () => 'ada' })
  nav({ credentials: passkey })
  G.PublicKeyCredential = function () {}
  G.location = new URL('http://app.test/')
  G.fetch = async (u: string, init?: RequestInit) => (await api.handle(new Request(new URL(u, 'http://app.test/'), init))) ?? new Response(null, { status: 404 })
})
afterEach(async () => {
  // (a device's document reconnects while its vault is open — with `a` reused by the next test, it
  // joined that test's relay as `a`, and the next `until()` could wait for ever (5 s on a CI runner);
  // one reconnecting after the file, without location, threw. Locked, a vault reconnects no more;
  // a reconnect already due finds a socket that closes as a refusal does, 14 D)
  for (const d of made.splice(0)) await d.v.vault.lock().catch(() => {})
  for (const s of [...sockets]) s.drop(4001)
  G.WebSocket = class {
    readyState = 0
    onclose?: (e: { code: number }) => void
    constructor() {
      setTimeout(() => ((this.readyState = 3), this.onclose?.({ code: 4001 })))
    }
    send() {}
    close() {}
  }
  for (const k of ['indexedDB', 'PublicKeyCredential']) delete G[k]
  nav(undefined)
})

describe('@qatjs/vault/sync', () => {
  it('two devices of one user: each write reaches the other; the relay holds ciphertext only', async () => {
    const a = await device('a')
    await a.v.vault.create()
    a.board.title.set('Holiday')
    a.board().cards.push({ text: 'Book flights', done: false })
    const b = await device('b')
    await b.v.vault.unlock()
    await until(() => b.board.cards().length === 1)
    expect(plain(b.board)).toEqual({ title: 'Holiday', cards: [{ text: 'Book flights', done: false }] })
    b.board().cards[0].done = true
    await until(() => a.board.cards()[0].done === true)

    const relayed = JSON.stringify(relay.snapshot('vault:board')) + wire.join('')
    for (const p of ['Holiday', 'Book flights', 'flights', '"done"', 'cards', 'title']) expect(relayed).not.toContain(p)
    // (each kept operation is [nonce, ciphertext]: the relay's id is the nonce)
    for (const op of relay.snapshot('vault:board')[0]) expect(op).toEqual([expect.stringMatching(/^[A-Za-z0-9+/]{16}$/), expect.stringMatching(/^[A-Za-z0-9+/=]+$/)])
  })

  it('a frame that is not one (the relay’s, or changed on the way) is dropped: what comes after it is still read', async () => {
    const a = await device('a')
    await a.v.vault.create()
    a.board.title.set('One')
    const b = await device('b')
    await b.v.vault.unlock()
    await until(() => b.board.title() === 'One')
    for (const s of sockets) if ((s as any).device === 'b') (s as any).onmessage?.({ data: 'not a frame' })
    a.board.title.set('Two')
    await until(() => b.board.title() === 'Two')
  })

  it('both offline, both edit; online again, they converge on one document', async () => {
    const a = await device('a')
    await a.v.vault.create()
    a.board().cards.push({ text: 'one', done: false })
    const b = await device('b')
    await b.v.vault.unlock()
    await until(() => b.board.cards().length === 1)
    offline = new Set(['a', 'b'])
    for (const s of [...sockets]) s.drop()
    a.board().cards.push({ text: 'from a', done: false })
    a.board.title.set('A title')
    b.board().cards.unshift({ text: 'from b', done: false })
    b.board().cards[1].done = true
    expect(plain(a.board)).not.toEqual(plain(b.board))
    offline = new Set()
    await until(() => JSON.stringify(plain(a.board)) === JSON.stringify(plain(b.board)) && a.board.cards().length === 3, 15000)
    expect(plain(a.board)).toEqual({ title: 'A title', cards: [{ text: 'from b', done: false }, { text: 'one', done: true }, { text: 'from a', done: false }] })
  }, 30000)

  it('two devices, rounds of writes with random offline windows (QAT_STRESS=1: 1,000; else 10): one document after each (Phase 14 B)', async () => {
    const R = process.env.QAT_STRESS ? 1000 : 10
    let seed = 7
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
    const a = await device('a')
    await a.v.vault.create()
    const b = await device('b')
    await b.v.vault.unlock()
    for (let r = 0; r < R; r++) {
      // (who is offline this round: none, one, or both)
      const off = ['a', 'b'].filter(() => rand() < 0.35)
      offline = new Set(off)
      for (const s of [...sockets]) if (off.includes(s.device)) s.drop()
      for (let k = 0, n = 1 + Math.floor(rand() * 4); k < n; k++) {
        const d = rand() < 0.5 ? a : b
        const x = rand()
        if (x < 0.5 || !d.board.cards().length) d.board().cards.push({ text: `r${r}.${k}`, done: false })
        else if (x < 0.8) d.board().cards[Math.floor(rand() * d.board.cards().length)].done = rand() < 0.5
        else d.board.title.set(`t${r}`)
      }
      offline = new Set()
      await until(() => JSON.stringify(plain(a.board)) === JSON.stringify(plain(b.board)) && [...sockets].filter((s: any) => s.readyState === 1).length >= 2, 20_000)
    }
    expect(plain(a.board).cards.length).toBeGreaterThan(0)
  }, 3_600_000)

  it('an operation sealed under another vault, or changed on the way, is dropped', async () => {
    const a = await device('a')
    await a.v.vault.create()
    a.board.title.set('Mine')
    await until(() => relay.snapshot('vault:board')[0].length > 0)
    // a foreign op (another key) and a changed one, put into the room by someone else
    const { seal, b64 } = await import('../src/index')
    const k = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    const box = await seal(k, new TextEncoder().encode(JSON.stringify(['9.zz', 0, '0.', 'title', 'Theirs'])), 'vault:board')
    const [kept] = relay.snapshot('vault:board')[0] as any[]
    const changed = [kept[0] + 'x', kept[1].slice(0, -4) + 'AAAA']
    const conn = relay.join('vault:board', { send: () => {}, close: () => {} })
    await conn.message(JSON.stringify(['j', 1, 0, [[b64(box.subarray(0, 12)), b64(box)], changed], 'evil']))
    await new Promise((r) => setTimeout(r, 50))
    expect(a.board.title()).toBe('Mine')
  })

  it('locked: the initial state, the connection closed; unlocked again: the document back from the relay', async () => {
    const a = await device('a')
    await a.v.vault.create()
    a.board().cards.push({ text: 'kept', done: false })
    await until(() => relay.snapshot('vault:board')[0].length > 0)
    await a.v.vault.lock()
    expect(a.board.cards()).toEqual([])
    await until(() => [...sockets].every((s: any) => s.device !== 'a'))
    await a.v.vault.unlock()
    await until(() => a.board.cards().length === 1)
    expect(a.board.cards()[0].text).toBe('kept')
  })
})
