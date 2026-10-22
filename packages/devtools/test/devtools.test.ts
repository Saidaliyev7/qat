// @vitest-environment happy-dom
// @qat/devtools (Phase 8 §6.3, B2/B3): the registry the compiler's hooks fill (here called by hand,
// as compiled output calls them), snapshot / patch / restore, redaction, the action log's bounds
// and replay's pause on the first onError. The shop's round trip is packages/toolchain/test/devtools-shop.test.ts.
import { component, on, render, signal } from 'qat'
import { store } from '@qat/store'
import { validate } from '@qat/schemas'
import { describe, expect, it } from 'vitest'
import { actions, configure, lastWriter, onAction, patch, report, restore, snapshot } from '../src/index'
import { hot } from '../src/hot'
import { replay } from '../src/replay'

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
/** a button whose click runs `fn` as the handler `id` (what `on:click={fn}` compiles to here) */
function button(file: string, id: string, fn: () => void, cls = id.replace(/\W+/g, '-')) {
  const b = document.createElement('button')
  b.className = cls
  on(b, 'click', hot.h(file, id, fn))
  document.body.append(b)
  return b
}

describe('the registry and snapshot()', () => {
  it('module signals and global stores by graph id; component state per instance; schema snapshot v1', () => {
    const count = hot.signal('src/count.js', 'count', signal, 2)
    hot.store('src/cart.js', 'cart', store, { name: 'cart-a', state: { items: [{ id: 'a', qty: 1 }], coupon: '' } })
    const Counter = hot.c('src/counter.qx', 'Counter', () => {
      const n = hot.s('n', 'number', () => signal(5))
      return document.createTextNode(String(n()))
    })
    const dispose = render(() => [component(Counter, {}), component(Counter, {})], document.body)
    count.set(3)
    const s = snapshot()
    expect(validate(s)).toEqual([])
    expect(s.signals).toMatchObject({ 'src/count.js#count': 3, 'src/cart.js#cart.items': [{ id: 'a', qty: 1 }], 'src/cart.js#cart.coupon': '' })
    const counters = s.instances.filter((i) => i.component === 'src/counter.qx#Counter')
    expect(counters.map((i) => [i.n, i.signals])).toEqual([
      [0, { 'src/counter.qx#Counter.n': 5 }],
      [1, { 'src/counter.qx#Counter.n': 5 }],
    ])
    // (an unmounted instance leaves the snapshot)
    dispose()
    expect(snapshot().instances.filter((i) => i.component === 'src/counter.qx#Counter')).toEqual([])
  })

  it('a value holding a DOM node or a function is listed as opaque, not serialized', () => {
    hot.signal('src/refs.js', 'el', signal, { node: document.createElement('div') })
    const s = snapshot()
    expect(s.signals).not.toHaveProperty('src/refs.js#el')
    expect(s.opaque).toContain('src/refs.js#el')
  })
})

describe('patch() and restore()', () => {
  it('a devtools edit is a patch, applied through restore — patch() itself writes nothing', async () => {
    const theme = hot.signal('src/theme.js', 'theme', signal, 'light')
    const p = patch('src/theme.js#theme', 'dark')
    expect(p).toEqual({ $schema: 'https://qat.dev/schema/snapshot/v1.json', version: 1, patch: true, signals: { 'src/theme.js#theme': 'dark' } })
    expect(validate(p)).toEqual([])
    expect(theme()).toBe('light')
    await restore(p)
    expect(theme()).toBe('dark')
    expect(() => patch('src/nope.js#x', 1)).toThrow(/no live signal/)
  })

  it('a patch names a component instance by component and ordinal; a store field and a form field too', async () => {
    let second: any
    const Box = hot.c('src/box.qx', 'Box', () => {
      const v = hot.s('v', 'number', () => signal(0))
      second = v
      return document.createTextNode('')
    })
    const dispose = render(() => [component(Box, {}), component(Box, {})], document.body)
    await restore(patch('src/box.qx#Box.v', 9, { instance: 1 }))
    expect(second()).toBe(9)
    const s = hot.store('src/prefs.js', 'prefs', store, { name: 'prefs', state: { size: 1 } })
    await restore(patch('src/prefs.js#prefs.size', 3))
    expect(s.size()).toBe(3)
    dispose()
  })

  it('restore(snapshot) gives instances created later their state, matched by component and URL', async () => {
    const T = hot.c('src/later.qx', 'Later', () => {
      const v = hot.s('v', 'string', () => signal('initial'))
      const t = document.createElement('i')
      t.className = 'later'
      t.textContent = v()
      return t
    })
    const url = location.pathname + location.search
    const snap: any = { ...snapshot(), instances: [{ component: 'src/later.qx#Later', at: url, n: 0, signals: { 'src/later.qx#Later.v': 'restored' } }], router: null }
    const done = restore(snap)
    // (created while the restore is pending: it gets the snapshot's value at setup, before its first render)
    const dispose = render(() => component(T, {}), document.body)
    await done
    expect(document.querySelector('.later')!.textContent).toBe('restored')
    dispose()
  })
})

describe('redaction', () => {
  it('store({ redact }) and report({ redact }): values absent everywhere, ids listed', async () => {
    const session = hot.store('src/session.js', 'session', store, { name: 'session', state: { user: 'ada', token: 'secret-1' }, redact: ['token'] })
    const b = button('src/login.qx', 'Login.on:click<button>', () => session.token.set('secret-2'))
    b.click()
    const s = snapshot()
    expect(s.signals['src/session.js#session.user']).toBe('ada')
    expect(s.signals).not.toHaveProperty('src/session.js#session.token')
    expect(s.redacted).toContain('src/session.js#session.token')
    // the action log keeps the write, without its value
    const e = lastWriter('src/session.js#session.token')!
    expect(e).toMatchObject({ signal: 'src/session.js#session.token', handler: 'src/login.qx#Login.on:click<button>', from: 'click', redacted: true })
    expect(e).not.toHaveProperty('value')
    // the report's hook adds ids; nothing of either value is anywhere in it
    const r = report({ redact: ['src/session.js#session.user'] })
    expect(validate(r)).toEqual([])
    const text = JSON.stringify(r)
    for (const secret of ['secret-1', 'secret-2', '"ada"']) expect(text).not.toContain(secret)
    expect(r.redacted).toEqual(expect.arrayContaining(['src/session.js#session.token', 'src/session.js#session.user']))
    expect(r.sequence!.start!.redacted).toEqual(expect.arrayContaining(['src/session.js#session.token', 'src/session.js#session.user']))
    expect(Object.keys(r.sequence!.expect)).not.toContain('src/session.js#session.token')
    b.remove()
  })

  it('what is typed into a password field never enters the log', () => {
    const pw = hot.signal('src/pw.js', 'pw', signal, '')
    const input = document.createElement('input')
    input.type = 'password'
    on(input, 'input', hot.h('src/pw.qx', 'Pw.bind:value<input>', (e: any) => pw.set(e.target.value)))
    document.body.append(input)
    input.value = 'hunter2'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(pw()).toBe('hunter2')
    expect(JSON.stringify(actions())).not.toContain('hunter2')
    expect(lastWriter('src/pw.js#pw')).toMatchObject({ redacted: true, from: 'input' })
    input.remove()
  })
})

describe('the action log', () => {
  it('entries name the signal, the handler, the event and its target; onAction sees each one', async () => {
    const n = hot.signal('src/n.js', 'n', signal, 0)
    const seen: string[] = []
    const off = onAction((e) => seen.push(e.signal))
    const b = button('src/n.qx', 'N.on:click<button>', () => n.set(n() + 1), 'inc')
    b.click()
    off()
    b.click()
    expect(seen).toEqual(['src/n.js#n'])
    expect(lastWriter('src/n.js#n')).toMatchObject({ signal: 'src/n.js#n', handler: 'src/n.qx#N.on:click<button>', from: 'click', target: 'button.inc', value: 2 })
    // (a write after the event's task — a response, a timer — is not the user's: not logged)
    await tick()
    const before = actions().length
    n.set(10)
    expect(actions().length).toBe(before)
    b.remove()
  })

  it('a ring buffer: at most 200 entries, at most 64 kB', () => {
    const n = hot.signal('src/ring.js', 'ring', signal, 0)
    const b = button('src/ring.qx', 'Ring.on:click<button>', () => n.set(n() + 1), 'ring')
    for (let i = 0; i < 300; i++) b.click()
    expect(actions().length).toBe(200)
    expect(actions()[199].value).toBe(300)
    expect(actions()[0].value).toBe(101)
    // large values: the 64 kB bound holds before the count does
    const big = hot.signal('src/big.js', 'big', signal, [] as string[])
    const c = button('src/big.qx', 'Big.on:click<button>', () => big.set(Array.from({ length: 5 }, (_, i) => `${i}`.padEnd(76, 'x') + Math.random())), 'big')
    for (let i = 0; i < 300; i++) c.click()
    const size = actions().reduce((t, e) => t + JSON.stringify(e).length, 0)
    expect(size).toBeLessThanOrEqual(64 * 1024)
    expect(actions().length).toBeLessThan(200)
    // (configure() changes the bounds)
    configure({ entries: 10 })
    expect(actions().length).toBe(10)
    configure({ entries: 200, bytes: 64 * 1024 })
    b.remove()
    c.remove()
  })

  it('report(): the snapshot, the errors, the user agent and the log as a sequence v1 from its start state', () => {
    const n = hot.signal('src/rep.js', 'rep', signal, 0)
    const b = button('src/rep.qx', 'Rep.on:click<button>', () => n.set(n() + 1), 'rep')
    b.click()
    const r = report()
    expect(validate(r)).toEqual([])
    expect(validate(r.sequence)).toEqual([])
    expect(r.userAgent).toBe(navigator.userAgent)
    expect(Array.isArray(r.errors)).toBe(true)
    const last = r.sequence!.steps.at(-1)!
    expect(last).toMatchObject({ kind: 'event', event: 'click', target: 'button.rep', handler: 'src/rep.qx#Rep.on:click<button>', writes: [{ signal: 'src/rep.js#rep', value: 1 }] })
    expect(r.sequence!.expect['src/rep.js#rep']).toBe(1)
    b.remove()
  })
})

describe('replay()', () => {
  it('performs the steps with their timing and pauses on the first onError', async () => {
    const n = hot.signal('src/boom.js', 'boom', signal, 0)
    const b = button(
      'src/boom.qx',
      'Boom.on:click<button>',
      () => {
        n.set(n() + 1)
        if (n() === 2) throw new Error('boom at 2')
      },
      'boom',
    )
    const step = (at: number) => ({ at, kind: 'event' as const, event: 'click', target: 'button.boom', handler: 'src/boom.qx#Boom.on:click<button>' })
    const seq = { $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1 as const, start: null, url: '/', steps: [step(0), step(30), step(60)], expect: {} }
    expect(validate(seq)).toEqual([])
    const t0 = Date.now()
    const r = await replay(seq)
    expect(r).toEqual({ done: 2, paused: { step: 1, error: 'boom at 2' } })
    // (the third click never ran; the second came after its recorded delay)
    expect(n()).toBe(2)
    expect(Date.now() - t0).toBeGreaterThanOrEqual(25)
    // without the pause, every step runs
    n.set(0)
    expect(await replay(seq, { continueOnError: true, timing: 'fast' })).toEqual({ done: 3 })
    expect(n()).toBe(3)
    b.remove()
  })

  it('a step whose target never appears stops the replay', async () => {
    const seq = { $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1 as const, start: null, url: '/', steps: [{ at: 0, kind: 'event' as const, event: 'click', target: 'button.never' }], expect: {} }
    const r = await replay(seq, { timing: 'fast' })
    expect(r.missing).toEqual({ step: 0, target: 'button.never' })
  }, 10_000)
})
