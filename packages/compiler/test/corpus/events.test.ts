// @vitest-environment happy-dom
// Corpus: the event layer (9b B3, additions §6.4) — parameterized modifiers and their errors, the
// gestures, events as signals, forwarding, React's names on elements, the two lints, and the dev
// shortcut-conflict warning; timing with fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app, codes, qx } from '../harness'
import { render as renderDiagnostic } from '../../src/diagnostics'

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})
const one = (body: string, props?: Record<string, unknown>) => app(`export default function A(props) { ${body} }`, props)
/** an event with `init`'s fields (as own properties: timeStamp, clientX, … are getters on Event) */
const fire = (el: Element | Window, type: string, init: Record<string, unknown> = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  for (const [k, v] of Object.entries(init)) Object.defineProperty(e, k, { value: v })
  return el.dispatchEvent(e)
}
const key = (el: Element, k: string, mods: Record<string, boolean> = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods }))
/** a pointer event at (x, y), at time `t` */
const pt = (el: Element, type: string, x = 0, y = 0, t = 0) => fire(el, type, { clientX: x, clientY: y, x, y, pointerId: 1, timeStamp: t })
const err = (src: string) => qx(`export default function A() { let n = state(0); return ${src} }`).errors

describe('|debounce:ms', () => {
  beforeEach(() => vi.useFakeTimers())
  it('one call, ms after the last event, with that event', async () => {
    const t = await one(`let v = state(''); let calls = state(0); return <input on:input|debounce:300={(e) => (calls++, v = e.currentTarget.value)} data-v={v} data-c={calls} />`)
    const input = t.q('input') as HTMLInputElement
    for (const s of ['a', 'ab', 'abc']) (input.value = s), fire(input, 'input'), vi.advanceTimersByTime(100)
    expect(input.dataset.c).toBe('0')
    vi.advanceTimersByTime(199)
    expect(input.dataset.c).toBe('0')
    vi.advanceTimersByTime(1)
    expect([input.dataset.c, input.dataset.v]).toEqual(['1', 'abc'])
  })
  it('the pending call is dropped when the component goes', async () => {
    const t = await one(`return <input on:input|debounce:300={() => (globalThis.__debounced = 1)} />`)
    fire(t.q('input'), 'input')
    t.dispose()
    vi.advanceTimersByTime(1000)
    expect((globalThis as any).__debounced).toBeUndefined()
  })
  it('compiles to debounce(handler, 300) from @qatjs/core/events', () => {
    expect(qx(`export default function A() { return <input on:input|debounce:300={() => 1} /> }`).code).toMatch(/import \{ debounce \} from '@qatjs\/core\/events'[\s\S]*on\(_input\$1, 'input', debounce\(\(\) => 1, 300\)\)/)
  })
  it('|prevent runs at the event, the handler after the wait', async () => {
    const t = await one(`let c = state(0); return <form on:submit|prevent|debounce:200={() => c++} data-c={c}><button>go</button></form>`)
    const ev = new Event('submit', { cancelable: true, bubbles: true })
    t.q('form').dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(t.q('form').dataset.c).toBe('0')
    vi.advanceTimersByTime(200)
    expect(t.q('form').dataset.c).toBe('1')
  })
})

describe('|throttle:ms', () => {
  beforeEach(() => vi.useFakeTimers())
  it('the first at once, then at most one per ms, the last one kept (as watch counts it)', async () => {
    const t = await one(`let c = state(0); let last = state(0); return <div on:pointermove|throttle:100={(e) => (c++, last = e.clientX)} data-c={c} data-last={last} />`)
    const d = t.q('div')
    pt(d, 'pointermove', 1)
    expect([d.dataset.c, d.dataset.last]).toEqual(['1', '1'])
    pt(d, 'pointermove', 2)
    vi.advanceTimersByTime(50)
    pt(d, 'pointermove', 3)
    expect(d.dataset.c).toBe('1')
    vi.advanceTimersByTime(50)
    expect([d.dataset.c, d.dataset.last]).toEqual(['2', '3'])
  })
})

describe('|key:combo', () => {
  it('the key, with exactly the modifiers written', async () => {
    const t = await one(`let c = state(0); return <input on:keydown|key:Ctrl+K={() => c++} data-c={c} />`)
    const i = t.q('input')
    key(i, 'k')
    key(i, 'k', { ctrlKey: true, shiftKey: true })
    expect(i.dataset.c).toBe('0')
    key(i, 'k', { ctrlKey: true })
    key(i, 'K', { ctrlKey: true })
    expect(i.dataset.c).toBe('2')
  })
  it('a named key; the test is in the output, nothing at runtime', async () => {
    const r = qx(`export default function A() { return <input on:keydown|key:Enter={() => 1} /> }`)
    expect(r.code).toContain(`e.key == "Enter" && !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey`)
    expect(r.code).not.toContain('@qatjs/core/events')
    const t = await one(`let c = state(0); return <input on:keyup|key:Shift+Enter={() => c++} data-c={c} />`)
    t.q('input').dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', shiftKey: true, bubbles: true }))
    expect(t.q('input').dataset.c).toBe('1')
  })
  it('|prevent only when the key matches', async () => {
    const t = await one(`return <input on:keydown|key:Escape|prevent={() => 1} />`)
    const a = new KeyboardEvent('keydown', { key: 'a', cancelable: true, bubbles: true })
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true })
    t.q('input').dispatchEvent(a)
    t.q('input').dispatchEvent(esc)
    expect([a.defaultPrevented, esc.defaultPrevented]).toEqual([false, true])
  })
  it('Space is the space bar', () => {
    expect(qx(`export default function A() { return <div on:keydown|key:Space={() => 1} /> }`).code).toContain(`e.key == " "`)
  })
})

describe('modifier errors, with fix-its', () => {
  for (const [mod, fixed] of [
    ['debounce', '|debounce:300'],
    ['throttle', '|throttle:100'],
    ['key', '|key:Enter'],
  ] as const)
    it(`|${mod} without a parameter: no default, a fix-it`, () => {
      const event = mod === 'key' ? 'keydown' : 'input'
      const [d] = err(`<input on:${event}|${mod}={() => 1} />`)
      expect(d.code).toBe('QX-MODIFIER-PARAM')
      expect(d.message).toContain('no default')
      expect(d.fix!.edits[0].text).toBe(fixed)
    })
  it('on:long|long without a parameter', () => {
    expect(err(`<div on:long|long={() => 1} />`).map((d) => d.code)).toEqual(['QX-MODIFIER-PARAM'])
  })
  it('|debounce|300: the parameter as a modifier, fixed to |debounce:300', () => {
    const d = err(`<input on:input|debounce|300={() => 1} />`).find((x) => x.code === 'QX-MODIFIER-VALUE')!
    expect(d.fix!.edits[0].text).toBe('|debounce:300')
  })
  for (const bad of ['0', '-5', '1.5', 'abc', '300ms'])
    it(`|debounce:${bad} is not a positive whole number`, () => {
      expect(err(`<input on:input|debounce:${bad}={() => 1} />`).map((d) => d.code)).toContain('QX-MODIFIER-VALUE')
    })
  it('|debounce and |throttle on one handler', () => {
    expect(err(`<input on:input|debounce:100|throttle:100={() => 1} />`).map((d) => d.code)).toEqual(['QX-MODIFIER-CONFLICT'])
  })
  for (const [k, why] of [
    ['Ctl+K', 'not a modifier'],
    ['Ctrl+Ctrl+K', 'written twice'],
    ['Ctrl+', 'missing'],
    ['Enterr', 'not a KeyboardEvent.key name'],
    ['escape', 'not a KeyboardEvent.key name'],
  ])
    it(`|key:${k} — ${why}`, () => {
      const [d] = err(`<input on:keydown|key:${k}={() => 1} />`)
      expect([d.code, d.message.includes(why)]).toEqual(['QX-MODIFIER-VALUE', true])
    })
  it('|key on a pointer event', () => {
    expect(err(`<div on:click|key:Enter={() => 1} />`).map((d) => d.code)).toEqual(['QX-MODIFIER-PLACE'])
  })
  it('|long on another event points at on:long', () => {
    const [d] = err(`<div on:pointerdown|long:500={() => 1} />`)
    expect([d.code, d.message]).toEqual(['QX-MODIFIER-PLACE', expect.stringContaining('on:long|long:500')])
  })
  it('|prevent:1 — a plain modifier takes no parameter', () => {
    expect(err(`<a on:click|prevent:1={() => 1} />`)[0].fix!.edits[0].text).toBe('|prevent')
  })
  it('an unknown modifier lists the known ones', () => {
    const [d] = err(`<a on:click|later={() => 1} />`)
    // (the known ones are the fix line, B6)
    expect([d.code, renderDiagnostic(d)]).toEqual(['QX-MODIFIER', expect.stringContaining('|debounce:<ms>')])
  })
  it('on:debounce-click: the modifier form as the fix-it', () => {
    const [d] = err(`<button on:debounce-click={() => 1} />`)
    expect(d.code).toBe('QX-EVENT-FORM')
    expect(d.fix!.edits[0].text).toBe('on:click|debounce:300')
  })
  it('|capture on a gesture', () => {
    expect(err(`<div on:outside|capture={() => 1} />`).map((d) => d.code)).toEqual(['QX-MODIFIER-PLACE'])
  })
  it('an unknown swipe direction', () => {
    expect(err(`<div on:swipe:diagonal={() => 1} />`).map((d) => d.code)).toEqual(['QX-EVENT-GESTURE'])
  })
  it('modifiers on a component’s on: stay an error', () => {
    expect(codes(`function B(p) { return <p /> }\nexport default function A() { return <B on:pick|debounce:300={() => 1} /> }`)).toContain('QX-MODIFIER')
  })
  it('existing modifiers are unchanged, chained in any order', async () => {
    const t = await one(`let c = state(0); return <div on:click={() => (c += 10)} data-c={c}><a href="#x" on:click|stop|prevent|once={() => c++}>x</a></div>`)
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true })
    t.q('a').dispatchEvent(ev)
    // (|once: the second click is not handled — nor stopped, so the div has it)
    t.q('a').click()
    expect([ev.defaultPrevented, t.q('div').dataset.c]).toEqual([true, '11'])
  })
})

describe('gestures', () => {
  it('on:escape and on:enter are keydown with that key', async () => {
    const t = await one(`let c = state(''); return <input on:escape={() => (c += 'x')} on:enter={() => (c += 'n')} data-c={c} />`)
    const i = t.q('input')
    key(i, 'Enter')
    key(i, 'Escape')
    key(i, 'Escape', { ctrlKey: true })
    key(i, 'a')
    expect(i.dataset.c).toBe('nx')
  })
  it('|window: the listener is on the window while the component is mounted — Escape wherever focus is (D376)', async () => {
    const t = await one(`let open = state('yes'); let keys = state(''); return <div><section on:escape|window={() => (open = 'no')} on:keydown|window={(e, el) => (keys += e.key + ':' + el.tagName + ' ')} data-open={open} data-keys={keys}>card</section><button>elsewhere</button></div>`)
    const card = t.q('section')
    // (focus is on a button outside the card: an on:escape on the card alone hears nothing)
    key(t.q('button'), 'a')
    expect([card.dataset.open, card.dataset.keys]).toEqual(['yes', 'a:SECTION '])
    key(document.body, 'Escape')
    expect(card.dataset.open).toBe('no')
    t.dispose()
    key(document.body, 'b')
    expect(card.dataset.keys).toBe('a:SECTION Escape:SECTION ')
  })
  it('|window with the other modifiers: |prevent, |once, a |key: combination; not on a pointer gesture', async () => {
    const t = await one(`let n = state(0); return <p on:keydown|window|key:Ctrl+k|prevent|once={() => n++} data-n={n} />`)
    const e = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })
    window.dispatchEvent(e)
    key(document.body, 'k', { ctrlKey: true })
    key(document.body, 'k')
    expect([t.q('p').dataset.n, e.defaultPrevented]).toEqual(['1', true])
    expect(err(`<div on:outside|window={() => 1} />`).map((d) => d.code)).toEqual(['QX-MODIFIER-PLACE'])
    expect(err(`<div on:swipe:left|window={() => 1} />`).map((d) => d.code)).toEqual(['QX-MODIFIER-PLACE'])
  })
  it('on:outside: a pointerdown outside the element, not inside; gone with the component', async () => {
    const t = await one(`let c = state(0); return <div><p on:outside={() => c++}><b>in</b></p><i data-c={c}>out</i></div>`)
    pt(t.q('b'), 'pointerdown')
    expect(t.q('i').dataset.c).toBe('0')
    pt(t.q('i'), 'pointerdown')
    pt(document.body, 'pointerdown')
    expect(t.q('i').dataset.c).toBe('2')
    const i = t.q('i')
    t.dispose()
    pt(document.body, 'pointerdown')
    expect(i.dataset.c).toBe('2')
  })
  it('on:long: held 500 ms; released early or cancelled, nothing; |long:800 waits 800', async () => {
    vi.useFakeTimers()
    const t = await one(`let a = state(0); let b = state(0); return <div><p on:long={() => a++} data-a={a} /><s on:long|long:800={() => b++} data-b={b} /></div>`)
    const p = t.q('p')
    pt(p, 'pointerdown')
    vi.advanceTimersByTime(400)
    pt(p, 'pointerup')
    vi.advanceTimersByTime(500)
    expect(p.dataset.a).toBe('0')
    pt(p, 'pointerdown')
    pt(p, 'pointermove', 2, 2)
    vi.advanceTimersByTime(500)
    expect(p.dataset.a).toBe('1')
    const s = t.q('s')
    pt(s, 'pointerdown')
    vi.advanceTimersByTime(799)
    expect(s.dataset.b).toBe('0')
    vi.advanceTimersByTime(1)
    expect(s.dataset.b).toBe('1')
    pt(s, 'pointerdown')
    pt(s, 'pointercancel')
    vi.advanceTimersByTime(1000)
    expect(s.dataset.b).toBe('1')
  })
  for (const [dir, x, y] of [
    ['left', -60, 5],
    ['right', 60, -5],
    ['up', 4, -50],
    ['down', -4, 50],
  ] as const)
    it(`on:swipe:${dir}: more than 30 px, mostly along the axis`, async () => {
      const t = await one(`let c = state(''); return <div on:swipe:left={() => (c += 'L')} on:swipe:right={() => (c += 'R')} on:swipe:up={() => (c += 'U')} on:swipe:down={() => (c += 'D')} data-c={c} />`)
      const d = t.q('div')
      pt(d, 'pointerdown', 100, 100)
      pt(d, 'pointerup', 100 + x, 100 + y)
      // too short, and diagonal: neither is a swipe
      pt(d, 'pointerdown', 100, 100)
      pt(d, 'pointerup', 100 + x / 3, 100 + y / 3)
      pt(d, 'pointerdown', 0, 0)
      pt(d, 'pointerup', 50, 50)
      expect(d.dataset.c).toBe(dir[0].toUpperCase())
    })
  it('a swipe is a test over pointer (no swipe helper)', () => {
    expect(qx(`export default function A() { return <div on:swipe:left={go} /> }\nfunction go() {}`).code).toContain('pointer(_div$1, (p, e, x, y) => p == 2 && x < -30 && x * x > y * y && go(e))')
  })
  it('on:doubletap: two taps within 300 ms', async () => {
    const t = await one(`let c = state(0); return <div on:doubletap={() => c++} data-c={c} />`)
    const d = t.q('div')
    const tap = (at: number) => (pt(d, 'pointerdown', 0, 0, at), pt(d, 'pointerup', 0, 0, at))
    tap(1000)
    tap(1500)
    expect(d.dataset.c).toBe('0')
    tap(1700)
    expect(d.dataset.c).toBe('1')
    // (the pair is used up: a third tap starts a new one)
    tap(1800)
    expect(d.dataset.c).toBe('1')
  })
  it('on:drag: one stream, start / move / end, offsets from the start', async () => {
    const t = await one(`let log = state([]); return <div on:drag={(d) => log.push(d.phase + ':' + d.dx + ',' + d.dy)} data-log={log.join(' ')} />`)
    const d = t.q('div')
    pt(d, 'pointermove', 5, 5) // (not down: nothing)
    pt(d, 'pointerdown', 10, 10)
    pt(d, 'pointermove', 15, 12)
    pt(d, 'pointerup', 30, 20)
    pt(d, 'pointermove', 40, 40)
    expect(d.dataset.log).toBe('start:0,0 move:5,2 end:20,10')
  })
  it('on:drag|threshold:8: it starts once the pointer has moved 8 px (start, then that move); a press that moves less fires nothing', async () => {
    const t = await one(`let log = state([]); return <div on:drag|threshold:8={(d, el) => log.push(d.phase + ':' + d.dx + ',' + d.dy + el.tagName)} data-log={log.join(' ')} />`)
    const d = t.q('div')
    pt(d, 'pointerdown', 10, 10)
    pt(d, 'pointermove', 13, 14) // (5 px)
    pt(d, 'pointerup', 14, 14)
    expect(d.dataset.log).toBe('')
    pt(d, 'pointerdown', 10, 10)
    pt(d, 'pointermove', 14, 14)
    pt(d, 'pointermove', 18, 10) // (8 px: it starts here)
    pt(d, 'pointermove', 30, 10)
    pt(d, 'pointerup', 40, 12)
    expect(d.dataset.log).toBe('start:8,0DIV move:8,0DIV move:20,0DIV end:30,2DIV')
    pt(d, 'pointerdown', 0, 0)
    pt(d, 'pointerup', 1, 0)
    expect(d.dataset.log!.split(' ').length).toBe(4) // (a new press starts over)
  })
  it('|threshold:0 is the default (nothing added); the threshold is a whole number and belongs to on:drag; .tsx writes it in withModifiers', () => {
    expect(qx(`export default function A() { return <div on:drag|threshold:0={(d) => d} /> }`).code).toContain(`drag(_div$1, (d) => d)`)
    expect([err(`<div on:drag|threshold:-1={() => 1} />`), err(`<div on:click|threshold:4={() => 1} />`), err(`<div on:drag|threshold={() => 1} />`)].map((e) => e.map((x) => x.code))).toEqual([['QX-MODIFIER-VALUE'], ['QX-MODIFIER-PLACE'], ['QX-MODIFIER-PARAM']])
    const q = qx(`export default function A() { return <div on:drag|threshold:4={(d) => d} /> }`).code
    const t = qx(`import { withModifiers } from '@qatjs/core'\nexport default function A() { return <div on:drag={withModifiers((d: any) => d, ['threshold:4'])} /> }`, { filename: 'case.tsx' }).code
    expect(t.replace(/\(d: any\)/, '(d)').replace(/\n\n/g, '\n')).toBe(q)
    expect(q).toContain('d.dx * d.dx + d.dy * d.dy >= 16')
  })
})

describe('events as signals', () => {
  it('a signal of the last event, undefined before one; read like a derived value', async () => {
    const t = await one(`let y = on:scroll(window, () => globalThis.__y ?? 0); return <p>{y ?? 'none'}</p>`)
    expect(t.text()).toBe('none')
    ;(globalThis as any).__y = 120
    window.dispatchEvent(new Event('scroll'))
    expect(t.text()).toBe('120')
  })
  it('the listener goes with the owner', async () => {
    const t = await one(`let n = on:resize(window, () => (globalThis.__resized = (globalThis.__resized ?? 0) + 1)); return <p>{n}</p>`)
    window.dispatchEvent(new Event('resize'))
    t.dispose()
    window.dispatchEvent(new Event('resize'))
    expect((globalThis as any).__resized).toBe(1)
  })
  it('one signal, two events: on:online(window, …, on:offline(window, …))', async () => {
    const t = await one(`let online = on:online(window, () => true, on:offline(window, () => false)); return <p>{String(online)}</p>`)
    window.dispatchEvent(new Event('offline'))
    expect(t.text()).toBe('false')
    window.dispatchEvent(new Event('online'))
    expect(t.text()).toBe('true')
  })
  it('modifiers apply: |throttle:100', async () => {
    vi.useFakeTimers()
    const t = await one(`let x = on:pointermove|throttle:100(window, (e) => e.clientX); return <p>{x}</p>`)
    for (const x of [1, 2, 3]) fire(window, 'pointermove', { clientX: x })
    expect(t.text()).toBe('1')
    vi.advanceTimersByTime(100)
    expect(t.text()).toBe('3')
  })
  it('compiles to listen(target, event, map, into, wrap), set in the mount phase (9c B1: a server render never reaches for window)', () => {
    const code = qx(`export default function A() { let s = on:scroll|throttle:100(window, () => scrollY > 100); return <p>{s}</p> }`).code
    expect(code).toContain(`_on$(() => window, "scroll", () => scrollY > 100, undefined, (h) => debounce(h, 100, /* throttle */ 1))`)
    expect(code).toContain('const _on$ = (t, n, m, s, w) => ((s ||= signal()), onMount(() => void listen(t(), n, m, s, w)), s)')
  })
  it('in the browser, after mount: the window signal follows its event and on:outside closes (both set in the mount phase, 9c B1)', async () => {
    const t = await app(`export default function A() { let open = state(true); let w = on:resize(window, () => innerWidth); return <div><section on:outside={() => (open = false)}><p>{w ?? 'none'}</p>{if (open)}<b>open</b>{/if}</section><i>out</i></div> }`)
    expect(t.q('p').textContent).toBe('none')
    window.dispatchEvent(new Event('resize'))
    expect(t.q('p').textContent).toBe(String(window.innerWidth))
    expect(t.q('b')).not.toBeNull()
    t.q('p').dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(t.q('b')).not.toBeNull()
    t.q('i').dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(t.q('b')).toBeNull()
  })
  it('read-only: assigning to it is an error', () => {
    expect(codes(`export default function A() { let s = on:scroll(window, () => 1); s = 2; return <p /> }`)).toContain('QX-DERIVED-ASSIGN')
  })
  it('|prevent on an event as a signal is an error; so are the wrong arguments', () => {
    expect(codes(`export default function A() { let s = on:click|prevent(window, () => 1); return <p /> }`)).toContain('QX-EVENT-SIGNAL')
    expect(codes(`export default function A() { let s = on:click(window); return <p /> }`)).toContain('QX-EVENT-SIGNAL')
  })
  it('`{ on: x }` with a space is an object key', () => {
    expect(qx(`const scroll = (x) => x\nexport const o = { on: scroll(1) }`).code).toContain('on: scroll(1)')
  })
})

describe('forwarding: on:*={props}', () => {
  it('every on:<event> handler the component received, on the element', async () => {
    const files = {
      'main.qx': `import Btn from './btn.qx'\nexport default function A() { let c = state(0); return <div data-c={c}><Btn on:click={() => c++} on:focus={() => (c += 10)} label="go" /></div> }`,
      'btn.qx': `export default function Btn(props) { return <button on:*={props}>{props.label}</button> }`,
    }
    const t = await app(files)
    t.q('button').click()
    t.q('button').dispatchEvent(new FocusEvent('focus'))
    expect(t.q('div').dataset.c).toBe('11')
  })
  it('on:* on a component, or without a value, is an error', () => {
    expect(codes(`function B(p) { return <p /> }\nexport default function A(props) { return <B on:*={props} /> }`)).toContain('QX-EVENT-FORWARD')
    expect(codes(`export default function A(props) { return <p on:* /> }`)).toContain('QX-EVENT-FORWARD')
  })
})

describe("React's names on elements", () => {
  it('onClick is on:click on an element', async () => {
    const t = await one(`let c = state(0); return <button onClick={() => c++} onDoubleClick={() => (c += 10)} data-c={c}>x</button>`)
    t.q('button').click()
    t.q('button').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(t.q('button').dataset.c).toBe('11')
  })
  it('with a modifier: an error whose fix-it is the on: form', () => {
    const [d] = err(`<a onClick|prevent={() => 1} />`)
    expect([d.code, d.fix!.edits[0].text]).toEqual(['QX-EVENT-ALIAS', 'on:click|prevent'])
  })
  it('on a component it is an ordinary prop', async () => {
    const files = {
      'main.qx': `import B from './b.qx'\nexport default function A() { let c = state(0); return <div data-c={c}><B onClick={() => c++} /></div> }`,
      'b.qx': `export default function B(props) { return <i on:click={() => props.onClick()}>b</i> }`,
    }
    const t = await app(files)
    t.q('i').click()
    expect(t.q('div').dataset.c).toBe('1')
  })
})

describe('QX-EVENT-UNDEBOUNCED and QX-EVENT-UNTHROTTLED (warnings, fix-its add the modifier)', () => {
  const warn = (src: string) => qx(`export default function A() { ${src} }`).warnings.filter((d) => d.code.startsWith('QX-EVENT'))
  it('on:input calling fetch', () => {
    const [d] = warn(`return <input aria-label="q" on:input={(e) => fetch('/s?q=' + e.currentTarget.value)} />`)
    expect(d.code).toBe('QX-EVENT-UNDEBOUNCED')
    expect(d.fix!.edits[0].text).toBe('|debounce:300')
  })
  it('on:keyup writing a state a load reads', () => {
    expect(warn(`let q = state(''); let r = load(() => fetch('/s?q=' + q)); return <input aria-label="q" on:keyup={(e) => (q = e.currentTarget.value)} />`).map((d) => d.code)).toEqual(['QX-EVENT-UNDEBOUNCED'])
  })
  it('on:input reloading a load, through a named handler', () => {
    expect(warn(`let r = load(() => fetch('/s')); const go = () => r.reload(); return <input aria-label="q" on:input={go} />`).map((d) => d.code)).toEqual(['QX-EVENT-UNDEBOUNCED'])
  })
  it('none with |debounce, and none for a state no load reads', () => {
    expect(warn(`let q = state(''); return <input aria-label="q" on:input|debounce:300={(e) => fetch(q)} on:keyup={(e) => (q = 'x')} />`)).toEqual([])
  })
  it('on:scroll measuring layout', () => {
    const [d] = warn(`let top = state(0); return <div on:scroll={(e) => (top = e.currentTarget.scrollTop)} />`)
    expect([d.code, d.fix!.edits[0].text]).toEqual(['QX-EVENT-UNTHROTTLED', '|throttle:100'])
  })
  it('on:pointermove writing two signals; one is fine', () => {
    expect(warn(`let x = state(0); let y = state(0); return <div on:pointermove={(e) => ((x = e.clientX), (y = e.clientY))} />`).map((d) => d.code)).toEqual(['QX-EVENT-UNTHROTTLED'])
    expect(warn(`let x = state(0); return <div on:pointermove={(e) => (x = e.clientX)} />`)).toEqual([])
  })
  it('on:resize calling getBoundingClientRect; none with |throttle', () => {
    expect(warn(`let w = state(0); let el; return <div ref={el} on:resize={() => (w = el.getBoundingClientRect().width)} />`).map((d) => d.code)).toEqual(['QX-EVENT-UNTHROTTLED'])
    expect(warn(`let w = state(0); let el; return <div ref={el} on:resize|throttle:100={() => (w = el.getBoundingClientRect().width)} />`)).toEqual([])
  })
  it('the fix-it lands after the modifiers already written', () => {
    const src = `export default function A() { let top = state(0); return <div on:scroll|passive={(e) => (top = e.currentTarget.scrollTop)} /> }`
    const d = qx(src).warnings.find((x) => x.code === 'QX-EVENT-UNTHROTTLED')!
    const e = d.fix!.edits[0]
    expect(src.slice(0, e.start) + e.text + src.slice(e.end)).toContain('on:scroll|passive|throttle:100={')
  })
})

describe('the shortcut-conflict warning (dev)', () => {
  it('in dev each |key: handler registers with the HMR client, named by its component; not in builds', () => {
    const src = `export default function Search() { return <input aria-label="s" on:keydown|key:Ctrl+K={() => 1} /> }`
    expect(qx(src, { hmr: true }).code).toContain(`onCleanup(hot.shortcut('Ctrl+K', 'Search'))`)
    expect(qx(src).code).not.toContain('shortcut')
  })
  it('the client warns on a second mounted handler of one combination, naming both, and forgets on unmount', async () => {
    // (the client's mode is filled in by qatjs dev; off here)
    ;(globalThis as any).__QAT_HMR__ = false
    // @ts-expect-error -- the dev client is plain JS
    const { hot } = await import('../../../toolchain/src/client/hmr.js')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const off = hot.shortcut('Ctrl+K', 'Search')
    hot.shortcut('Ctrl+K', 'Palette')
    expect(warn.mock.calls[0][0]).toMatch(/Ctrl\+K.*<Search> and <Palette>/)
    off()
    warn.mockClear()
    hot.shortcut('Ctrl+K', 'Palette')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('.tsx: the same layer, spelled for TSX', () => {
  const tsx = (src: string) => qx(src, { filename: 'case.tsx' })
  it("withModifiers(fn, ['debounce:300', 'prevent']) is on:x|debounce:300|prevent", () => {
    const r = tsx(`import { withModifiers } from '@qatjs/core'\nexport default function A() { return <form on:submit={withModifiers(() => 1, ['prevent', 'debounce:300'])} /> }`)
    expect(r.errors).toEqual([])
    expect(r.code).toMatch(/const _debounce\$1 = debounce\(\(\) => 1, 300\);[\s\S]*e\.preventDefault\(\);\s*_debounce\$1\(e\);/)
  })
  it("withModifiers(fn, ['debounce']) — the same error and fix-it as .qx", () => {
    expect(tsx(`import { withModifiers } from '@qatjs/core'\nexport default function A() { return <input on:input={withModifiers(() => 1, ['debounce'])} /> }`).errors.map((d) => d.code)).toEqual(['QX-MODIFIER-PARAM'])
  })
  it('on:swipe-left, on:_={props}, onClick', async () => {
    const r = tsx(`export default function A(props: any) { return <div on:swipe-left={() => 1} on:_={props} onClick={() => 2} /> }`)
    expect(r.errors).toEqual([])
    expect(r.code).toContain('pointer(_div$1, (p, e, x, y) => p == 2 && x < -30 && x * x > y * y && (() => 1)(e))')
    expect(r.code).toContain(`for (const _k$1 in _props$1) /^on:[^:]+$/.test(_k$1) && on(_div$1, _k$1.slice(3), (e) => _props$1[_k$1](e))`)
    expect(r.code).toContain(`on(_div$1, 'click', () => 2)`)
  })
  it('listen from @qatjs/core/events is an ordinary import', () => {
    const r = tsx(`import { listen } from '@qatjs/core/events'\nexport default function A() { const y = listen(window, 'scroll', () => scrollY); return <p>{y()}</p> }`)
    expect(r.errors).toEqual([])
    expect(r.code).toContain(`import { listen } from '@qatjs/core/events'`)
  })
  it('the same program imports the same way: qat entries a .tsx imports join the auto-imports, before the templates (§3)', () => {
    const q = qx(`export default function A() { const y = on:scroll(window, () => scrollY); return <p>{y}</p> }`).code
    const t = tsx(`import { onMount, signal } from '@qatjs/core'\nimport { listen } from '@qatjs/core/events'\nexport default function A() { const y = signal(); onMount(() => void listen(window, 'scroll', () => scrollY, y)); return <p>{y()}</p> }`).code
    const head = (code: string) => code.split('\n').filter((l) => /^(import|const _tpl)/.test(l))
    expect(head(t)).toEqual(head(q))
    expect(head(q)).toEqual([`import { insert, onMount, signal, template } from '@qatjs/core'`, `import { listen } from '@qatjs/core/events'`, expect.stringMatching(/^const _tpl\$1 = /)])
  })
})

describe('(e, el, value): the element, bound at compile time, and the field’s typed value', () => {
  beforeEach(() => vi.useFakeTimers())
  it('el is the element even after a debounce; value is the field’s value then', async () => {
    const t = await one(`let got = state(''); return <div data-got={got}><input aria-label="q" on:input|debounce:300={(e, el, v) => (got = el.tagName + ':' + v)} /></div>`)
    const i = t.q('input') as HTMLInputElement
    i.value = 'abc'
    fire(i, 'input')
    vi.advanceTimersByTime(300)
    expect(t.q('div').dataset.got).toBe('INPUT:abc')
  })
  it('typed by the literal type: number, checkbox, select multiple', async () => {
    const t = await one(`let log = state([]); return <div data-log={log.join(' ')}>
      <input type="number" aria-label="n" on:input={(e, el, v) => log.push(typeof v + v)} />
      <input type="checkbox" aria-label="c" on:change={(e, el, v) => log.push(typeof v + v)} />
      <select multiple aria-label="s" on:change={(e, el, v) => log.push(v.join('+'))}><option value="a">a</option><option value="b">b</option></select>
    </div>`)
    const [n, c] = t.all('input') as HTMLInputElement[]
    n.value = '42'
    fire(n, 'input')
    c.checked = true
    fire(c, 'change')
    const s = t.q('select') as HTMLSelectElement
    for (const o of s.options) o.selected = true
    fire(s, 'change')
    expect(t.q('div').dataset.log).toBe('number42 booleantrue a+b')
  })
  it('a handler that takes only the event gets only the event: nothing added to the output', () => {
    expect(qx(`export default function A() { return <button on:click={(e) => e.preventDefault()}>x</button> }`).code).toContain(`on(_button$1, 'click', (e) => e.preventDefault())`)
  })
  it('a named function’s parameters count; one we cannot see gets all three', () => {
    const code = qx(`import { h } from './x.js'\nexport default function A(props) { const two = (e, el) => el.focus(); return <div><input aria-label="a" on:input={two} /><input aria-label="b" on:input={h} /><input aria-label="c" on:input={props.go} /></div> }`).code
    expect(code).toContain(`on(_input$1, 'input', (e) => two(e, _input$1))`)
    expect(code).toContain(`on(_input$2, 'input', (e) => u(h)(e, _input$2, _input$2.value))`) // (an import is read through u(), as every imported value)
    expect(code).toContain(`on(_input$3, 'input', (e) => props.go(e, _input$3, _input$3.value))`)
  })
  it('a handler made by a call is made once, at setup, when a wrapper passes (e, el) or runs a modifier', async () => {
    const t = await one(`let made = 0; let got = state(''); const make = (tag) => { made++; return (e, el) => (got += tag + made) }; return <div data-got={got}><button on:click={make('a')}>a</button><button on:click|stop={make('b')}>b</button></div>`)
    for (const b of [...t.all('button'), ...t.all('button')]) (b as HTMLButtonElement).click()
    expect(t.q('div').dataset.got).toBe('a2b2a2b2')
    expect(qx(`export default function A(props) { return <form on:submit={props.f.submit(() => 1)} /> }`).code).toContain(`const _handler$1 = props.f.submit(() => 1);\n  on(_form$1, 'submit', (e) => _handler$1(e, _form$1))`)
  })
  it('gestures get el too: on:drag={(d, el) => …}', async () => {
    const t = await one(`let tag = state(''); return <div data-tag={tag} on:drag={(d, el) => (tag = el.tagName)} />`)
    pt(t.q('div'), 'pointerdown', 0, 0)
    expect(t.q('div').dataset.tag).toBe('DIV')
  })
})

describe('the generated wrappers hide no variable of the handler (hygiene)', () => {
  it('a {for} item called `e`, read by a handler with a modifier and with (e, el): the item, not the event', async () => {
    const t = await one(`let got = state(''); const rows = [{ id: 'a' }, { id: 'b' }]; return <ul data-got={got}>{for (const e of rows)}<li key={e.id}><button on:click|stop={() => (got += e.id)}>x</button><a href="#" on:click|prevent={(ev, el) => (got += e.id + el.tagName)}>y</a></li>{/for}</ul>`)
    ;(t.all('button')[1] as HTMLButtonElement).click()
    ;(t.all('a')[0] as HTMLAnchorElement).click()
    expect(t.q('ul').dataset.got).toBe('baA')
  })
  it('a swipe whose handler reads outer `x`', async () => {
    const t = await one(`let x = state('X'); let got = state(''); return <div on:swipe:left={() => (got = x)} data-got={got} />`)
    pt(t.q('div'), 'pointerdown', 100, 0)
    pt(t.q('div'), 'pointerup', 20, 0)
    expect(t.q('div').dataset.got).toBe('X')
  })
  it('bind:value on a {for} item called `e`', async () => {
    const t = await one(`let rows = state([{ name: 'a' }]); return <div data-n={rows[0].name}>{for (const e of rows)}<input aria-label="n" bind:value={e.name} />{/for}</div>`)
    const i = t.q('input') as HTMLInputElement
    i.value = 'zz'
    fire(i, 'input')
    expect(t.q('div').dataset.n).toBe('zz')
  })
})

describe('a component’s event with a colon in its name', () => {
  it('on:update:open={fn} on a component is the handler emit("update:open") calls (not the gesture spelling)', () => {
    const { code } = qx(`function Box(props) { let emit = emits<{ 'update:open': boolean }>(); return <button on:click={() => emit('update:open', true)}>x</button> }
export default function A() { let open = state(false); return <Box on:update:open={(v) => (open = v)} /> }`)
    expect(code).toContain(`'on:update:open': `)
    expect(code).not.toContain('on:update-open')
  })
})

describe('qatjs check: a component’s event with a colon in its name', () => {
  it('on:update:open on a component that emits update:open is declared', async () => {
    const { check } = await import('../../src/index')
    const files = {
      'src/box.qx': `export default function Box(props) { let emit = emits<{ 'update:open': boolean }>(); return <button on:click={() => emit('update:open', true)}>x</button> }`,
      'src/app.qx': `import Box from './box.qx'\nexport default function A() { let open = state(false); return <Box on:update:open={(v) => (open = v)} /> }`,
    }
    expect(check(files).filter((d) => d.code === 'QX-EVENT-UNDECLARED')).toEqual([])
  })
})
