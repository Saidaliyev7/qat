// @vitest-environment node
// @qatjs/core/sync's fuzz gate (Phase 14 B): N clients ∈ {2, 3, 5, 8} on one room through @qatjs/sync-server's
// relay, in process, driven by a seeded list of events — a client's write (list insert, remove,
// move, a field set or deleted, a map key set or deleted), one message delivered on a connection
// chosen at random (each connection keeps its order, as a WebSocket does; across connections any
// order), time passing (reconnects, the relay's saves), a client going offline and back, the relay
// crashing (what it had not saved is gone), a client reloading, a client upgrading to version 2,
// whose migration adds one item. Then every client is brought online and upgraded and the network
// drained, and the gate asserts: every client — and a client that joins afterwards — holds one
// document; the migration's item is there exactly once.
//   QAT_FUZZ=10000 npx vitest run packages/qat/test/sync-fuzz.test.ts    (the gate: 10,000 per N)
// A failure is minimized (events removed while it still fails) and written to sync-fuzz/, whose
// cases run first, every time.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { relay as makeRelay } from '../../sync-server/src/index'

const { shared } = await import('../src/sync')
const G: any = globalThis
const ITER = Number(process.env.QAT_FUZZ ?? 40)
/** QAT_FUZZ_TRACE=1: every event and message of the corpus cases, printed */
const trace = process.env.QAT_FUZZ_TRACE ? (...a: unknown[]) => console.log(...a) : () => {}
const STEPS = 48
const corpus = join(import.meta.dirname, 'sync-fuzz')

/** a seeded PRNG (mulberry32) */
const rng = (seed: number) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

type Kind = 'op' | 'deliver' | 'time' | 'offline' | 'online' | 'crash' | 'reload' | 'upgrade'
type Ev = [Kind, number, number, number]
const WEIGHTS: [Kind, number][] = [['op', 40], ['deliver', 34], ['time', 8], ['offline', 5], ['online', 5], ['crash', 3], ['reload', 2], ['upgrade', 3]]
/** the events of one run */
function events(seed: number): Ev[] {
  const r = rng(seed)
  const total = WEIGHTS.reduce((a, w) => a + w[1], 0)
  return Array.from({ length: STEPS }, () => {
    let x = r() * total
    const kind = WEIGHTS.find(([, w]) => (x -= w) < 0)![0]
    return [kind, r(), r(), r()]
  })
}

type Doc = { items: any[]; meta: Record<string, unknown> }
const init = (): Doc => ({ items: [], meta: {} })
const plain = (d: Doc) => JSON.parse(JSON.stringify({ items: d.items, meta: d.meta }))
/** a document as the gate compares it: a map's keys sorted (their order is the order they arrived in, D312: not part of what merges) */
const sorted = (v: any): any => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v)

/**
 * One run: N clients, the events, then quiescence. Returns null when the gate holds, else what
 * failed. Math.random (client ids, reconnect jitter) is seeded too: a run is the same every time.
 */
async function run(n: number, evs: Ev[], seed: number): Promise<string | null> {
  const random = rng(seed ^ 0x9e3779b9)
  const spyRandom = vi.spyOn(Math, 'random').mockImplementation(random)
  try {
    // ---- the relay: its saves go to `saved`; a crash replaces it, and the dead one saves nothing
    const saved = new Map<string, string>()
    let gen = 0
    const store = (g: number) => ({
      load: async (room: string) => (saved.has(room) ? JSON.parse(saved.get(room)!) : null),
      save: async (room: string, s: { version: number; ops: unknown[] }) => void (g === gen && saved.set(room, JSON.stringify({ version: s.version, ops: s.ops }))),
    })
    let relay = makeRelay({ store: store(gen) })
    // ---- the network: a socket per connection, its two queues; delivery is the events'
    type Sock = { readyState: number; onopen?: () => void; onmessage?: (m: { data: string }) => void; onclose?: (e: { code: number }) => void; up: string[]; down: string[]; conn: any; relay: any; client: Client; send(d: string): void; close(): void }
    const socks = new Set<Sock>()
    const drop = (s: Sock, code = 1006) => {
      if (s.readyState === 3) return
      s.readyState = 3
      if (s.relay === relay) s.conn?.close()
      socks.delete(s)
      s.onclose?.({ code })
    }
    type Client = { i: number; version: number; doc: Doc; storage: Map<string, string>; online: boolean; life: number }
    const clients: Client[] = []
    const make = (c: Client) => {
      // (a reload: the page before it is gone, and its connection with it)
      for (const s of [...socks]) if (s.client === c) drop(s)
      const life = ++c.life
      const persist = { getItem: (k: string) => c.storage.get(k) ?? null, setItem: (k: string, v: string) => void c.storage.set(k, v) }
      const socket = (url: URL) => {
        const s: Sock = {
          readyState: 0,
          up: [],
          down: [],
          conn: null,
          relay: null,
          client: c,
          send(d) {
            if (s.readyState === 1) s.up.push(d)
          },
          close: () => drop(s, 1000),
        }
        socks.add(s)
        queueMicrotask(() => {
          // (a reloaded client's old instance: closed for good — a code past 4000 ends its reconnects)
          if (life !== c.life) return drop(s, 4001)
          if (!c.online) return drop(s)
          s.relay = relay
          s.conn = relay.join(new URL(String(url)).searchParams.get('room')!, { send: (d: string) => s.readyState === 1 && s.down.push(d), close: (code?: number) => drop(s, code ?? 1000) })
          s.readyState = 1
          s.onopen?.()
        })
        return s as unknown as WebSocket
      }
      c.doc = shared(init(), { room: 'fuzz', version: c.version, migrate: { 2: (d: Doc) => void d.items.push({ m: 1 }) }, persist, url: 'ws://relay.test/', socket })
    }
    for (let i = 0; i < n; i++) {
      const c: Client = { i, version: 1, doc: null as any, storage: new Map(), online: true, life: 0 }
      clients.push(c)
      make(c)
    }
    const flush = async () => {
      for (let i = 0; i < 4; i++) await Promise.resolve()
    }
    /** one message, on the connection `x` picks: up (to the relay) or down (to its client) */
    const deliver = async (x: number) => {
      const queues = [...socks].flatMap((s) => [s.up.length ? ([s, 'up'] as const) : null, s.down.length ? ([s, 'down'] as const) : null]).filter(Boolean) as [Sock, 'up' | 'down'][]
      if (!queues.length) return false
      const [s, dir] = queues[Math.floor(x * queues.length)]
      const m = s[dir].shift()!
      trace(`  ${dir === 'up' ? `c${s.client.i} → relay` : `relay → c${s.client.i}`}: ${m.slice(0, 160)}`)
      if (dir === 'up') s.relay === relay && s.conn?.message(m)
      else s.readyState === 1 && s.onmessage?.({ data: m })
      await flush()
      return true
    }
    // (the users' writes never remove, move or copy a migration's item — a move is a removal and a
    // copy — so the item counted at the end is the migrations' alone)
    const write = (c: Client, a: number, b: number) => {
      const d = c.doc
      const items = d.items
      const free = items.map((x, i) => (x?.m ? -1 : i)).filter((i) => i >= 0)
      const one = free[Math.floor(b * free.length)]
      const at = Math.floor(b * (items.length + 1))
      const k = Math.floor(a * 9)
      if (k === 0 || !free.length) items.push({ t: Math.floor(b * 100), done: false })
      else if (k === 1) items.splice(at, 0, { t: Math.floor(a * 100) })
      else if (k === 2) items.splice(one, 1)
      else if (k === 3) {
        // (a move: out of one place, into another)
        const [x] = items.splice(one, 1)
        items.splice(Math.floor(a * (items.length + 1)), 0, plain({ items: [x], meta: {} }).items[0])
      } else if (k === 4) items[one].done = b < 0.5
      else if (k === 5) delete items[one].t
      else if (k === 6 && free.length === items.length) items.reverse()
      else if (k === 7) d.meta['k' + Math.floor(b * 4)] = Math.floor(a * 10)
      else delete d.meta['k' + Math.floor(b * 4)]
    }
    // ---- the events
    for (const [kind, a, b, x] of evs) {
      const c = clients[Math.floor(a * n)]
      trace(`${kind} c${c.i}`)
      if (kind === 'op') write(c, b, x)
      else if (kind === 'deliver') await deliver(x)
      else if (kind === 'time') await vi.advanceTimersByTimeAsync(Math.floor(b * 12_000)), await flush()
      else if (kind === 'offline') {
        c.online = false
        for (const s of [...socks]) if (s.client === c) drop(s)
      } else if (kind === 'online') c.online = true
      else if (kind === 'crash') {
        gen++
        for (const s of [...socks]) drop(s)
        relay = makeRelay({ store: store(gen) })
      } else if (kind === 'reload') make(c)
      else if (kind === 'upgrade' && c.version === 1) (c.version = 2), make(c)
      await flush()
    }
    trace('-- quiescence')
    // ---- quiescence: everyone online, on version 2; time passes and every message is delivered
    for (const c of clients) {
      c.online = true
      if (c.version === 1) (c.version = 2), make(c)
    }
    for (let quiet = 0, rounds = 0; quiet < 3 && rounds < 200; rounds++) {
      await vi.advanceTimersByTimeAsync(12_000)
      await flush()
      let any = false
      while (await deliver(0)) any = true
      quiet = any ? 0 : quiet + 1
    }
    // ---- the gate
    const late: Client = { i: n, version: 2, doc: null as any, storage: new Map(), online: true, life: 0 }
    make(late)
    for (let i = 0; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(1_000)
      while (await deliver(0));
    }
    const docs = [...clients, late].map((c) => JSON.stringify(sorted(plain(c.doc))))
    if (new Set(docs).size !== 1) return `diverged: ${[...new Set(docs)].join(' | ')}`
    const migrated = plain(late.doc).items.filter((x: any) => x?.m === 1).length
    if (migrated !== 1) return `the migration's item ${migrated} times`
    return null
  } finally {
    spyRandom.mockRestore()
    vi.clearAllTimers()
    // (here, with no page, each document waits for a server mirror: none comes)
    delete G.__qat_sync_wait
  }
}

/** the events of a failing run, fewer while it still fails the same way */
async function minimize(n: number, evs: Ev[], seed: number, failure: string): Promise<Ev[]> {
  const kind = failure.split(':')[0]
  const same = async (e: Ev[]) => (await run(n, e, seed))?.split(':')[0] === kind
  let cur = evs
  for (let size = Math.ceil(cur.length / 2); size >= 1; size = Math.floor(size / 2))
    for (let i = 0; i < cur.length; ) {
      const next = [...cur.slice(0, i), ...cur.slice(i + size)]
      if (next.length && (await same(next))) cur = next
      else i += size
    }
  return cur
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  // (shared() connects where there is a WebSocket and a page; its socket here is the run's)
  G.location = new URL('http://app.test/')
  G.WebSocket = function () {}
})
afterEach(() => {
  vi.useRealTimers()
  delete G.location
  delete G.WebSocket
})

describe('@qatjs/core/sync fuzz', () => {
  const cases = (() => {
    try {
      return readdirSync(corpus).filter((f) => f.endsWith('.json')).map((f) => ({ file: f, ...JSON.parse(readFileSync(join(corpus, f), 'utf8')) }))
    } catch {
      return []
    }
  })()
  for (const c of cases)
    it(`corpus: ${c.file} (${c.found})`, async () => {
      expect(await run(c.n, c.events, c.seed)).toBe(null)
    })

  for (const n of [2, 3, 5, 8])
    it(
      `${n} clients, ${ITER} seeded runs: one document, the migration once`,
      async () => {
        for (let s = 1; s <= ITER; s++) {
          const seed = n * 1_000_003 + s
          const evs = events(seed)
          const failure = await run(n, evs, seed)
          if (!failure) continue
          const small = await minimize(n, evs, seed, failure)
          const found = (await run(n, small, seed)) ?? failure
          mkdirSync(corpus, { recursive: true })
          const file = join(corpus, `n${n}-seed${seed}.json`)
          writeFileSync(file, JSON.stringify({ n, seed, found, events: small }, null, 1) + '\n')
          throw new Error(`seed ${seed} (n = ${n}): ${found} — ${small.length} events, saved to ${file}`)
        }
      },
      ITER * 2_000,
    )
})
