// @vitest-environment happy-dom
// Corpus: blocks (SPEC §5) — if / for / switch / try, nesting, keys, errors with locations.
import { afterEach, describe, expect, it } from 'vitest'
import { qx2tsx } from '../../src/index'
import { app, codes, qx } from '../harness'

afterEach(() => {
  document.body.innerHTML = ''
})
const one = (body: string) => app(`export default function A() { ${body} }`)
const texts = (els: HTMLElement[]) => els.map((e) => e.textContent)

describe('{if}', () => {
  it('without else renders nothing when false', async () => {
    const t = await one(`let on = state(false); return <p on:click={() => (on = true)}>a{if (on)}b{/if}c</p>`)
    expect(t.text()).toBe('ac')
    t.q('p').click()
    expect(t.text()).toBe('abc')
  })
  it('is rebuilt only when the chosen branch changes', async () => {
    ;(globalThis as any).__builds = 0
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let n = state(1); return <p on:click={() => n++}>{if (n > 0)}<B />{/if}</p> }`,
      'b.qx': `export default function B() { __builds++; return <i/> }`,
    })
    t.q('p').click()
    t.q('p').click()
    expect((globalThis as any).__builds).toBe(1)
  })
  it('branch content can have several nodes', async () => {
    const t = await one(`let on = state(true); return <div>{if (on)}<b>1</b> and <i>2</i>{/if}</div>`)
    expect(t.html()).toBe('<div><b>1</b> and <i>2</i></div>')
  })
  it('nested ifs', async () => {
    const t = await one(`let a = state(true); let b = state(false); return <p on:click={() => (b = true)}>{if (a)}A{if (b)}B{else}-{/if}{/if}</p>`)
    expect(t.text()).toBe('A-')
    t.q('p').click()
    expect(t.text()).toBe('AB')
  })
  it('the condition narrows to a non-null object safely', async () => {
    const t = await one(`let user = state({ name: 'Ada' }); return <p on:click={() => (user = null)}>{if (user)}{user.name}{else}anon{/if}</p>`)
    t.q('p').click()
    expect(t.text()).toBe('anon')
  })
  it('else if chain compiles to one selector', () => {
    expect(qx(`export default function A() { let n = state(0); return <p>{if (n === 0)}a{else if (n === 1)}b{else if (n === 2)}c{/if}</p> }`).code).toContain(
      'branch(() => (n() === 0 ? 0 : n() === 1 ? 1 : n() === 2 ? 2 : -1)',
    )
  })
  it('blocks inside component children', async () => {
    const t = await app({
      'main.qx': `import Box from './box.qx'
        export default function A() { let on = state(true); return <Box>{if (on)}<b>in</b>{/if}</Box> }`,
      'box.qx': `export default function Box({ children }) { return <section>{children}</section> }`,
    })
    expect(t.html()).toBe('<section><b>in</b></section>')
  })
})

describe('{for}', () => {
  it('over a plain array (identity keys)', async () => {
    const t = await one(`return <ul>{for (const x of ['a', 'b'])}<li>{x}</li>{/for}</ul>`)
    expect(texts(t.all('li'))).toEqual(['a', 'b'])
  })
  it('replacing the array reuses rows of kept items', async () => {
    const t = await one(`
      const a = { n: 1 }, b = { n: 2 }, c = { n: 3 }
      let xs = shallow([a, b])
      return <ul on:click={() => (xs = [b, c, a])}>{for (const x of xs)}<li>{x.n}</li>{/for}</ul>`)
    const before = t.all('li')
    t.q('ul').click()
    const after = t.all('li')
    expect(texts(after)).toEqual(['2', '3', '1'])
    expect(after[0]).toBe(before[1])
    expect(after[2]).toBe(before[0])
  })
  it('keyed: a new object with the same key updates the row in place', async () => {
    const t = await one(`
      let xs = shallow([{ id: 1, name: 'a' }])
      return <ul on:click={() => (xs = [{ id: 1, name: 'b' }])}>{for (const x of xs)}<li key={x.id}>{x.name}</li>{/for}</ul>`)
    const li = t.q('li')
    t.q('ul').click()
    expect(t.q('li')).toBe(li)
    expect(li.textContent).toBe('b')
  })
  it('keyed with a destructured item', async () => {
    const t = await one(`
      let xs = shallow([{ id: 1, name: 'a' }])
      return <ul on:click={() => (xs = [{ id: 1, name: 'z' }, { id: 2, name: 'y' }])}>{for (const { id, name } of xs)}<li key={id}>{id}:{name}</li>{/for}</ul>`)
    t.q('ul').click()
    expect(texts(t.all('li'))).toEqual(['1:z', '2:y'])
  })
  it('entries() gives a reactive index', async () => {
    const t = await one(`
      let xs = shallow(['a', 'b'])
      return <ul on:click={() => (xs = ['b', 'a', 'c'])}>{for (const [i, x] of entries(xs))}<li>{i}{x}</li>{/for}</ul>`)
    t.q('ul').click()
    expect(texts(t.all('li'))).toEqual(['0b', '1a', '2c'])
  })
  it('deep arrays: push, splice, reverse', async () => {
    const t = await one(`
      let xs = state(['a', 'b', 'c'])
      return <ul on:click={() => { xs.push('d'); xs.splice(0, 1); xs.reverse() }}>{for (const x of xs)}<li>{x}</li>{/for}</ul>`)
    t.q('ul').click()
    expect(texts(t.all('li'))).toEqual(['d', 'c', 'b'])
  })
  it('rows with several root nodes', async () => {
    const t = await one(`let xs = shallow([1, 2]); return <dl>{for (const x of xs)}<dt>{x}</dt><dd>{x * 2}</dd>{/for}</dl>`)
    expect(t.html()).toBe('<dl><dt>1</dt><dd>2</dd><dt>2</dt><dd>4</dd></dl>')
  })
  it('nested fors', async () => {
    const t = await one(`const rows = [[1, 2], [3]]; return <table><tbody>{for (const r of rows)}<tr>{for (const c of r)}<td>{c}</td>{/for}</tr>{/for}</tbody></table>`)
    expect(t.all('tr').map((r) => r.children.length)).toEqual([2, 1])
  })
  it('a for inside a component prop function', async () => {
    const t = await one(`const xs = ['a']; const view = () => <ul>{for (const x of xs)}<li>{x}</li>{/for}</ul>; return <div>{view()}</div>`)
    expect(t.html()).toBe('<div><ul><li>a</li></ul></div>')
  })
  it('the key function sees the plain item', () => {
    expect(qx(`export default function A() { let xs = state([]); return <ul>{for (const x of xs)}<li key={x.id}>{x.t}</li>{/for}</ul> }`).code).toContain(', (x) => x.id)')
  })
  it('item reads compile to accessor calls when keyed', () => {
    expect(qx(`export default function A() { let xs = state([]); return <ul>{for (const x of xs)}<li key={x.id}>{x.t}</li>{/for}</ul> }`).code).toContain('x().t')
  })
  it('errors: head must be `const x of y`', () => {
    expect(codes(`export default function A() { return <ul>{for (let i = 0; i < 3; i++)}<li/>{/for}</ul> }`)).toContain('QX-FOR-HEAD')
    expect(codes(`export default function A() { return <ul>{for (const [a, b, c] of entries(xs))}<li/>{/for}</ul> }`)).toContain('QX-FOR-HEAD')
  })
})

describe('{switch}', () => {
  it('discriminated values', async () => {
    const t = await one(`let s = state({ kind: 'ok', v: 1 }); return <p on:click={() => (s = { kind: 'err', msg: 'x' })}>{switch (s.kind)}{case 'ok'}value {s.v}{case 'err'}error {s.msg}{/switch}</p>`)
    expect(t.text()).toBe('value 1')
    t.q('p').click()
    expect(t.text()).toBe('error x')
  })
  it('no matching case and no default renders nothing', async () => {
    const t = await one(`return <p>[{switch (3)}{case 1}one{/switch}]</p>`)
    expect(t.text()).toBe('[]')
  })
  it('case expressions can be any expression', async () => {
    const t = await one(`const K = { A: 'a' }; return <p>{switch ('a')}{case K.A}matched{default}no{/switch}</p>`)
    expect(t.text()).toBe('matched')
  })
  it('compiles to a switch statement selector', () => {
    expect(qx(`export default function A() { let k = state('a'); return <p>{switch (k)}{case 'a'}A{default}D{/switch}</p> }`).code).toMatch(/switch \(k\(\)\) \{\s+case 'a': return 0\s+default: return 1/)
  })
})

describe('{try}', () => {
  it('catches errors from an effect later', async () => {
    const t = await app({
      'main.qx': `import Chart from './chart.qx'
        export default function A() { let bad = state(false); return <div on:click={() => (bad = true)}>{try}<Chart bad={bad} />{catch (err)}E:{err.message}{/try}</div> }`,
      'chart.qx': `export default function Chart({ bad }) { effect(() => { if (bad) throw new Error('chart') }); return <i>chart</i> }`,
    })
    expect(t.text()).toBe('chart')
    t.q('div').click()
    expect(t.text()).toBe('E:chart')
  })
  it('retry rebuilds', async () => {
    ;(globalThis as any).__fail = true
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { return <div>{try}<B />{catch (err, retry)}<button on:click={retry}>retry</button>{/try}</div> }`,
      'b.qx': `export default function B() { if (__fail) throw new Error('x'); return <b>ok</b> }`,
    })
    expect(t.text()).toBe('retry')
    ;(globalThis as any).__fail = false
    t.q('button').click()
    expect(t.text()).toBe('ok')
  })
  it('{catch} without bindings', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { return <div>{try}<B />{catch}fallback{/try}</div> }`,
      'b.qx': `export default function B() { throw new Error('x') }`,
    })
    expect(t.text()).toBe('fallback')
  })
  it('nested boundaries: the nearest catches', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { return <div>{try}<p>{try}<B />{catch}inner{/try}</p>{catch}outer{/try}</div> }`,
      'b.qx': `export default function B() { throw new Error('x') }`,
    })
    expect(t.text()).toBe('inner')
  })
  it('load errors are values: {try} does not catch them (A9)', async () => {
    const t = await app(`export default function A() {
      let r = load(() => Promise.reject(new Error('net')))
      return <div>{try}<p>{if (r.error)}error: {r.error.message}{else}…{/if}</p>{catch}boundary{/try}</div>
    }`)
    const { vi } = await import('vitest')
    await vi.waitFor(() => expect(t.text()).toBe('error: net'))
  })
  it('imports tryCatch from @qatjs/core/boundary', () => {
    expect(qx(`export default function A() { return <p>{try}x{catch}y{/try}</p> }`).code).toContain("import { tryCatch } from '@qatjs/core/boundary'")
  })
})

describe('block errors (locations)', () => {
  const at = (src: string) => qx(src).diagnostics.map((d) => `${d.code}@${d.line}:${d.col}`)
  it('unclosed {if}, reported at the opening tag', () => {
    expect(at(`export default function A() {\n  return <p>\n    {if (a)}x\n  </p>\n}`)).toEqual(['QX-BLOCK-UNCLOSED@3:5'])
  })
  it('unclosed {for}, {switch}, {try}', () => {
    expect(codes(`const a = <p>{for (const x of y)}x</p>`)).toEqual(['QX-BLOCK-UNCLOSED'])
    expect(codes(`const a = <p>{switch (y)}{case 1}x</p>`)).toEqual(['QX-BLOCK-UNCLOSED'])
    expect(codes(`const a = <p>{try}x</p>`)).toEqual(['QX-BLOCK-UNCLOSED'])
  })
  it('mismatched close names both locations', () => {
    const d = qx(`const a = <p>{for (const x of y)}x{/if}</p>`).diagnostics[0]
    expect(d.code).toBe('QX-BLOCK-MISMATCH')
    expect(d.message).toBe('{/if} closes {for}, where {/for} was expected')
    expect(d.related?.[0]).toMatchObject({ line: 1, col: 14, message: '{for} opened here' })
  })
  it('stray tags', () => {
    expect(codes(`const a = <p>{else}x</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`const a = <p>{default}x</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`const a = <p>{/try}</p>`)).toEqual(['QX-BLOCK-STRAY'])
  })
  it('{else if} after {else}', () => {
    expect(codes(`const a = <p>{if (a)}1{else}2{else if (b)}3{/if}</p>`)).toEqual(['QX-BLOCK-STRAY'])
  })
  it('a block crossing an element boundary', () => {
    expect(codes(`const a = <div>{if (a)}<p>{/if}</p></div>`)).toEqual(expect.arrayContaining(['QX-BLOCK-STRAY', 'QX-BLOCK-UNCLOSED']))
  })
  it('a block in attribute position', () => {
    expect(codes(`const a = <p title={if (a)} />`)).toContain('QX-BLOCK-ATTR')
  })
  it('malformed heads', () => {
    expect(codes(`const a = <p>{if a}x{/if}</p>`)).toContain('QX-BLOCK-SYNTAX')
    expect(codes(`const a = <p>{switch k}{/switch}</p>`)).toContain('QX-BLOCK-SYNTAX')
  })
  it('a syntax error inside a head points into the head', () => {
    const d = qx(`const a = <p>{if (a ++ +)}x{/if}</p>`).diagnostics[0]
    expect(d.code).toBe('QX-PARSE')
    expect(d.col).toBeGreaterThan(14)
  })
})

describe('a block as the result (React early returns, Phase 5)', () => {
  it('{if}…{else} returned: the branch switches in place', async () => {
    const t = await app(`export default function A() {
  let ready = state(false)
  return (
    {if (ready)}
      <p on:click={() => (ready = false)}>ready</p>
    {else}
      <button on:click={() => (ready = true)}>load</button>
    {/if}
  )
}`)
    expect(t.text()).toBe('load')
    t.q('button').click()
    expect(t.text()).toBe('ready')
    t.q('p').click()
    expect(t.text()).toBe('load')
  })
  it('a {for} after a root element, from an arrow component', async () => {
    const t = await app(`export default function L() {
  let xs = state([1, 2])
  return (
    <h1 on:click={() => xs.push(3)}>n</h1>
    {for (const x of xs)}<i>{x}</i>{/for}
  )
}`)
    expect(t.text()).toBe('n12')
    t.q('h1').click()
    expect(t.text()).toBe('n123')
  })
  it('{try} returned', async () => {
    const t = await app(`export default function T() {
  return ({try}<p>{JSON.parse('{')}</p>{catch (e)}<b>bad</b>{/try})
}`)
    expect(t.text()).toBe('bad')
  })
  it('a block anywhere else in JS is still an error', () => {
    expect(codes(`export default function A() { const v = {if (1)}x{/if}; return <p /> }`).length).toBeGreaterThan(0)
  })
})

describe('a function as the result (reactive content)', () => {
  it('re-runs when what it reads changes; the component is still set up once', async () => {
    const t = await app(`export default function A() {
  let n = state(1)
  globalThis.__setups = (globalThis.__setups ?? 0) + 1
  return () => (n > 1 ? <p on:click={() => n--}>{n} big</p> : <b on:click={() => n++}>small</b>)
}`)
    expect(t.text()).toBe('small')
    t.q('b').click()
    expect(t.text()).toBe('2 big')
    t.q('p').click()
    expect(t.text()).toBe('small')
    expect((globalThis as any).__setups).toBe(1)
  })
})

describe('block heads in the type-check shadow (qx2tsx)', () => {
  // examples/docs `{if (prefs.theme === 'light')}`: the compiler reads an imported signal or store
  // in a head through u(), and so must the shadow — it dropped the head's __qx_u(…), and `qatjs check`
  // compared a Signal<string> with a string (TS2367)
  const src = `import { prefs, items } from './prefs.js'
export default function A() {
  return <div>
    {if (prefs.theme === 'light')}<p/>{else if (prefs.theme === 'dark')}<i/>{/if}
    {for (const x of items.list)}<b key={x}/>{/for}
    {switch (prefs.theme)}{case prefs.fallback}<s/>{default}<u/>{/switch}
  </div>
}`
  it('an imported signal read in an {if}/{else if}/{for}/{switch}/{case} head is unwrapped, as in the output', () => {
    const shadow = qx2tsx(src, { filename: 'a.qx' })
    expect(shadow.diagnostics).toEqual([])
    expect(shadow.code).toContain("if (__qx_u(prefs).theme === 'light') {")
    expect(shadow.code).toContain("else if (__qx_u(prefs).theme === 'dark') {")
    expect(shadow.code).toContain('for (const x of __qx_u(items).list) {')
    expect(shadow.code).toContain('switch (__qx_u(prefs).theme) {')
    expect(shadow.code).toContain('case __qx_u(prefs).fallback: {')
    const out = qx(src).code
    expect(out).toContain("u(prefs).theme === 'light'")
    expect(out).toContain('u(items).list')
  })
  it('the head stays mapped to the source (diagnostics land on the .qx)', () => {
    const shadow = qx2tsx(src, { filename: 'a.qx' })
    const at = src.indexOf("prefs.theme === 'light'")
    const m = shadow.mappings.find((x) => x.sourceOffsets[0] <= at && at < x.sourceOffsets[0] + x.lengths[0])!
    expect(shadow.code.slice(m.generatedOffsets[0] + at - m.sourceOffsets[0]).startsWith("prefs).theme === 'light'")).toBe(true)
  })
})

describe('blocks inside <Head> from @qatjs/head are plain values: Head keeps the elements its children give (Phase 12 A5, D308)', () => {
  const src = (from: string) => `import { Head } from '${from}'
export default function P(props) {
  let n = state(1)
  return <main><Head>
    <title>x</title>
    {if (props.home)}<link rel="canonical" href="/" />{else if (n > 1)}<meta name="a" content="b" />{else}<link rel="canonical" href={props.slug} />{/if}
    {switch (props.kind)}{case 'a'}<meta name="k" content="a" />{default}<meta name="k" content="z" />{/switch}
  </Head></main>
}`
  it('{if} is a conditional and {switch} a switch, read when Head reads its children', () => {
    const { code, diagnostics } = qx(src('@qatjs/head'))
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(code).not.toContain('branch(')
    expect(code).toMatch(/\(props\.home \? _tpl\$\d+\(\) : n\(\) > 1 \? _tpl\$\d+\(\) : /)
    expect(code).toMatch(/switch \(props\.kind\) \{\s+case 'a': return _tpl\$\d+\(\)\s+default: return _tpl\$\d+\(\)\s+\}\s+return null\s+\}\)\(\)/)
  })

  it('a Head of another module keeps its blocks reactive', () => {
    expect(qx(src('./my-head.qx')).code).toContain('branch(')
  })

  it('in the browser: the chosen branch of each in document.head', async () => {
    document.head.innerHTML = ''
    await app(src('@qatjs/head'), { home: false, slug: '/docs/state', kind: 'a' })
    await new Promise((r) => setTimeout(r, 0))
    expect([...document.head.children].map((e) => e.outerHTML)).toEqual(['<title>x</title>', '<link rel="canonical" href="/docs/state">', '<meta name="k" content="a">'])
  })
})
