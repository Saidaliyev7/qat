// @vitest-environment happy-dom
// @qatjs/devtools (Phase 8 §6.3, B2/B3): the registry the compiler's hooks fill (here called by hand,
// as compiled output calls them), snapshot / patch / restore, redaction, the action log's bounds
// and replay's pause on the first onError. The shop's round trip is packages/toolchain/test/devtools-shop.test.ts.
import { component, effect, on, render, signal } from '@qatjs/core'
import { createLoad } from '@qatjs/load'
import { store } from '@qatjs/store'
import { validate } from '@qatjs/schemas'
import { describe, expect, it, vi } from 'vitest'

/** console.error's output, switchable — installed before @qatjs/devtools wraps console.error (its wrapper must stay) */
const quiet = vi.hoisted(() => {
  const state = { on: false }
  const real = console.error
  console.error = (...a: unknown[]) => void (state.on || real(...a))
  return state
})
import { type Entry, actions, configure, lastWriter, onAction, patch, report, restore, routeLoad, snapshot } from '../src/index'
import { hot } from '../src/hot'
import { replay, replayInPage, resume } from '../src/replay'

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

  it('an entry keeps no removed element alive, nor what its handler closes over (14 C)', async () => {
    const v8 = await import('node:v8')
    const vm = await import('node:vm')
    v8.setFlagsFromString('--expose-gc')
    const gc = vm.runInNewContext('gc') as () => void
    const n = hot.signal('src/held.js', 'held', signal, 0)
    let collected = 0
    const gone = new FinalizationRegistry(() => collected++)
    for (let i = 0; i < 3; i++) {
      // (a component's whole state, reachable from its button's handler only)
      const big = { lines: new Array(1000).fill(i) }
      const b = button('src/held.qx', 'Held.on:click<button>', () => n.set(n() + big.lines.length), 'held')
      gone.register(b, i)
      b.click()
      b.remove()
    }
    expect(actions().filter((e) => e.signal === 'src/held.js#held')).toHaveLength(3)
    // (a new job, then the collector: a WeakRef made in a job keeps its target until the job ends)
    // (all but the last: happy-dom may still hold its last event's target — the log holds none)
    for (let i = 0; i < 5 && collected < 2; i++) await tick(), gc(), await tick()
    expect(collected).toBeGreaterThanOrEqual(2)
    // (and the entries still name their targets: by their own part, the elements being gone)
    expect(actions().filter((e) => e.signal === 'src/held.js#held').map((e) => e.target)).toEqual(['button.held', 'button.held', 'button.held'])
  })

  it("the devtools drawer's own events are not the app's: time travel and edits in it log nothing", async () => {
    const n = hot.signal('src/travel.js', 'travel', signal, 0)
    const b = button('src/travel.qx', 'Travel.on:click<button>', () => n.set(n() + 1), 'travel')
    b.click()
    const snap = snapshot()
    b.click()
    await tick()
    const before = actions().length
    // (the drawer, <qat-devtools>: its panel is in a shadow root, where a browser retargets the event
    // to the drawer; happy-dom does not, so here the panel's controls are its children — the shadow
    // case runs in the shop's devtools e2e suite)
    const drawer = document.createElement('qat-devtools')
    const range = document.createElement('input')
    range.type = 'range'
    range.addEventListener('input', () => void restore(snap))
    const edit = document.createElement('button')
    edit.addEventListener('click', () => n.set(5))
    drawer.append(range, edit)
    document.body.append(drawer)
    for (let i = 0; i < 3; i++) range.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    edit.click()
    await tick()
    expect(n()).toBe(5)
    expect(actions().length).toBe(before)
    drawer.remove()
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

/** the selector as it was taken before D216's fix (a query of the document per ancestor): the strings must not change */
function reference(el: Element): string {
  const esc = (s: string) => s.replace(/([^\w-])/g, '\\$1')
  const parts: string[] = []
  for (let e: Element | null = el; e && e !== document.documentElement && e !== document.body; e = e.parentElement) {
    if (e.id) {
      parts.unshift('#' + esc(e.id))
      break
    }
    const name = e.getAttribute('name')
    let s = e.localName + (name && /^(input|select|textarea|button|form)$/.test(e.localName) ? `[name="${name.replace(/"/g, '\\"')}"]` : '')
    const cls = [...e.classList].slice(0, 2)
    if (cls.length) s += '.' + cls.map(esc).join('.')
    const p = e.parentElement
    if (p) {
      const same = [...p.children].filter((c) => c.localName === e!.localName)
      if (same.length > 1 && [...p.children].filter((c) => c.matches(s)).length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`
    }
    parts.unshift(s)
    try {
      if (document.querySelectorAll(parts.join(' > ')).length === 1) break
    } catch {
      break
    }
  }
  return parts.join(' > ') || el.localName
}

describe('the event target selector (D216)', () => {
  const page = () => {
    const main = document.createElement('main')
    main.className = 'page'
    main.innerHTML =
      '<p class="score"><button>+1</button></p><input name="q">' +
      Array.from({ length: 12 }, (_, i) => `<section class="c${i % 6} card" data-depth="1"><header><h3>t${i}</h3><button class="x">x</button></header><ul><li>a</li><li class="on">b</li><li>c</li></ul><form name="f${i % 2}"><input name="qty"><button name="go">go</button></form></section>`).join('') +
      '<div id="tail"><span>s</span><span class="a b c">t</span></div>' +
      // (a name with a quote is left out: happy-dom does not parse `[name="say \"hi\""]`)
      `<label><input name="say hi"></label><label><input name="say hi" class="é x:y"></label>` +
      '<div><div><span></span><span></span></div><div><span></span><b class="a"></b><b class="a b"></b></div></div>'
    document.body.append(main)
    return main
  }

  it('the same strings as a query per ancestor, for every element, and again after a move', async () => {
    const { selector } = await import('../src/index')
    const main = page()
    const all = [...main.querySelectorAll('*'), main]
    for (const el of all) expect(selector(el)).toBe(reference(el))
    // (the same again: nothing kept between calls)
    for (const el of all) expect(selector(el)).toBe(reference(el))
    // a move, a sibling made alike, an element removed: what the reference gives now
    main.append(main.querySelector('section')!)
    main.querySelectorAll('section')[3].className = main.querySelectorAll('section')[4].className
    main.querySelector('#tail')!.removeAttribute('id')
    for (const el of [...main.querySelectorAll('*')]) {
      const s = selector(el)
      expect(document.querySelectorAll(s).length === 1 ? document.querySelector(s) : el).toBe(el)
    }
    for (const el of [...main.querySelectorAll('section > *'), ...main.querySelectorAll('#tail *, div > span')]) expect(selector(el)).toBe(reference(el))
    main.remove()
  })

  it('taken when the log is read, not during the event: events query nothing', () => {
    const main = page()
    const n = hot.signal('src/lazy.js', 'lazy', signal, 0)
    const h3 = main.querySelectorAll('h3')[7]
    on(h3, 'click', hot.h('src/lazy.qx', 'Lazy.on:click<h3>', () => {}))
    const go = main.querySelectorAll<HTMLButtonElement>('button[name=go]')[5]
    on(go, 'click', hot.h('src/lazy.qx', 'Lazy.on:click<button>', () => n.set(n() + 1)))
    const target = reference(go)
    // (the document's queries, counted)
    const qsa = document.querySelectorAll.bind(document)
    const byTag = document.getElementsByTagName.bind(document)
    let queries = 0
    document.querySelectorAll = ((s: string) => (queries++, qsa(s))) as any
    document.getElementsByTagName = ((s: string) => (queries++, byTag(s))) as any
    try {
      h3.click()
      go.click()
      go.click()
      expect(queries).toBe(0)
      expect(lastWriter('src/lazy.js#lazy')).toMatchObject({ from: 'click', target, value: 2 })
      expect(queries).toBeGreaterThan(0)
    } finally {
      document.querySelectorAll = qsa as any
      document.getElementsByTagName = byTag as any
      main.remove()
    }
  })

  it('the element as it is when the log is read; its own part when it is gone', async () => {
    const n = hot.signal('src/later.js', 'later', signal, 0)
    const g = gate()
    const b = button(
      'src/later.qx',
      'Later.on:click<button>',
      async () => {
        hot.w(hot.k(), await g)
        n.set(1)
      },
      'later',
    )
    b.click()
    b.className = 'moved'
    g.open()
    await tick()
    expect(lastWriter('src/later.js#later')).toMatchObject({ target: 'button.moved', async: true, value: 1 })
    // (gone before the log is read: the tag and classes it had at the event)
    const c = button('src/later.qx', 'Later.on:click<button>', () => n.set(2), 'gone soon')
    c.click()
    c.remove()
    expect(lastWriter('src/later.js#later')).toMatchObject({ target: 'button.gone.soon', value: 2 })
    b.remove()
  })
})

/** a promise and its resolve, released by hand */
function gate<T = void>() {
  let open!: (v: T) => void
  const p = new Promise<T>((r) => (open = r))
  return Object.assign(p, { open })
}
const entriesOf = (id: string): Entry[] => actions().filter((e) => e.signal === id)

describe('writes after an await (D208 draft)', () => {
  // (what `await x` compiles to in dev and recording builds: `hot.w(hot.k(), await x)`)
  it('click → await → write: the write is logged under that click', async () => {
    const before = hot.signal('src/aw.js', 'before', signal, 0)
    const after = hot.signal('src/aw.js', 'after', signal, 0)
    const g = gate()
    const b = button(
      'src/aw.qx',
      'Aw.on:click<button>',
      async () => {
        before.set(1)
        hot.w(hot.k(), await g)
        after.set(1)
      },
      'aw',
    )
    b.click()
    // (the event's task is over: a plain write now would be nobody's)
    await tick(5)
    g.open()
    await tick()
    const [sync] = entriesOf('src/aw.js#before')
    const [late] = entriesOf('src/aw.js#after')
    expect(late).toMatchObject({ handler: 'src/aw.qx#Aw.on:click<button>', from: 'click', target: 'button.aw', seq: sync.seq, async: true })
    expect(late.after).toBeGreaterThanOrEqual(4)
    expect(sync.async).toBeUndefined()
    // (once the continuation's microtask is over, a write is nobody's again)
    const n = actions().length
    after.set(2)
    expect(actions().length).toBe(n)
    // the sequence: one step for the click, its late write marked
    const r = report()
    const step = r.sequence!.steps.find((s) => s.target === 'button.aw')!
    expect(step.writes).toEqual([
      { signal: 'src/aw.js#before', value: 1 },
      { signal: 'src/aw.js#after', value: 1, async: true },
    ])
    expect(validate(r.sequence)).toEqual([])
    b.remove()
  })

  it('two overlapping clicks on the same handler (and owner): each continuation writes under its own click', async () => {
    const started = hot.signal('src/ov.js', 'started', signal, 0)
    const done = hot.signal('src/ov.js', 'done', signal, 0)
    const gates = [gate(), gate()]
    let i = 0
    const b = button(
      'src/ov.qx',
      'Ov.on:click<button>',
      async () => {
        const k = i++
        started.set(k + 1)
        hot.w(hot.k(), await gates[k])
        done.set((k + 1) * 10)
        // (a second await in the same continuation keeps the same click)
        hot.w(hot.k(), await tick())
        done.set((k + 1) * 100)
      },
      'ov',
    )
    b.click()
    await tick(2)
    // the second starts before the first's continuation; the second resumes first
    b.click()
    await tick(2)
    gates[1].open()
    await tick()
    gates[0].open()
    await tick(5)
    const seqOf = (v: number) => entriesOf('src/ov.js#started').find((e) => e.value === v)!.seq
    expect(seqOf(1)).not.toBe(seqOf(2))
    const done1 = entriesOf('src/ov.js#done')
    // (the second click's continuation wrote first)
    expect(done1[0]).toMatchObject({ value: 20, seq: seqOf(2) })
    expect(Object.fromEntries(done1.map((e) => [e.value, e.seq]))).toEqual({ 10: seqOf(1), 100: seqOf(1), 20: seqOf(2), 200: seqOf(2) })
    // in the sequence, the clicks stay in their order, each with its own late writes
    const steps = report().sequence!.steps.filter((s) => s.handler === 'src/ov.qx#Ov.on:click<button>')
    expect(steps.map((s) => s.writes!.map((w) => w.value))).toEqual([
      [1, 10, 100],
      [2, 20, 200],
    ])
    b.remove()
  })

  it('two continuations resumed in the same microtask checkpoint: each its own click', async () => {
    const v = hot.signal('src/same.js', 'v', signal, '')
    const gs = [gate(), gate()]
    let i = 0
    const b = button(
      'src/same.qx',
      'Same.on:click<button>',
      async () => {
        const k = i++
        hot.w(hot.k(), await gs[k])
        v.set('click ' + (k + 1))
      },
      'same',
    )
    b.click()
    b.click()
    await tick(2)
    gs[1].open()
    gs[0].open()
    await tick()
    const es = entriesOf('src/same.js#v')
    expect(es.map((e) => e.value)).toEqual(['click 2', 'click 1'])
    expect(es[1].seq + 1).toBe(es[0].seq)
    b.remove()
  })

  it('the same through a load started by a click: what its response writes is logged under the click', async () => {
    const api = { calls: 0, gates: [] as ReturnType<typeof gate<{ name: string }>>[] }
    let setId!: (v: number) => void
    const Profile = hot.c('src/profile.qx', 'Profile', () => {
      const id = hot.s('id', 'number', () => signal(1))
      const name = hot.s('name', 'string', () => signal(''))
      // (a keyless load: it refetches when `id` changes)
      const user = hot.l('user', createLoad, () => {
        id()
        api.calls++
        const g = gate<{ name: string }>()
        api.gates.push(g)
        return g
      })
      // what reacts to the response writes the component's state
      effect(() => {
        const d = user.data()
        if (d) name.set(d.name)
      })
      setId = id.set
      return document.createTextNode('')
    })
    const dispose = render(() => component(Profile, {}), document.body)
    await tick()
    api.gates[0].open({ name: 'first' })
    await tick()
    // (the first response was no event's)
    expect(entriesOf('src/profile.qx#Profile.name')).toEqual([])
    const b = button('src/profile.qx', 'Profile.on:click<button>', () => setId(2), 'next')
    b.click()
    expect(api.calls).toBe(2)
    await tick(5)
    api.gates[1].open({ name: 'second' })
    await tick()
    const [idWrite] = entriesOf('src/profile.qx#Profile.id')
    const [nameWrite] = entriesOf('src/profile.qx#Profile.name')
    expect(nameWrite).toMatchObject({ value: 'second', handler: 'src/profile.qx#Profile.on:click<button>', from: 'click', target: 'button.next', seq: idWrite.seq, async: true })
    b.remove()
    dispose()
  })

  it("a continuation of nothing is nobody's, and an attribution ends after its window", async () => {
    const x = hot.signal('src/win.js', 'x', signal, 0)
    // (an await no event started, resumed while an event is being handled: not that event's)
    const g0 = gate()
    ;(async () => {
      hot.w(hot.k(), await g0)
      x.set(1)
    })()
    const b0 = button('src/win.qx', 'Win.on:click<button>', () => g0.open(), 'win0')
    b0.click()
    await tick()
    expect(x()).toBe(1)
    expect(entriesOf('src/win.js#x')).toEqual([])
    configure({ async: 20 })
    const g = gate()
    const b = button(
      'src/win.qx',
      'Win.on:click<button>#2',
      async () => {
        hot.w(hot.k(), await g)
        x.set(2)
      },
      'win',
    )
    b.click()
    await tick(40)
    g.open()
    await tick()
    expect(x()).toBe(2)
    expect(entriesOf('src/win.js#x')).toEqual([])
    configure({ async: 30_000 })
    b0.remove()
    b.remove()
  })
})

describe('route loads and keyless loads in the snapshot (D208 draft)', () => {
  it("a keyless load is its instance's, by graph id; restore answers it without a request", async () => {
    let calls = 0
    const Card = hot.c('src/card.qx', 'Card', () => {
      const info = hot.l('info', createLoad, async () => (calls++, { title: 'live ' + calls }))
      const t = document.createElement('b')
      t.className = 'card'
      effect(() => void (t.textContent = info.data()?.title ?? '…'))
      return t
    })
    let dispose = render(() => component(Card, {}), document.body)
    await tick()
    expect(calls).toBe(1)
    const s = snapshot()
    expect(validate(s)).toEqual([])
    const inst = s.instances.find((i) => i.component === 'src/card.qx#Card')!
    expect(inst.loads).toEqual({ 'src/card.qx#Card.info': { data: { title: 'live 1' }, time: expect.any(Number) } })
    dispose()
    // a fresh instance, created while the restore is pending: the snapshot's data, no request
    const done = restore({ ...s, instances: [{ ...inst, loads: { 'src/card.qx#Card.info': { data: { title: 'from the snapshot' }, time: 1 } } }], router: null })
    dispose = render(() => component(Card, {}), document.body)
    await done
    expect(calls).toBe(1)
    expect(document.querySelector('.card')!.textContent).toBe('from the snapshot')
    // (after the restore, the load requests as usual)
    dispose()
    dispose = render(() => component(Card, {}), document.body)
    await tick()
    expect(calls).toBe(2)
    dispose()
  })

  it('a route load: recorded by route id, params and query; restore answers it without a request', async () => {
    let calls = 0
    const load = routeLoad('src/routes.js#/products/:id', async ({ params }: any) => (calls++, { product: params.id }))
    const args = (id: string, q = '') => ({ params: { id }, query: new URLSearchParams(q), signal: new AbortController().signal, parent: async () => undefined })
    expect(await load(args('1'))).toEqual({ product: '1' })
    expect(await load(args('2', 'tab=reviews'))).toEqual({ product: '2' })
    await tick()
    const s = snapshot()
    expect(validate(s)).toEqual([])
    expect(s.routeLoads).toEqual(
      expect.arrayContaining([
        { id: 'src/routes.js#/products/:id', params: { id: '1' }, query: '', data: { product: '1' }, time: expect.any(Number) },
        { id: 'src/routes.js#/products/:id', params: { id: '2' }, query: '?tab=reviews', data: { product: '2' }, time: expect.any(Number) },
      ]),
    )
    const edited = { ...s, routeLoads: s.routeLoads!.map((l) => ({ ...l, data: { product: 'restored ' + l.params.id } })), router: null }
    const done = restore(edited)
    expect(await load(args('1'))).toEqual({ product: 'restored 1' })
    expect(await load(args('2', 'tab=reviews'))).toEqual({ product: 'restored 2' })
    // (other params, or another query: a request)
    expect(await load(args('3'))).toEqual({ product: '3' })
    expect(await load(args('2'))).toEqual({ product: '2' })
    expect(calls).toBe(4)
    await done
    expect(await load(args('1'))).toEqual({ product: '1' })
    expect(calls).toBe(5)
    // redaction applies by the route's id
    const r = report({ redact: ['src/routes.js#/products/:id'] })
    expect(r.routeLoads ?? []).toEqual([])
    expect(r.redacted).toContain('src/routes.js#/products/:id')
  })
})

describe('replay()', () => {
  it('performs the steps with their timing and pauses on the first onError', async () => {
    // (the replayed click's error reaches onError, then console.error by design — @qatjs/devtools sees
    // it there, so its wrapper stays: only the output underneath is switched off)
    quiet.on = true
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
    quiet.on = false
  })

  it('an error a step causes later — after a timer, an await — pauses at that step, before the next one runs (D351)', async () => {
    quiet.on = true
    const n = hot.signal('src/late.js', 'late', signal, 0)
    const b = button(
      'src/late.qx',
      'Late.on:click<button>',
      () => {
        n.set(n() + 1)
        if (n() === 1) setTimeout(() => console.error(new Error('late, from the first click')), 10)
      },
      'late',
    )
    const step = (at: number) => ({ at, kind: 'event' as const, event: 'click', target: 'button.late', handler: 'src/late.qx#Late.on:click<button>' })
    const seq = { $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1 as const, start: null, url: '/', steps: [step(0), step(60), step(120)], expect: {} }
    // (it ran all three and said the last one did it)
    expect(await replay(seq)).toEqual({ done: 1, paused: { step: 0, error: 'late, from the first click' } })
    expect(n()).toBe(1)
    b.remove()
    quiet.on = false
  })

  it('in the page: after a resume, a step is named by its place in the sequence (D351)', async () => {
    quiet.on = true
    const n = hot.signal('src/in-page.js', 'inPage', signal, 0)
    const b = button(
      'src/in-page.qx',
      'InPage.on:click<button>',
      () => {
        n.set(n() + 1)
        if (n() === 1) throw new Error('first')
      },
      'in-page',
    )
    const click = (at: number, target = 'button.in-page') => ({ at, kind: 'event' as const, event: 'click', target })
    const seq = { $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1 as const, start: null, url: '/', steps: [click(0), click(10), click(20, 'button.never')], expect: {} }
    const done = replayInPage(seq)
    const bar = () => document.querySelector('qat-replay')?.textContent ?? ''
    await expect.poll(bar).toContain('paused at step 1')
    resume()
    const r = await done
    expect(r).toEqual({ done: 2, missing: { step: 2, target: 'button.never' } })
    expect(bar()).toContain("step 3's target is not on the page")
    expect(n()).toBe(2)
    document.querySelector('qat-replay')?.remove()
    b.remove()
    quiet.on = false
  }, 15_000)

  it('a step whose target never appears stops the replay', async () => {
    const seq = { $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1 as const, start: null, url: '/', steps: [{ at: 0, kind: 'event' as const, event: 'click', target: 'button.never' }], expect: {} }
    const r = await replay(seq, { timing: 'fast' })
    expect(r.missing).toEqual({ step: 0, target: 'button.never' })
  }, 10_000)
})
