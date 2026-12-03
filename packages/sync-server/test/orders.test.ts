// The relay under every order of the same events (D370): its saves answered or refused, its timers,
// a client's writes and its close, a room's load that takes its time. What it told a writer it had
// taken is in the store once flush() answers, in the order taken — for a store that is given the
// whole room (memory's shape) and for one given only what was added (Postgres, a stand-in client).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orders, replay, said, type Scenario } from '../../test/test/orders'
import { memory, postgres, relay, type Op, type PgClient, type Saved, type Store } from '../src/index'

// (a search of every order is counted, not timed: the time is the machine's, and a run beside
// many others took longer than a test is given)
vi.setConfig({ testTimeout: 60_000 })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const op = (id: string): Op => [id, 1, '0.', '', id]
/** a client's socket: what the relay sent it, and whether the relay closed it */
const socket = () => {
  const got: any[] = []
  const s = { got, code: 0, send: (d: string) => void got.push(JSON.parse(d)), close: (code?: number) => void (s.code = code ?? 1000) }
  return s
}
/** the ids the relay confirmed to this socket, in the order it did */
const confirmed = (s: ReturnType<typeof socket>) => s.got.filter((m) => m[0] == 'o').flatMap((m) => m[1].map((x: Op) => x[0]))
/** the relay's timers as a step: the next one fires (a save's 50 ms, a refused save's wait) */
const timers = (s: Scenario, times = 3) => s.step('timer', () => void vi.advanceTimersToNextTimer(), { when: () => vi.getTimerCount() > 0, times })

/** a store given the whole room, each save a wait the order ends (what it writes is read as the save is called) */
const whole = (s: Scenario, o: { load?: boolean; before?: Saved } = {}) => {
  const m = memory()
  let n = 0
  const gate = { open: false }
  const store: Store = {
    load: async (r) => (o.load && (await s.defer('the load', undefined, { fails: false })), m.load(r)),
    save: async (r, saved, added) => {
      const copy = { version: saved.version, ops: [...saved.ops] }
      if (!gate.open) await s.defer(`save ${++n}`)
      await m.save(r, copy, added)
    },
  }
  return { store, gate, read: async () => (await m.load('doc')) ?? { version: 0, ops: [] }, seed: () => (o.before ? m.save('doc', o.before, o.before.ops) : undefined) }
}
/** Postgres as the relay's own store asks it: the room's row is the wait (answered or refused), each operation a row at its place */
const pg = (s: Scenario, o: { refuse?: number } = {}) => {
  const rows = new Map<number, string>()
  let version = 0
  let n = 0
  let refuse = o.refuse ?? 0
  const gate = { open: false }
  const client: PgClient = {
    async query(text, v = []) {
      if (text.startsWith('select version')) return { rows: version ? [{ version }] : [] }
      if (text.startsWith('select op')) return { rows: [...rows].sort((a, b) => a[0] - b[0]).map(([, x]) => ({ op: JSON.parse(x) })) }
      if (text.startsWith('insert into qat_sync_rooms')) {
        if (!gate.open) await s.defer(`save ${++n}`)
        version = Math.max(version, v[1] as number)
      }
      if (text.startsWith('insert into qat_sync_ops')) {
        // (the connection lost between two rows of one save)
        if (!gate.open && refuse && (v[1] as number) >= 1 && refuse-- > 0) throw new Error('the connection was lost')
        rows.has(v[1] as number) || rows.set(v[1] as number, v[2] as string)
      }
      return { rows: [] }
    },
  }
  return { store: postgres(client), gate, read: async () => ({ version, seqs: [...rows.keys()].sort((a, b) => a - b), ops: [...rows].sort((a, b) => a[0] - b[0]).map(([, x]) => JSON.parse(x) as Op) }) }
}
/** the timers that wait, run out (each may set the next: a refused save's wait, a room let go after it) */
const ranOut = async () => {
  for (let i = 0; i < 20 && vi.getTimerCount(); i++) {
    vi.advanceTimersToNextTimer()
    for (let j = 0; j < 3; j++) await new Promise((ok) => setImmediate(ok))
  }
}
/** the end of a run: the store answers from now on, and the relay is flushed (again, when a save still out is refused) */
const flushed = async (r: ReturnType<typeof relay>, gate: { open: boolean }) => {
  gate.open = true
  await r.flush().catch(() => r.flush())
  await ranOut()
}

for (const [kind, make] of [
  ['a store given the whole room', whole],
  ['Postgres', pg],
] as const)
  describe(`the relay, ${kind}: what it confirmed is in the store after flush()`, () => {
    const scenario = (o: { closes?: boolean; second?: boolean; flush?: boolean; alone?: boolean } = {}) => async (s: Scenario) => {
      const st = make(s)
      const r = relay({ store: st.store })
      const a = socket()
      const ca = r.join('doc', a)
      await ca.message(JSON.stringify(['j', 1, 0, [], 'a']))
      s.step('a writes 1', () => ca.message(JSON.stringify(['o', [op('1.a')]])))
      s.step('a writes 2', () => ca.message(JSON.stringify(['o', [op('2.a')]])))
      let here = true
      if (o.closes) s.step('a closes', () => ((here = false), ca.close()))
      if (o.flush) s.step('flush()', () => void r.flush().catch(() => {}))
      if (o.second) {
        const b = socket()
        const cb = r.join('doc', b)
        s.step('b joins with 1.b', () => cb.message(JSON.stringify(['j', 1, 0, [op('1.b')], 'b'])))
        s.step('b closes', () => cb.close())
      }
      timers(s)
      s.atEnd('every operation confirmed is in the store, in the order confirmed', async () => {
        const saved = await st.read()
        expect(saved.ops.map((x) => x[0])).toEqual(confirmed(a))
        if ('seqs' in saved) expect(saved.seqs).toEqual(saved.ops.map((_, i) => i))
        expect(saved.version).toBe(1)
      })
      s.atEnd('a room nobody holds has left memory, one that is held has not', () => expect(r.rooms).toBe(here ? 1 : 0))
      // (`alone`: no flush() at the end — the store answers again, and the relay's own timers are all there is)
      return o.alone ? async () => ((st.gate.open = true), await ranOut()) : () => flushed(r, st.gate)
    }
    it('two writes, the saves answered or refused, the timers — every order', async () => {
      const r = await orders(scenario(), { name: `${kind}: two writes` })
      expect(said(r)).toBe('')
      expect(r.capped).toBe(false)
      expect(r.runs).toBeGreaterThan(50)
    })
    it('and the writer closing at any point of it', async () => {
      const r = await orders(scenario({ closes: true }), { max: 800, walks: 200, name: `${kind}: the writer closes` })
      expect(said(r)).toBe('')
    })
    it('by the relay’s own timers, with no flush() at the end — and one in the middle that may be refused', async () => {
      const r = await orders(scenario({ flush: true, alone: true, closes: true }), { max: 800, walks: 300, name: `${kind}: its own timers` })
      expect(said(r)).toBe('')
    })
    it('the order found: a room let go while flush() saves it leaves memory when that save ends (D370)', async () => {
      // (the room's own save ended first and found flush()'s on its way: it stayed; flush()'s ended and let nothing go)
      expect(said(await replay(scenario({ flush: true, alone: true, closes: true }), ['a writes 1', 'a writes 2', 'a closes', 'flush()', 'save 1 ok', 'save 2 ok']))).toBe('')
    })
    it('the order found: a save flush() made and the store refused is made again by the relay (D370)', async () => {
      // (flush() had cleared the timer: with no write after it, what was refused was never saved)
      expect(said(await replay(scenario({ flush: true, alone: true }), ['a writes 1', 'a writes 2', 'flush()', 'save 1 fails']))).toBe('')
      expect(said(await replay(scenario({ flush: true, alone: true, closes: true }), ['a closes', 'flush()', 'save 1 ok', 'save 2 fails']))).toBe('')
    })
    it('and a second client that joins with a write of its own, and leaves', async () => {
      const r = await orders(scenario({ second: true }), { max: 800, walks: 300, name: `${kind}: a second client` })
      expect(said(r)).toBe('')
    })
  })

describe('the relay: a room whose load takes its time', () => {
  const before: Saved = { version: 1, ops: [op('0.z')] }
  const slow = (o: { flush?: boolean; version?: number } = {}) => async (s: Scenario) => {
    const st = whole(s, { load: true, before })
    await st.seed()
    const r = relay({ store: st.store })
    const v = o.version ?? 1
    const a = socket()
    const b = socket()
    const ca = r.join('doc', a)
    const cb = r.join('doc', b)
    let here = true
    // (a socket that closed sends nothing after: its join is sent while it is here, and read when the room is)
    s.step('a sends its join', () => void ca.message(JSON.stringify(['j', v, 0, [], 'a'])), { when: () => here })
    s.step('a closes', () => ((here = false), ca.close()))
    s.step('b sends its join', () => void cb.message(JSON.stringify(['j', v, 0, [], 'b'])))
    if (o.flush) s.step('flush()', () => void r.flush().catch(() => {}))
    timers(s)
    s.always('the store keeps what it had', async () => expect((await st.read()).ops.map((x) => x[0])).toContain('0.z'))
    s.atEnd('who closed is no peer of the room', async () => {
      const joined = (x: ReturnType<typeof socket>) => x.got.some((m) => m[0] == 'w')
      expect((await r.inspect('doc')).clients).toBe((here && joined(a) ? 1 : 0) + (joined(b) ? 1 : 0))
    })
    s.atEnd('a version nobody migrated is migrated by one who is here', () => {
      if (v < 2 || !b.got.some((m) => m[0] == 'w')) return
      const asked = (x: ReturnType<typeof socket>) => x.got.some((m) => (m[0] == 'w' && m[2] == 1) || m[0] == 'm')
      expect(asked(b) || (here && asked(a))).toBe(true)
    })
    return () => flushed(r, st.gate)
  }
  it('two clients join while it loads and one leaves, in every order: who left is no peer', async () => {
    const r = await orders(slow(), { name: 'slow load' })
    expect(said(r)).toBe('')
    expect(r.capped).toBe(false)
  })
  it('and of a newer version: the migration is asked of one who is still here', async () => {
    const r = await orders(slow({ version: 2 }), { name: 'slow load, a newer version' })
    expect(said(r)).toBe('')
  })
  it('the order found: a client that closed while the room was being read is not joined when it is (D370)', async () => {
    expect(said(await replay(slow(), ['a sends its join', 'a closes']))).toBe('')
    // (and it was the one asked to migrate: nobody who stayed was)
    expect(said(await replay(slow({ version: 2 }), ['a sends its join', 'a closes']))).toBe('')
  })
  it('the order found: flush() before the room is read, its save answered after (D370)', async () => {
    expect(said(await replay(slow({ flush: true }), ['flush()', 'the load ok', 'save 1 ok']))).toBe('')
  })
  it('flush() while it loads does not save the room as it is before its log is read', async () => {
    const r = await orders(slow({ flush: true }), { max: 1000, walks: 300, name: 'slow load, flush()' })
    expect(said(r)).toBe('')
  })
})
