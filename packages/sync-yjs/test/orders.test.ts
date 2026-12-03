// @vitest-environment happy-dom
// A Yjs room under every order of the same events (D370): its socket opening or dropping, the
// relay's messages arriving (also after close(): a socket that is closing still delivers what was
// on its way), the reconnect's timer, an edit, close(). Through @qatjs/sync-server's own relay, in
// process; each delivery is a step. Open, every edit reaches the relay once the network is back;
// closed, the room does nothing more — no socket, no status, nothing put in its document.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { relay } from '../../sync-server/src/index'
import { orders, replay, said, type Scenario } from '../../test/test/orders'
import { yjs } from '../src/index'

// (a search of every order is counted, not timed: the time is the machine's, and a run beside
// many others took longer than a test is given)
vi.setConfig({ testTimeout: 60_000 })

const G = globalThis as any
const WS = G.WebSocket
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  // (the jitter of a reconnect's wait, and the room's own id: the same each run)
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  G.WebSocket = WS
})
const turns = async () => {
  for (let j = 0; j < 3; j++) await new Promise((ok) => setImmediate(ok))
}
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

type Sock = { readyState: number; inbox: string[]; open(): void; drop(): void; deliver(): void }
const scenario = (o: { close?: boolean; edits?: boolean } = {}) => (s: Scenario) => {
  const R = relay()
  const socks: Sock[] = []
  let closed: { sockets: number; status: string; text: string } | null = null
  // (a socket as the platform's is: connecting, then open or closed; closing, it still delivers)
  G.WebSocket = class {
    readyState = 0
    inbox: string[] = []
    onopen?: () => void
    onmessage?: (m: { data: string }) => void
    onclose?: (e: { code: number }) => void
    conn?: ReturnType<typeof R.join>
    constructor() {
      const i = socks.push(this) - 1
      s.step(`socket ${i + 1} opens`, () => this.open(), { when: () => this.readyState == 0 })
      s.step(`socket ${i + 1} drops`, () => this.drop(), { when: () => this.readyState < 3 })
      s.step(`socket ${i + 1} gets a message`, () => this.deliver(), { when: () => this.inbox.length > 0 && (this.readyState == 1 || this.readyState == 2), times: 4 })
    }
    open() {
      this.readyState = 1
      this.conn = R.join('doc', { send: (d) => void this.inbox.push(d), close: () => this.drop() })
      this.onopen?.()
    }
    deliver() {
      this.onmessage?.({ data: this.inbox.shift()! })
    }
    send(d: string) {
      void this.conn?.message(d)
    }
    close() {
      if (this.readyState < 2) this.readyState = 2
    }
    drop() {
      if (this.readyState == 3) return
      this.readyState = 3
      this.conn?.close()
      this.onclose?.({ code: 1006 })
    }
  }
  const doc = new Y.Doc()
  const room = yjs('doc', { doc })
  const text = doc.getText('body')
  if (o.edits !== false) {
    s.step('an edit', () => text.insert(0, 'a'), { when: () => !closed })
    s.step('another edit', () => text.insert(text.length, 'b'), { when: () => !closed })
  }
  if (o.close) s.step('close()', () => (room.close(), (closed = { sockets: socks.length, status: room.status(), text: text.toString() })))
  s.step('timer', () => void vi.advanceTimersToNextTimer(), { when: () => vi.getTimerCount() > 0, times: 3 })
  s.always('a closed room opens no socket, keeps its status and puts nothing in its document', () => {
    if (closed) expect({ sockets: socks.length, status: room.status(), text: text.toString() }).toEqual(closed)
  })
  // (a reconnect that waited when the room closed runs out and does nothing: no timer sets another)
  s.atEnd('a closed room’s timers run out', () => {
    if (closed) expect(vi.getTimerCount()).toBe(0)
  })
  s.atEnd('open, every edit is in the relay’s log, and the room says open', async () => {
    if (closed) return
    const there = new Y.Doc()
    for (const op of R.snapshot('doc')[0]) Y.applyUpdate(there, bytes(op[1] as string))
    expect(there.getText('body').toString()).toBe(text.toString())
    expect(room.status()).toBe('open')
  })
  return async () => {
    // (the network is back: every socket opens, every message arrives, each timer runs — until nothing moves)
    for (let i = 0; i < 30; i++) {
      const last = socks.at(-1)!
      if (closed && socks.some((x) => x.readyState < 3)) socks.forEach((x) => x.drop())
      else if (closed && vi.getTimerCount()) vi.advanceTimersToNextTimer()
      else if (closed) break
      else if (last.readyState == 0) last.open()
      else if (last.inbox.length && last.readyState == 1) last.deliver()
      else if (vi.getTimerCount()) vi.advanceTimersToNextTimer()
      else break
      await turns()
    }
  }
}

describe('@qatjs/sync-yjs: every order of a socket, a timer, a message and close()', () => {
  it('edits while the socket opens, drops and opens again: each reaches the relay', async () => {
    const r = await orders(scenario(), { max: 1500, walks: 300, name: 'yjs: edits' })
    expect(said(r)).toBe('')
  })
  it('close() at any point of it: no socket after, no status, nothing put in the document', async () => {
    const r = await orders(scenario({ close: true }), { max: 1500, walks: 500, name: 'yjs: close' })
    expect(said(r)).toBe('')
  })
  it('the order found: a message that arrives on the closing socket after close() changes nothing (D370)', async () => {
    // (the relay's welcome, on its way when the room closed: the closed room said 'open')
    expect(said(await replay(scenario({ close: true }), ['socket 1 drops', 'an edit', 'timer', 'socket 2 opens', 'close()', 'socket 2 gets a message', 'socket 2 gets a message']))).toBe('')
  })
  it('the wait before a reconnect doubles while the relay is away, to 10 s, and starts again once a socket opens (D370)', async () => {
    // (each socket began at 500 ms again: the wait was 1 s every time, for as long as the relay was away)
    const waits: number[] = []
    const made: any[] = []
    G.WebSocket = class {
      readyState = 0
      onopen?: () => void
      onclose?: (e: { code: number }) => void
      constructor() {
        made.push(this)
      }
      send() {}
      close() {}
    }
    const set = vi.spyOn(globalThis, 'setTimeout')
    const room = yjs('away')
    const fail = () => {
      made.at(-1).onclose({ code: 1006 })
      waits.push(set.mock.calls.at(-1)![1] as number)
      vi.advanceTimersToNextTimer()
    }
    for (let i = 0; i < 6; i++) fail()
    // (the jitter is 0.75 of the wait here)
    expect(waits.map((w) => w / 0.75)).toEqual([1000, 2000, 4000, 8000, 10000, 10000])
    made.at(-1).readyState = 1
    made.at(-1).onopen()
    fail()
    expect(waits.at(-1)! / 0.75).toBe(1000)
    room.close()
  })
})
