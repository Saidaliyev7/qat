// The template IR (D347): what a template does, read as data — `compile(source, { ir: true })`.
// The rules of markup are checked here on the operations themselves, not on the text of the output.
import { describe, expect, it } from 'vitest'
import { compile } from '../src/index'

const ir = (body: string, filename = 'a.qx') => {
  const r = compile(`export default function A(props) { ${body} }`, { filename, ir: true })
  expect(r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual([])
  return r.meta.ir!
}
/** the operations of the template whose HTML starts with `tag` (the first one by default) */
const ops = (body: string, tag = '') => ir(body).find((t) => t.html.startsWith('<' + tag))!.ops.map((o) => `${o.kind}${o.name ? ':' + o.name : ''}@${o.path.join('.')}${o.dynamic ? '~' : ''}${o.after ? '>' : ''}`)

describe('the template IR', () => {
  it('a template is its HTML and its operations, each on a node by its path, in the order it runs', () => {
    const [t] = ir(`let n = state(1); let el; return <div class="a" title={n} on:click={() => n++}><p ref={el}>x</p><span>{n}</span></div>`)
    expect(t.html).toBe('<div class="a"><p>x</p><span></span></div>')
    expect(t.ops).toEqual([
      { kind: 'attr', name: 'title', path: [], dynamic: true, line: 1, col: expect.any(Number) },
      { kind: 'event', name: 'click', path: [], dynamic: false, line: 1, col: expect.any(Number) },
      { kind: 'ref', name: '', path: [0], dynamic: false, line: 1, col: expect.any(Number) },
      { kind: 'insert', name: '', path: [1], dynamic: true, content: { kind: 'expr', dynamic: true }, line: 1, col: expect.any(Number) },
    ])
  })
  it('what cannot change is in the HTML, and no operation', () => {
    const [t] = ir(`return <a href="/x" aria-pressed={true} class:on={true} style:color="red" data-n={1 + 1}>y</a>`)
    expect(t.html).toBe('<a href="/x" aria-pressed="true" data-n="2">y</a>')
    // (a constant class and style are set once: `dynamic` false)
    expect(t.ops.map((o) => [o.kind, o.name, o.dynamic])).toEqual([['class', 'on', false], ['style', 'color', false]])
  })
  it('a <select>’s value waits for its children, whatever order the attributes were written in', () => {
    expect(ops(`let v = state('b'); let xs = state(['a', 'b']); return <select aria-label="s" bind:value={v} title={v} on:focus={() => xs.push('c')}>{for (const x of xs)}<option key={x}>{x}</option>{/for}</select>`, 'select')).toEqual([
      'attr:title@~',
      'event:focus@',
      'insert@~',
      'bind:value@~>',
      'observe:value@',
    ])
    // (static options: nothing to watch)
    expect(ops(`let v = state('b'); return <select aria-label="s" value={v} on:blur={() => (v = 'a')}><option>a</option><option>b</option></select>`)).toEqual(['event:blur@', 'prop:value@~>'])
  })
  it('a spread is one operation; the attributes after it are the HTML’s and its to leave alone', () => {
    const [t] = ir(`return <button type="button" {...props} title="t">x</button>`)
    expect([t.html, t.ops.map((o) => o.kind)]).toEqual(['<button type="button" title="t">x</button>', ['spread']])
  })
  it('a table’s rows are in the <tbody> the compiler wrote: the path says so', () => {
    const [t] = ir(`let n = state(1); return <table on:click={() => n++}><caption>c</caption><tr><td>{n}</td></tr></table>`)
    expect(t.html).toBe('<table><caption>c</caption><tbody><tr><td></td></tr></tbody></table>')
    expect(t.ops.map((o) => [o.kind, o.path])).toEqual([['event', []], ['insert', [1, 0, 0]]])
  })
  it('each template of a file, in the order its code is written; a block’s rows are their own', () => {
    const all = ir(`let xs = state([1]); return <ul>{for (const x of xs)}<li key={x} class:odd={x % 2}>{x}</li>{/for}</ul>`)
    expect(all.map((t) => t.html).sort()).toEqual(['<li></li>', '<ul></ul>'])
    expect(all.find((t) => t.html === '<li></li>')!.ops.map((o) => o.kind)).toEqual(['class', 'insert'])
  })
  it('.tsx lowers to the same templates as .qx', () => {
    const qx = ir(`let n = state(1); return <p title={n} on:click={() => n++}>{n}</p>`)
    const tsx = compile(`import { state } from '@qatjs/core'\nexport default function A() { const n = state(1); return <p title={n()} on:click={() => n.set(n() + 1)}>{n()}</p> }`, { filename: 'a.tsx', ir: true }).meta.ir!
    const shape = (ts: typeof qx) => ts.map((t) => [t.html, t.ops.map((o) => [o.kind, o.name, o.path, o.dynamic])])
    expect(shape(tsx)).toEqual(shape(qx))
  })
  it('an insert says what stands there, and under it: an expression, a component with its props, a block with its branches (stage 3)', () => {
    const r = compile(`function Card(p) { return <b>{p.t}</b> }
      export default function A() { let n = state(1); let xs = state([1])
        return <div on:click={() => { n++; xs.push(n) }}>{n}<Card t={n} />{if (n > 1)}<i>x</i>{/if}{for (const x of xs)}<u key={x}>{x}</u>{/for}{switch (n)}{case 1}a{/switch}{try}<Card t="y" />{catch (e)}<s>e</s>{/try}</div> }`, { filename: 'a.qx', ir: true })
    const all = r.meta.ir!
    const div = all.find((t) => t.html.startsWith('<div'))!
    const at = (html: string) => all.findIndex((t) => t.html.startsWith(html))
    expect(div.ops.filter((o) => o.kind === 'insert').map((o) => o.content)).toEqual([
      { kind: 'expr', dynamic: true },
      { kind: 'component', name: 'Card', props: [{ name: 't', how: 'getter' }] },
      { kind: 'if', children: [{ kind: 'element', template: at('<i>x</i>') }] },
      { kind: 'for', children: [{ kind: 'element', template: at('<u>') }] },
      { kind: 'switch', children: [{ kind: 'text' }] },
      { kind: 'try', children: [{ kind: 'component', name: 'Card', props: [{ name: 't', how: 'value' }] }, { kind: 'element', template: at('<s>e</s>') }] },
    ])
    // (each element named there is a template of this file)
    expect([at('<i>x</i>'), at('<u>'), at('<s>e</s>')].every((i) => i >= 0)).toBe(true)
  })
  it('a component’s props, each as it is given; its children and its slots; a render function', () => {
    const r = compile(`import Dialog from './dialog.qx'
      export default function A(props) { let open = state(false); let el
        return <main><Dialog title="Edit" big count={3} label={open ? 'a' : 'b'} bind:open={open} on:close={() => (open = false)} ref={el} {...props}>text {open}<p>body</p><footer slot="actions">ok</footer></Dialog><Dialog>{(id) => id}</Dialog></main> }`, { filename: 'a.qx', ir: true })
    const [first, second] = r.meta.ir!.find((t) => t.html.startsWith('<main'))!.ops.map((o) => o.content!)
    expect(first.props).toEqual([
      { name: 'title', how: 'value' },
      { name: 'big', how: 'value' },
      { name: 'count', how: 'value' },
      { name: 'label', how: 'getter' },
      { name: 'open', how: 'bind' },
      { name: 'on:close', how: 'event' },
      { name: 'ref', how: 'ref' },
      { name: '', how: 'spread' },
    ])
    expect(first.children).toEqual([{ kind: 'list', children: [{ kind: 'text' }, { kind: 'expr', dynamic: true }, { kind: 'element', template: expect.any(Number) }] }])
    expect(first.slots).toEqual({ actions: { kind: 'element', template: expect.any(Number) } })
    expect(second).toEqual({ kind: 'component', name: 'Dialog', children: [{ kind: 'expr', dynamic: false }] })
  })
  it('a block whose tests are known at build is what its chosen branch holds; a value that cannot change is inserted once', () => {
    const r = compile(`const BIG = true
      export default function A() { const fixed = 'x'; return <div>{if (BIG)}<b>big</b>{else}<i>small</i>{/if}<span>{fixed}</span>{fixed.length}</div> }`, { filename: 'a.qx', ir: true })
    const contents = r.meta.ir!.flatMap((t) => t.ops.filter((o) => o.kind === 'insert').map((o) => o.content))
    expect(contents.some((c) => c?.kind === 'if')).toBe(false)
    expect(r.meta.ir!.some((t) => t.html === '<i>small</i>')).toBe(false)
  })
  it('the IR is data through and through: it survives JSON as it is', () => {
    const all = ir(`let v = state('a'); return <form on:submit|prevent={() => (v = '')}><input aria-label="x" bind:value={v} class:on={v} style:color={v} {...props} /><select aria-label="s" value={v}><option>a</option></select></form>`)
    expect(JSON.parse(JSON.stringify(all))).toEqual(all)
  })
  it('without the option there is no IR in the result', () => {
    expect(compile(`export default function A() { return <p>x</p> }`, { filename: 'a.qx' }).meta.ir).toBeUndefined()
  })
})
