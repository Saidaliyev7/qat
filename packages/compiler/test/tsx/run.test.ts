// @vitest-environment happy-dom
// The .tsx surface end to end: compiled .tsx runs against the runtime, and its diagnostics.
import { afterEach, describe, expect, it } from 'vitest'
import { app, qx } from '../harness'

afterEach(() => {
  document.body.innerHTML = ''
})
const tsx = (src: string) => app({ 'main.tsx': src })
const diags = (src: string, filename = 'case.tsx') => qx(src, { filename }).diagnostics.map((d) => d.code)

describe('.tsx: runs', () => {
  it('state, set, updater set and derived', async () => {
    const t = await tsx(`import { state, derived } from '@qatjs/core'
export default function C() {
  const n = state(1)
  const twice = derived(() => n() * 2)
  return <p><b on:click={() => n.set(n() + 1)}>{n()}</b><i on:click={() => n.set((v) => v * 10)}>{twice()}</i></p>
}`)
    t.q('b').click()
    expect(t.text()).toBe('24')
    t.q('i').click()
    expect(t.text()).toBe('2040')
  })
  it('several roots as an array (return [<h1 />, <p />]): still a component, its state still reactive', async () => {
    const t = await tsx(`import { state } from '@qatjs/core'
export default function C() {
  const n = state(1)
  return ([
    <h1 on:click={() => n.set(n() + 1)}>{n()}</h1>,
    <p>{n() * 2}</p>,
  ])
}`)
    t.q('h1').click()
    expect(t.text()).toBe('24')
  })
  it('control flow as the whole result (an early return after migrate): the branch switches in place', async () => {
    const t = await tsx(`import { state, If } from '@qatjs/core'
export default function C() {
  const ready = state(false)
  return <If when={ready()} fallback={<button on:click={() => ready.set(true)}>load</button>}><p on:click={() => ready.set(false)}>ready</p></If>
}`)
    expect(t.text()).toBe('load')
    t.q('button').click()
    expect(t.text()).toBe('ready')
    t.q('p').click()
    expect(t.text()).toBe('load')
  })
  it('a list as one of several results', async () => {
    const t = await tsx(`import { state, For } from '@qatjs/core'
export default function C() {
  const xs = state([1, 2])
  return [<h1 on:click={() => xs().push(3)}>n</h1>, <For each={xs()}>{(n) => <i>{n}</i>}</For>]
}`)
    expect(t.text()).toBe('n12')
    t.q('h1').click()
    expect(t.text()).toBe('n123')
  })
  it('deep state: field writes and pushes update the DOM', async () => {
    const t = await tsx(`import { state, For } from '@qatjs/core'
export default function C() {
  const todos = state([{ text: 'a', done: false }])
  return <ul on:click={() => { todos()[0].done = true; todos().push({ text: 'b', done: false }) }}>
    <For each={todos()}>{(t) => <li class:done={t.done}>{t.text}</li>}</For>
  </ul>
}`)
    t.q('ul').click()
    expect(t.all('li').map((li) => li.className + ':' + li.textContent)).toEqual(['done:a', ':b'])
  })
  it('<If> with an else-if chain', async () => {
    const t = await tsx(`import { state, If } from '@qatjs/core'
export default function C() {
  const n = state(0)
  return <p on:click={() => n.set(n() + 1)}><If when={n() > 1} fallback={<If when={n() > 0} fallback={'none'}>one</If>}>many</If></p>
}`)
    expect(t.text()).toBe('none')
    t.q('p').click()
    expect(t.text()).toBe('one')
    t.q('p').click()
    expect(t.text()).toBe('many')
  })
  it('<For> keyed: rows are matched by key and the item accessor updates', async () => {
    const t = await tsx(`import { state, For } from '@qatjs/core'
export default function C() {
  const rows = state([{ id: 1, label: 'a' }, { id: 2, label: 'b' }])
  return <ul on:click={() => rows.set([{ id: 2, label: 'B' }, { id: 1, label: 'a' }])}>
    <For each={rows()} key={(r) => r.id}>{(r, i) => <li>{i()}{r().label}</li>}</For>
  </ul>
}`)
    const second = t.all('li')[1]
    t.q('ul').click()
    expect(t.text()).toBe('0B1a')
    expect(t.all('li')[0]).toBe(second)
  })
  it('<Switch> and <Try> with retry', async () => {
    const t = await tsx(`import { state, Switch, Case, Default, Try } from '@qatjs/core'
let fail = true
function Risky() {
  if (fail) throw new Error('boom')
  return <b>ok</b>
}
export default function C() {
  const mode = state('a')
  return <div>
    <Switch on={mode()}><Case value="a"><i on:click={() => mode.set('z')}>A</i></Case><Default>other</Default></Switch>
    <Try fallback={(err, retry) => <u on:click={() => { fail = false; retry() }}>{err().message}</u>}><Risky /></Try>
  </div>
}`)
    expect(t.text()).toBe('Aboom')
    t.q('i').click()
    t.q('u').click()
    expect(t.text()).toBe('otherok')
  })
  it('withModifiers and bind:value on a signal', async () => {
    const t = await tsx(`import { state, withModifiers } from '@qatjs/core'
export default function C() {
  const name = state('x')
  const sent = state(0)
  return <form on:submit={withModifiers(() => sent.set(sent() + 1), ['prevent'])}><input bind:value={name} /><p>{name()}{sent()}</p></form>
}`)
    const input = t.q('input') as HTMLInputElement
    expect(input.value).toBe('x')
    input.value = 'yz'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const e = new Event('submit', { cancelable: true, bubbles: true })
    t.q('form').dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    expect(t.text()).toBe('yz1')
  })
  it('a .tsx component with events, and mixing with .qx in one app', async () => {
    const t = await app({
      'main.qx': `import Toggle from './toggle.tsx'
export default function App() {
  let on = state(false)
  return <div><Toggle bind:value={on} />{on ? 'on' : 'off'}</div>
}`,
      'toggle.tsx': `import { emits, type Events } from '@qatjs/core'
export default function Toggle(props: { value?: boolean } & Events<{ 'update:value': boolean }>) {
  const emit = emits<{ 'update:value': boolean }>()
  return <button on:click={() => emit('update:value', !props.value)}>t</button>
}`,
    })
    expect(t.text()).toBe('toff')
    t.q('button').click()
    expect(t.text()).toBe('ton')
  })
})

describe('.tsx: diagnostics', () => {
  it('a compile target used as a value', () => {
    expect(diags(`import { state } from '@qatjs/core'\nconst make = state\nexport default function C() { return <p/> }`)).toContain('QX-TSX-TARGET')
  })
  it('<If> without when, <For> without a function child, <Case> outside <Switch>', () => {
    expect(diags(`import { If, For } from '@qatjs/core'\nexport default function C() { return <div><If>x</If><For each={[1]}><p/></For></div> }`)).toEqual(['QX-CONTROL-PROPS', 'QX-CONTROL-PROPS'])
    expect(diags(`import { Switch, Case } from '@qatjs/core'\nexport default function C() { return <div><Switch on={1}><p/></Switch></div> }`)).toEqual(['QX-CONTROL-PROPS'])
  })
  it('a keyed <For> item must be an identifier (it is an accessor)', () => {
    expect(diags(`import { For } from '@qatjs/core'\nexport default function C() { return <ul><For each={[{ id: 1 }]} key={(r) => r.id}>{({ id }) => <li>{id}</li>}</For></ul> }`)).toEqual(['QX-CONTROL-PROPS'])
  })
  it('a control-flow component as the result is fine; anywhere else outside JSX children it is an error', () => {
    expect(diags(`import { If } from '@qatjs/core'\nexport default function C() { return <If when={1}>x</If> }`)).toEqual([])
    expect(diags(`import { If } from '@qatjs/core'\nexport default function C() { const v = <If when={1}>x</If>; return <p>{v}</p> }`)).toContain('QX-CONTROL-ROOT')
  })
  it('withModifiers needs a literal list', () => {
    expect(diags(`import { withModifiers } from '@qatjs/core'\nconst m = ['prevent'] as const\nexport default function C() { return <a on:click={withModifiers(() => 1, m)}>x</a> }`)).toEqual(['QX-TSX-MODIFIERS'])
  })
  it('a missing component stylesheet', () => {
    expect(diags(`import './nope.css' with { scope: 'component' }\nexport default function C() { return <p/> }`, '/nowhere/case.tsx')).toEqual(['QX-STYLE-IMPORT'])
  })
  it('in .qx, the control-flow components work but suggest the block form', () => {
    expect(diags(`import { If } from '@qatjs/core'\nexport default function C() { let n = state(1); return <div><If when={n > 0}>x</If></div> }`, 'case.qx')).toEqual(['QX-CONTROL-COMPONENT'])
  })
  it('.tsx files are plain TypeScript: macro names are ordinary identifiers', () => {
    expect(diags(`const state = 1\nexport default function C() { const effect = () => state; return <p>{effect()}</p> }`)).toEqual([])
  })
})
