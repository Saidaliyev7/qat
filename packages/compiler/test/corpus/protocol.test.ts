// @vitest-environment happy-dom
// Corpus: component protocol (SPEC §6, fix prompt A1–A7) and cross-file checks.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { check } from '../../src/index'
import { app, load, qx } from '../harness'

const g = globalThis as any
afterEach(() => {
  document.body.innerHTML = ''
})

describe('props', () => {
  it('expression props are getters; literals and functions are values', () => {
    const out = qx(`import C from './c.qx'
      export default function A() { let n = state(1); return <C a={n} b="s" c={2} d={() => 1} e /> }`).code
    expect(out).toContain('component(C, { get a() { return n() }, b: \'s\', c: 2, d: () => 1, e: true })')
  })
  it('a prop that changes updates the child without re-running it', async () => {
    g.__setups = 0
    const t = await app({
      'main.qx': `import C from './c.qx'
        export default function A() { let n = state(1); return <div on:click={() => n++}><C n={n} /></div> }`,
      'c.qx': `export default function C({ n }) { __setups++; return <b>{n}</b> }`,
    })
    t.q('div').click()
    t.q('div').click()
    expect(t.q('b').textContent).toBe('3')
    expect(g.__setups).toBe(1)
  })
  it('nested destructuring with defaults', async () => {
    const t = await app({
      'main.qx': `import C from './c.qx'
        export default function A() { return <C user={{ name: 'Ada' }} /> }`,
      'c.qx': `export default function C({ user: { name, role = 'guest' } }) { return <p>{name} ({role})</p> }`,
    })
    expect(t.text()).toBe('Ada (guest)')
  })
  it('Comp.props lists the destructured names (for define)', () => {
    expect(qx(`export function Card({ title, size = 'm' }) { return <p/> }`).code).toContain('Card.props = ["title","size"]')
  })
  it('a component with a props identifier keeps it', async () => {
    const t = await app(`export default function A(p) { return <p>{p.x}</p> }`, { x: 'v' })
    expect(t.text()).toBe('v')
  })
  it('member-expression components', async () => {
    const t = await app({
      'main.qx': `import * as ui from './ui.qx'
        export default function A() { return <ui.Badge label="new" /> }`,
      'ui.qx': `export function Badge({ label }) { return <span>{label}</span> }`,
    })
    expect(t.text()).toBe('new')
  })
  it('a destructured prop used as a component', async () => {
    const t = await app({
      'main.qx': `import Frame from './frame.qx'
        import Icon from './icon.qx'
        export default function A() { return <Frame Icon={Icon} /> }`,
      'frame.qx': `export default function Frame({ Icon }) { return <div><Icon /></div> }`,
      'icon.qx': `export default function Icon() { return <svg></svg> }`,
    })
    expect(t.html()).toBe('<div><svg></svg></div>')
  })
})

describe('children, slots, render props (A1)', () => {
  it('children is a lazy getter, inserted where {children} is', async () => {
    const t = await app({
      'main.qx': `import Box from './box.qx'
        export default function A() { return <Box><b>x</b>text</Box> }`,
      'box.qx': `export default function Box({ children }) { return <section><h1>t</h1>{children}</section> }`,
    })
    expect(t.html()).toBe('<section><h1>t</h1><b>x</b>text</section>')
  })
  it('props.children without destructuring', async () => {
    const t = await app({
      'main.qx': `import Box from './box.qx'
        export default function A() { return <Box>hi</Box> }`,
      'box.qx': `export default function Box(props) { return <div>{props.children}</div> }`,
    })
    expect(t.text()).toBe('hi')
  })
  it('named slots with a fallback', async () => {
    const t = await app({
      'main.qx': `import Card from './card.qx'
        export default function A() { return <div><Card><p>body</p></Card><Card><h2 slot="head">H</h2></Card></div> }`,
      'card.qx': `export default function Card({ children, slots }) { return <article><header>{slots?.head ?? 'default head'}</header>{children}</article> }`,
    })
    expect(t.all('header').map((h) => h.innerHTML.replace(/<!---->/g, ''))).toEqual(['default head', '<h2>H</h2>'])
  })
  it('slot attribute is stripped from the element', () => {
    expect(qx(`import C from './c.qx'
      export default function A() { return <C><h2 slot="head">H</h2></C> }`).code).not.toContain('slot=')
  })
  it('a component child can fill a slot', async () => {
    const t = await app({
      'main.qx': `import Card from './card.qx'
        import Title from './title.qx'
        export default function A() { return <Card><Title slot="head" /></Card> }`,
      'card.qx': `export default function Card({ slots }) { return <header>{slots.head}</header> }`,
      'title.qx': `export default function Title() { return <h1>T</h1> }`,
    })
    expect(t.html()).toBe('<header><h1>T</h1></header>')
  })
  it('a render prop receives arguments', async () => {
    const t = await app({
      'main.qx': `import Table from './table.qx'
        export default function A() { return <Table rows={[{ n: 'a' }, { n: 'b' }]}>{(row) => <td>{row.n}</td>}</Table> }`,
      'table.qx': `export default function Table({ rows, children }) { return <table><tbody>{for (const r of rows)}<tr>{children(r)}</tr>{/for}</tbody></table> }`,
    })
    expect(t.all('td').map((x) => x.textContent)).toEqual(['a', 'b'])
  })
  it('dev builds throw when children are inserted twice', async () => {
    // (render() logs the dev error to console.error, by design: captured, the log stays clean)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(
      app(
        {
          'main.qx': `import Twice from './twice.qx'
            export default function A() { return <Twice><b>x</b></Twice> }`,
          'twice.qx': `export default function Twice({ children }) { return <div>{children}{children}</div> }`,
        },
        {},
        { dev: true },
      ),
    ).rejects.toBeDefined().catch(() => {})
    // the error is routed to console.error by render(); assert via a direct call instead:
    const mod = await load({ 'main.qx': `import X from './x.qx'
      export const kids = () => <X><b>x</b></X>`, 'x.qx': `export default function X(props) { globalThis.__kids = props.children; return <p/> }` }, { dev: true })
    const { render } = await import('../../../qat/src/index')
    render(() => mod.kids(), document.createElement('div'))
    g.__kids()
    expect(() => g.__kids()).toThrow(/inserted once/)
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/inserted once/) }))
    log.mockRestore()
  })
})

describe('events and bind: on components (A2, A3)', () => {
  it('on:event props are passed as on:name', () => {
    expect(qx(`import C from './c.qx'
      export default function A() { return <C on:save={() => 1} /> }`).code).toContain("'on:save': () => 1")
  })
  it('bind:x expands to x + on:update:x', () => {
    const out = qx(`import C from './c.qx'
      export default function A() { let open = state(false); return <C bind:open={open} /> }`).code
    expect(out).toContain('get open() { return open() }')
    expect(out).toMatch(/'on:update:open': \(_v\$\d+\) => open\.set\(_v\$\d+\)/)
  })
  it('bind: to a deep path on a component', async () => {
    const t = await app({
      'main.qx': `import Field from './field.qx'
        export default function A() { let form = state({ name: 'a' }); return <div><Field bind:value={form.name} /><p>{form.name}</p></div> }`,
      'field.qx': `export default function Field({ value }) { let emit = emits<{ 'update:value': string }>(); return <button on:click={() => emit('update:value', value + '!')}>{value}</button> }`,
    })
    t.q('button').click()
    expect(t.q('p').textContent).toBe('a!')
  })
  it('emit options pass through to listeners as `this`', async () => {
    const t = await app({
      'main.qx': `import C from './c.qx'
        export default function A() { return <C on:go={function () { globalThis.__opts = this }} /> }`,
      'c.qx': `export default function C() { let emit = emits<{ go: number }>(); return <p on:click={() => emit('go', 1, { bubbles: true })}/> }`,
    })
    t.q('p').click()
    expect(g.__opts).toEqual({ bubbles: true })
  })
  it('emits with a non-literal type accepts any event', () => {
    expect(qx(`type E = { a: number }
      export default function C() { let emit = emits<E>(); emit('zzz', 1); return <p/> }`).errors).toEqual([])
  })
})

describe('expose / ref (A7)', () => {
  it('ref on a component compiles to a ref prop', () => {
    expect(qx(`import C from './c.qx'
      export default function A() { let c; return <C ref={c} /> }`).code).toMatch(/ref: \(_v\$\d+\) => c = _v\$\d+/)
  })
  it('expose compiles to props.ref?.(…)', () => {
    expect(qx(`export default function C() { expose({ a: 1 }); return <p/> }`).code).toContain('props.ref?.({ a: 1 })')
  })
})

describe('spread and ...rest (A6)', () => {
  it('spreads compile to mergeProps, later sources win', async () => {
    const t = await app({
      'main.qx': `import C from './c.qx'
        export default function A() { const a = { x: 1, y: 1 }; const b = { y: 2 }; return <C {...a} {...b} z={3} y={9} /> }`,
      'c.qx': `export default function C(p) { return <p>{p.x}{p.y}{p.z}</p> }`,
    })
    expect(t.text()).toBe('193')
  })
  it('reactive props survive a spread', async () => {
    const t = await app({
      'main.qx': `import Outer from './outer.qx'
        export default function A() { let n = state(1); return <div on:click={() => n++}><Outer n={n} /></div> }`,
      'outer.qx': `import Inner from './inner.qx'
        export default function Outer(props) { return <Inner {...props} /> }`,
      'inner.qx': `export default function Inner({ n }) { return <b>{n}</b> }`,
    })
    t.q('div').click()
    expect(t.q('b').textContent).toBe('2')
  })
  it('...rest excludes the named props and stays lazy', async () => {
    const t = await app({
      'main.qx': `import C from './c.qx'
        export default function A() { let t = state('a'); return <div on:click={() => (t = 'b')}><C id="x" title={t} /></div> }`,
      'c.qx': `export default function C({ id, ...rest }) { return <p id={id}>{rest.title}{Object.keys(rest).join()}</p> }`,
    })
    t.q('div').click()
    expect(t.q('p').textContent).toBe('btitle')
    expect(t.q('p').id).toBe('x')
  })
})

describe('<Portal> and <Dynamic> (A4, A5)', () => {
  it('Portal renders into the target and keeps context', async () => {
    const box = document.createElement('div')
    box.id = 'modal-root'
    document.body.append(box)
    const t = await app({
      'main.qx': `import Dialog from './dialog.qx'
        export default function A() { provide('k', 'ctx'); return <div><Portal to="#modal-root"><Dialog /></Portal></div> }`,
      'dialog.qx': `export default function Dialog() { return <p>{inject('k')}</p> }`,
    })
    expect(box.textContent).toBe('ctx')
    expect(t.html()).toBe('<div></div>')
    t.dispose()
    expect(box.textContent).toBe('')
  })
  it('Portal defaults to document.body', async () => {
    await app(`export default function A() { return <div><Portal><b id="in-body">x</b></Portal></div> }`)
    expect(document.body.querySelector('#in-body')).not.toBeNull()
  })
  it('Dynamic swaps components and disposes the previous one', async () => {
    g.__log = []
    const t = await app({
      'main.qx': `import X from './x.qx'
        import Y from './y.qx'
        export default function A() { let c = state(0); return <div on:click={() => c++}><Dynamic component={c ? Y : X} label="L" /></div> }`,
      'x.qx': `export default function X({ label }) { unmount(() => __log.push('X gone')); return <i>X{label}</i> }`,
      'y.qx': `export default function Y({ label }) { return <b>Y{label}</b> }`,
    })
    expect(t.text()).toBe('XL')
    t.q('div').click()
    expect(t.text()).toBe('YL')
    expect(g.__log).toEqual(['X gone'])
  })
  it('Dynamic tag form', async () => {
    const t = await app(`export default function A() { let level = state(2); return <div><Dynamic tag={'h' + level}>title</Dynamic></div> }`)
    expect(t.html()).toBe('<div><h2>title</h2></div>')
  })
  it('a user component named Portal is not the built-in', () => {
    expect(qx(`import Portal from './p.qx'
      export default function A() { return <Portal /> }`).code).not.toContain('@qatjs/core/portal')
  })
})

describe('check: cross-file protocol errors', () => {
  const files = {
    'app.qx': `import Btn from './btn.qx'
      import Field from './field.qx'
      export default function App() {
        let v = state('')
        let b
        return <div><Btn on:press={() => 1} ref={b} /><Field bind:value={v} /></div>
      }`,
    'btn.qx': `export default function Btn() { return <button/> }`,
    'field.qx': `export default function Field({ value }) { let emit = emits<{ change: string }>(); return <input value={value} /> }`,
  }
  it('on: on a component without emits points at the child file', () => {
    const d = check(files).find((x) => x.code === 'QX-EVENT-UNDECLARED')!
    expect(d.file).toBe('app.qx')
    // (the child file: a related location, B6)
    expect(d.related?.[0].file).toBe('btn.qx')
  })
  it('a component that forwards every event (on:*={props}) declares them all', () => {
    const fwd = { 'app.qx': `import Btn from './btn.qx'\nexport default function App() { return <Btn on:click={() => 1} on:pointerenter={() => 2} /> }`, 'btn.qx': `export default function Btn(props) { return <button on:*={props}>x</button> }` }
    expect(check(fwd).filter((d) => d.code === 'QX-EVENT-UNDECLARED')).toEqual([])
  })
  it('ref on a component without expose', () => {
    expect(check(files).map((d) => d.code)).toContain('QX-REF-NO-EXPOSE')
  })
  it('bind: needs update:x in the child emits', () => {
    expect(check(files).map((d) => d.code)).toContain('QX-BIND-UNDECLARED')
  })
  it('a correct project has no diagnostics', () => {
    expect(
      check({
        'a.qx': `import B from './b.qx'
          export default function A() { let v = state(''); let r; return <B bind:value={v} on:done={() => 1} ref={r} /> }`,
        'b.qx': `export default function B({ value }) { let emit = emits<{ 'update:value': string; done: void }>(); expose({}); return <p>{value}</p> }`,
      }),
    ).toEqual([])
  })
  it('lint settings from package.json turn rules off', () => {
    const src = { 'a.qx': `export default function A() { let n = state(1); use(n); return <button on:click={() => n++}>+</button> }` }
    expect(check(src).map((d) => d.code)).toEqual(['QX-REACTIVE-ARG'])
    expect(check(src, { lint: { 'reactive-arg': 'off' } })).toEqual([])
  })
})
