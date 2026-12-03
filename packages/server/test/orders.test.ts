// The live hub under every order of the same events (D370): a value that changes while its key is
// being resolved, a resolve that fails, the page's keys set again, the session closed — each
// resolve a wait the order ends. What the page was pushed last is what the value is, and a session
// that closed is pushed nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orders, replay, said, type Scenario } from '../../test/test/orders'
import { live } from '../src/live'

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

const KEY = JSON.stringify(['stock', '5'])
const turns = async () => {
  for (let j = 0; j < 3; j++) await new Promise((ok) => setImmediate(ok))
}
const scenario = (o: { close?: boolean; keys?: boolean } = {}) => (s: Scenario) => {
  let stock = 1
  let n = 0
  let open = false
  let closed = false
  let subscribed = true
  let late = 0
  const pushed: any[] = []
  // (the value is read when the resolve is answered: a query that was on its way when the row changed)
  const hub = live({ resolve: { stock: () => (open ? stock : s.defer(`resolve ${++n}`, () => stock)) } })
  // (what was pushed since the page last asked for the key, and what was pushed while it did not want it)
  let since = 0
  let unasked = 0
  const ses = hub.connect(new Request('http://x/__qat/live'), (d) => (closed ? late++ : (subscribed || d.startsWith('{') || unasked++, pushed.push(JSON.parse(d)))))
  ses.keys([KEY])
  s.step('the value becomes 2', () => ((stock = 2), hub.changed('stock', '5')))
  s.step('the value becomes 3', () => ((stock = 3), hub.changed('stock')))
  if (o.close) s.step('the page goes', () => ((closed = true), ses.close()))
  if (o.keys) {
    s.step('the page drops the key', () => ((subscribed = false), ses.keys([])), { when: () => !closed })
    s.step('the page asks for the key again', () => ((subscribed = true), (since = pushed.length), ses.keys([KEY])), { when: () => !closed && !subscribed })
  }
  s.step('timer', () => void vi.advanceTimersToNextTimer(), { when: () => vi.getTimerCount() > 0, times: 4 })
  s.always('a session that closed is pushed nothing', () => expect(late).toBe(0))
  s.always('a closed session is not held', () => expect(hub.sessions).toBe(closed ? 0 : 1))
  s.atEnd('the value pushed last is the value now', () => {
    if (closed || !subscribed) return
    // (since it last asked for the key: a key asked for again is pushed its value, as a new one is)
    const values = pushed.slice(since).filter(Array.isArray).flat().filter((p: any) => p[0] == KEY)
    expect(values.at(-1)?.[1]).toBe(stock)
  })
  s.always('a key the page dropped is not pushed', () => expect(unasked).toBe(0))
  s.atEnd('no timer is left for a session that closed', () => {
    if (closed) expect(vi.getTimerCount()).toBe(0)
  })
  return async () => {
    // (the resolver answers from now on; the hub's own timers are all there is)
    open = true
    for (let i = 0; i < 20 && vi.getTimerCount(); i++) vi.advanceTimersToNextTimer(), await turns()
  }
}

describe('@qatjs/server/live: every order of a change, a resolve and a close', () => {
  it('two changes while the key is resolved, a resolve that fails: what is pushed last is the value', async () => {
    const r = await orders(scenario(), { name: 'live: changes' })
    expect(said(r)).toBe('')
  })
  it('the page going at any point of it: nothing is pushed after, and no timer is left', async () => {
    const r = await orders(scenario({ close: true }), { name: 'live: close' })
    expect(said(r)).toBe('')
  })
  it('the key dropped and asked for again while it is resolved', async () => {
    const r = await orders(scenario({ keys: true }), { name: 'live: keys' })
    expect(said(r)).toBe('')
  })
  it('the order found: a session that closed while its key was resolved is not pushed the value (D370)', async () => {
    expect(said(await replay(scenario({ close: true }), ['timer', 'the page goes', 'resolve 1 ok']))).toBe('')
  })
  it('the order found: a key dropped while it was resolved is not pushed, and asked for again it is pushed its value (D370)', async () => {
    expect(said(await replay(scenario({ keys: true }), ['timer', 'the page drops the key', 'resolve 1 ok']))).toBe('')
    // (its value was kept as the last one pushed: asked for again at that value, nothing came)
    expect(said(await replay(scenario({ keys: true }), ['the value becomes 2', 'the value becomes 3', 'timer', 'the page drops the key', 'resolve 1 ok', 'the page asks for the key again']))).toBe('')
  })
})
