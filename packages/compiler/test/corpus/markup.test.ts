// @vitest-environment happy-dom
// Corpus: markup as the browser reads it (D344, found by a whole-repository check that ran a new
// app in Chromium). A <select>'s value among options made after it; markup HTML's parser moves
// (QX-HTML-NESTING); a state attribute's boolean as its word; a component held in a state.
import { describe, expect, it } from 'vitest'
import { render } from '../../src/diagnostics'
import { app, codes, qx } from '../harness'

const one = (body: string) => `export default function A(props) { ${body} }`
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('<select>: its value is set after its options', () => {
  it('bind:value with the options from a {for} shows the state’s option', async () => {
    const t = await app(one(`let opts = state(['a', 'b', 'c']), v = state('b')
      return <div><select aria-label="s" bind:value={v}>{for (const o of opts)}<option key={o} value={o}>{o}</option>{/for}</select><output>{v}</output></div>`))
    const s = t.q('select') as HTMLSelectElement
    expect(s.value).toBe('b')
    s.value = 'c'
    s.dispatchEvent(new Event('change', { bubbles: true }))
    expect(t.q('output').textContent).toBe('c')
  })
  it('value={…} and a literal value are the property, set after static options too', async () => {
    const t = await app(one(`let v = state('c')
      return <div><select id="x" aria-label="x" value={v}><option value="a">a</option><option value="c">c</option></select><select id="y" aria-label="y" value="b"><option value="a">a</option><option value="b">b</option></select></div>`))
    expect((t.q('#x') as HTMLSelectElement).value).toBe('c')
    expect((t.q('#y') as HTMLSelectElement).value).toBe('b')
  })
  it('options that arrive later (a load’s data) take the value that waited for them', async () => {
    const t = await app(one(`let opts = state([]), v = state('y')
      window.__fill = () => (opts = ['x', 'y', 'z'])
      return <select aria-label="s" bind:value={v}>{for (const o of opts)}<option key={o} value={o}>{o}</option>{/for}</select>`))
    ;(window as any).__fill()
    await tick()
    expect((t.q('select') as HTMLSelectElement).value).toBe('y')
  })
  it('the binding’s code stands after the options’', () => {
    const { code } = qx(one(`let v = state('b'); let opts = state(['a', 'b']); return <select aria-label="s" bind:value={v}>{for (const o of opts)}<option key={o}>{o}</option>{/for}</select>`))
    expect(code.indexOf("'value'")).toBeGreaterThan(code.indexOf('insert('))
    expect(code).toContain('MutationObserver')
  })
  it('static options: no observer', () => {
    expect(qx(one(`let v = state('b'); return <select aria-label="s" bind:value={v}><option>a</option><option>b</option></select>`)).code).not.toContain('MutationObserver')
  })
})

describe('QX-HTML-NESTING', () => {
  it.each([
    ['a <div> in a <p>', `return <p>a<div>b</div></p>`],
    ['… also below a <span>', `return <p><span><ul><li>x</li></ul></span></p>`],
    ['an <a> in an <a>', `return <a href="/a">x<b><a href="/b">y</a></b></a>`],
    ['a <button> in a <button>', `return <button>x<span><button>y</button></span></button>`],
    ['a <form> in a <form>', `return <form><div><form></form></div></form>`],
    ['a <td> outside a row', `return <tbody><td>x</td></tbody>`],
    ['a <div> in a <tr>', `return <table><tbody><tr><div>x</div></tr></tbody></table>`],
    ['text in a <table>', `return <table>rows<tbody></tbody></table>`],
    ['a <li> in a <li>', `return <ul><li>a<li>b</li></li></ul>`],
    ['a heading in a heading', `return <h1>a<h2>b</h2></h1>`],
  ])('%s', (_, body) => expect(codes(one(body))).toContain('QX-HTML-NESTING'))

  it.each([
    ['a <span> in a <p>', `return <p>a<span>b</span></p>`],
    ['a <div> in a <button> in a <p> (the button is a scope of its own)', `return <p><button><div>x</div></button></p>`],
    ['an <a> in a cell of a table in an <a>… is not this file’s to say: a link in a list item in a link is', `return <ul><li><a href="/a">x</a></li><li><a href="/b">y</a></li></ul>`],
    ['a whole table', `return <table><caption>c</caption><thead><tr><th>h</th></tr></thead><tbody><tr><td>x</td></tr></tbody></table>`],
    ['rows from a {for} directly in a <table> (inserted as nodes, which nothing moves)', `let rows = state([1]); return <table>{for (const r of rows)}<tr key={r}><td>{r}</td></tr>{/for}</table>`],
    ['a row as a component’s root', `return <tr><td>x</td></tr>`],
    ['a <ul> in a <li> in a <ul>', `return <ul><li>a<ul><li>b</li></ul></li></ul>`],
    ['html in an svg’s foreignObject', `return <p><svg viewBox="0 0 1 1"><foreignObject><div>x</div></foreignObject></svg></p>`],
  ])('not: %s', (_, body) => expect(codes(one(body))).not.toContain('QX-HTML-NESTING'))

  it('says what stands where, and how to write it; az has its own sentence', () => {
    const d = qx(one(`return <p>a<div>b</div></p>`)).errors[0]
    expect(d.message).toBe('<div> stands inside <p>, where HTML does not allow it: the browser moves it out as it reads the markup, and what is bound there loses its place')
    expect(render(d)).toContain('→ Make the <p> a <div>, or the element inside it a <span>')
    expect(render(d, 'az')).toContain('→ <p>-ni <div> edin')
  })
  it('what a component renders into a <p> is not markup of this template', async () => {
    const t = await app({ 'main.qx': `import Box from './box.qx'\nexport default function A() { return <p>a<Box /></p> }`, 'box.qx': `export default function Box() { return <div>b</div> }` })
    expect(t.html()).toBe('<p>a<div>b</div></p>')
  })
})

describe('a state attribute’s boolean is its word', () => {
  it('constants are written into the template', () => {
    const { code } = qx(one(`return <button aria-pressed={true} aria-hidden={false} draggable={true} spellcheck={false} disabled={true} hidden={false}>x</button>`))
    expect(code).toContain(`<button aria-pressed="true" aria-hidden="false" draggable="true" spellcheck="false" disabled>x</button>`)
  })
  it('a state: "true" and "false", and none for null or undefined', async () => {
    const t = await app(one(`let open = state(false), cur = state(undefined)
      return <button aria-expanded={open} aria-current={cur} contenteditable={open} on:click={() => { open = !open; cur = cur ? null : 'page' }}>x</button>`))
    const b = t.q('button')
    expect([b.getAttribute('aria-expanded'), b.getAttribute('aria-current'), b.getAttribute('contenteditable')]).toEqual(['false', null, 'false'])
    b.click()
    expect([b.getAttribute('aria-expanded'), b.getAttribute('aria-current'), b.getAttribute('contenteditable')]).toEqual(['true', 'page', 'true'])
    b.click()
    expect(b.getAttribute('aria-current')).toBe(null)
  })
  it('a value that is a string already is passed as it was (no helper)', () => {
    const { code } = qx(one(`let open = state(false); return <button aria-expanded={open ? 'true' : 'false'} aria-label={\`n \${open}\`} aria-checked={open === undefined ? undefined : String(open)}>x</button>`))
    expect(code).not.toContain('_word$')
  })
  it('other attributes keep HTML’s booleans: present or absent', async () => {
    const t = await app(one(`let on = state(true); return <button disabled={on} data-on={on}>x</button>`))
    expect(t.html()).toBe('<button disabled="" data-on="">x</button>')
  })
})

describe('a component held in a state', () => {
  it('<W /> follows the state: the one before is disposed, the next one made', async () => {
    const t = await app(`function A(props) { return <b>A{props.n}</b> }
      function B(props) { return <i>B{props.n}</i> }
      export default function C() { let W = state(A); let n = state(1)
        return <div on:click={() => { W = W === A ? B : A; n++ }}><W n={n} /></div> }`)
    expect(t.html()).toBe('<div><b>A1</b></div>')
    t.q('div').click()
    expect(t.html()).toBe('<div><i>B2</i></div>')
    t.q('div').click()
    expect(t.html()).toBe('<div><b>A3</b></div>')
  })
  it('a derived, and a destructured prop, alike', async () => {
    const t = await app({
      'main.qx': `import Pick from './pick.qx'
        function A() { return <b>A</b> }
        function B() { return <i>B</i> }
        export default function C() { let on = state(true); let W = derived(on ? A : B)
          return <div on:click={() => (on = !on)}><W /><Pick as={W} /></div> }`,
      'pick.qx': `export default function Pick({ as: As }) { return <span><As /></span> }`,
    })
    expect(t.html()).toBe('<div><b>A</b><span><b>A</b></span></div>')
    t.q('div').click()
    expect(t.html()).toBe('<div><i>B</i><span><i>B</i></span></div>')
  })
  it('an imported or declared component is called as before', () => {
    expect(qx(`function A() { return <b>A</b> }\nexport default function C() { return <div><A /></div> }`).code).not.toContain('Dynamic')
  })
})

describe('QX-CSS-UNUSED', () => {
  it('a brace inside a string is the string’s', () => {
    const r = qx(`export default function C() { return <p class="b">x</p> }\n<style>\np::before { content: "}{" }\n.b::after { content: '{' }\n</style>`)
    expect(r.diagnostics.map((d) => d.code)).toEqual([])
  })
})

describe('props spread onto an element (@qatjs/core/spread)', () => {
  const BTN = `export default function Btn({ label, ...rest }) { return <button type="button" {...rest}>{label}</button> }`
  it('attributes, class, events and aria states of a wrapper component, live', async () => {
    const t = await app({
      'main.qx': `import Btn from './btn.qx'
        export default function A() { let c = state('k'); let on = state(false); let n = state(0)
          return <div><Btn label="L" class={c} data-id="7" title="t" aria-pressed={on} disabled={on} on:click={() => { n++; c = 'z'; on = true }} /><output>{n}</output></div> }`,
      'btn.qx': BTN,
    })
    expect(t.html()).toBe('<div><button type="button" class="k" data-id="7" title="t" aria-pressed="false">L</button><output>0</output></div>')
    t.q('button').click()
    expect(t.html()).toBe('<div><button type="button" class="z" data-id="7" title="t" aria-pressed="true" disabled="">L</button><output>1</output></div>')
  })
  it('an attribute written after the spread wins; one before it gives way', async () => {
    const t = await app({
      'main.qx': `import W from './w.qx'\nexport default function A() { return <W id="given" title="given" /> }`,
      'w.qx': `export default function W(props) { return <p id="before" {...props} title="after">x</p> }`,
    })
    expect([t.q('p').id, t.q('p').title]).toEqual(['given', 'after'])
  })
  it('children, style, a value property, ref and React’s onClick', async () => {
    const t = await app({
      'main.qx': `import W from './w.qx'
        export default function A() { let got = state(''); let el
          mount(() => (got = el.tagName))
          return <div><W ref={el} style={{ color: 'red', fontSize: '12px' }} onClick={() => (got = 'clicked')}><b>kid</b></W><W as="input" value="v" /><output>{got}</output></div> }`,
      'w.qx': `export default function W({ as, ...rest }) { if (as === 'input') return <input aria-label="i" {...rest} />
        return <section {...rest} /> }`,
    })
    expect(t.q('section').innerHTML.replace(/<!---->/g, '')).toBe('<b>kid</b>')
    expect((t.q('section') as HTMLElement).style.cssText).toBe('color: red; font-size: 12px;')
    expect((t.q('input') as HTMLInputElement).value).toBe('v')
    expect(t.q('output').textContent).toBe('SECTION')
    t.q('section').click()
    expect(t.q('output').textContent).toBe('clicked')
  })
  it('a state object: its values follow', async () => {
    const t = await app(`export default function A() { let o = state({ title: 'a', hidden: false })
      return <p {...o} on:click={() => { o.title = 'b'; o.hidden = true }}>x</p> }`)
    t.q('p').click()
    expect(t.html()).toBe('<p title="b" hidden="">x</p>')
  })
})

describe('bind: to a signal held in a const or imported', () => {
  it('reads it and writes it with its set', async () => {
    const t = await app({
      'main.qx': `import { signal } from '@qatjs/core'
        import { shared } from './s.js'
        export default function A() { const q = signal('a')
          return <div><input id="q" aria-label="q" bind:value={q} /><input id="s" aria-label="s" bind:value={shared} /><output>{q}|{shared}</output></div> }`,
      's.js': `import { signal } from '@qatjs/core'\nexport const shared = signal('x')`,
    })
    for (const [id, v] of [['#q', 'b'], ['#s', 'y']]) {
      const el = t.q(id) as HTMLInputElement
      el.value = v
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    expect(t.q('output').textContent).toBe('b|y')
  })
  it('a const that is plainly no signal is still refused', () => {
    expect(codes(one(`const o = 1; return <input aria-label="x" bind:value={o} />`))).toContain('QX-BIND-TARGET')
  })
})

describe('QX-REACT-ATTR: React’s names for what markup spells another way (D345)', () => {
  const apply = (src: string) => {
    const r = qx(src)
    const edits = r.errors.flatMap((d) => d.fix?.edits ?? []).sort((a, b) => b.start - a.start)
    return edits.reduce((t, e) => t.slice(0, e.start) + e.text + t.slice(e.end), src)
  }
  it.each([
    ['strokeWidth', 'stroke-width'],
    ['strokeLinecap', 'stroke-linecap'],
    ['fillRule', 'fill-rule'],
    ['clipPath', 'clip-path'],
    ['xlinkHref', 'xlink:href'],
    ['ariaLabel', 'aria-label'],
    ['ariaLabelledBy', 'aria-labelledby'],
    ['defaultValue', 'value'],
    ['httpEquiv', 'http-equiv'],
    ['className', 'class'],
  ])('%s is %s, with the fix-it', (name, real) => {
    const d = qx(one(`return <svg ${name}="x" />`)).errors[0]
    expect([d.code, d.message, d.fix?.edits[0].text]).toEqual(['QX-REACT-ATTR', `\`${name}\` is React syntax, which Qat does not read`, real])
  })
  it('the fix-its applied, an icon written React’s way is SVG', async () => {
    const fixed = apply(one(`return <svg viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" ariaLabel="x"><path fillRule="evenodd" d="M0 0" /></svg>`))
    const t = await app(fixed)
    expect(t.html()).toBe('<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" aria-label="x"><path fill-rule="evenodd" d="M0 0"></path></svg>')
  })
  it.each(['viewBox', 'preserveAspectRatio', 'gradientUnits', 'tabIndex', 'readOnly', 'maxLength', 'stdDeviation'])('%s is as written', (name) => {
    expect(codes(one(`return <svg ${name}="x" />`))).not.toContain('QX-REACT-ATTR')
  })
  it('a component’s or a custom element’s prop is its own name', () => {
    expect(codes(`function Icon(p) { return <i>{p.strokeWidth}</i> }\nexport default function A() { return <div><Icon strokeWidth={2} /><my-icon strokeWidth={2} defaultValue="x" /></div> }`)).not.toContain('QX-REACT-ATTR')
  })
  it('dangerouslySetInnerHTML is innerHTML', () => {
    expect(codes(one(`return <p dangerouslySetInnerHTML={{ __html: '<b>x</b>' }} />`))).toContain('QX-REACT-ATTR')
  })
})

describe('a function named use… is one a component’s setup calls (D345)', () => {
  it('effect and watch in it belong to the component, in .qx and in .tsx', async () => {
    const t = await app(`function useDouble(n) { let d = { v: 0 }; effect(() => { d.v = n() * 2; window.__d = d.v }); return d }
      const useLog = (n) => { watch(n(), (now, before) => (window.__w = before + '>' + now)) }
      export default function A() { let n = state(1); useDouble(() => n); useLog(() => n); return <button on:click={() => n++}>{n}</button> }`)
    t.q('button').click()
    expect([(window as any).__d, (window as any).__w]).toEqual([4, '1>2'])
    t.dispose()
    expect(codes(`import { effect, state } from '@qatjs/core'\nfunction useX(n: () => number) { effect(() => { n() }) }\nexport default function A() { const n = state(1); useX(n); return <p>{n()}</p> }`, { filename: 'a.tsx' } as any)).not.toContain('QX-MACRO-PLACEMENT')
  })
  it('in any other nested function — a handler — it is still refused', () => {
    expect(codes(one(`let n = state(1); const go = () => { effect(() => { n }) }; return <button on:click={go}>x</button>`))).toContain('QX-MACRO-PLACEMENT')
  })
  it('an import under a name that ends in $ stays (it was dropped, and the call threw)', () => {
    const { code } = qx(`import { signal as sig$ } from '@qatjs/core'\nexport default function A() { const s = sig$(1); return <p>{s()}</p> }`)
    expect(code).toContain('signal as sig$')
  })
})

describe('a <table>’s rows stand in a <tbody>: the compiler writes it (D346)', () => {
  it('rows written directly in a <table>, static and from a {for}, between its own parts', async () => {
    const t = await app(one(`let rows = state([1, 2])
      return <div><table><caption>c</caption><tr><th>h</th></tr>{for (const r of rows)}<tr key={r}><td>{r}</td></tr>{/for}<tfoot><tr><td>f</td></tr></tfoot></table><button on:click={() => rows.push(3)}>add</button></div>`))
    expect(t.q('table').innerHTML.replace(/<!---->/g, '')).toBe('<caption>c</caption><tbody><tr><th>h</th></tr><tr><td>1</td></tr><tr><td>2</td></tr></tbody><tfoot><tr><td>f</td></tr></tfoot>')
    t.q('button').click()
    expect(t.all('tbody tr').length).toBe(4)
  })
  it('a table written whole is as written; a table of components is theirs to fill', () => {
    expect(qx(one(`return <table><thead><tr><th>h</th></tr></thead><tbody><tr><td>x</td></tr></tbody></table>`)).code).toContain(`template('<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>x</td></tr></tbody></table>')`)
    expect(qx(`function Head() { return <thead><tr><th>h</th></tr></thead> }\nexport default function A() { return <table><Head /></table> }`).code).not.toContain('<tbody>')
  })
  it('the scoped style reaches the written <tbody> too', () => {
    const { code } = qx(`export default function A() { return <table><tr><td>x</td></tr></table> }\n<style>\ntd { color: red }\n</style>`)
    expect(code).toMatch(/<table q-\w+><tbody q-\w+><tr q-\w+>/)
  })
})


describe('among a component’s roots: an expression, and a comment (D350, found migrating real React apps)', () => {
  it('`{expr}` after a root is a root: shown, and shown again when what it reads changes', async () => {
    const t = await app(one(`let n = state(1)
      return (
        <button on:click={() => n++}>more</button>
        {n * 2}
        <p>end</p>
      )`))
    const text = () => document.body.textContent!.replace(/\s+/g, ' ').trim()
    expect(text()).toMatch(/more2end$/)
    t.q('button').click()
    expect(text()).toMatch(/more4end$/)
  })
  it('a comment in braces among the roots is nothing, wherever it stands after the first; a JS comment too', () => {
    for (const body of [`<h1>a</h1>\n{/* then */}\n<p>b</p>`, `<h1>a</h1>\n<p>b</p>\n{/* end */}`, `/* first */\n<h1>a</h1>\n/* then */\n<p>b</p>`]) {
      const r = qx(one(`return (\n${body}\n)`))
      expect(r.diagnostics).toEqual([])
      expect(r.code).toMatch(/\[_tpl\$1\(\), _tpl\$2\(\)\]/)
      expect(r.code).not.toMatch(/\{\s*\/\*/)
    }
  })
  it('a block statement on the line after an element is a block statement', () => {
    const r = qx(`export default function A() {\n  const el = <p>x</p>\n  { console.log(el) }\n  return <div>{el}</div>\n}`)
    expect(r.diagnostics).toEqual([])
    expect(r.code).toContain('{ console.log(el) }')
  })
})

describe('an expression as the first of a component’s roots (D351: what a React fragment that begins with one becomes)', () => {
  it('`{expr}` before a root, in the result’s parentheses, is a root: shown, and shown again', async () => {
    const t = await app(one(`let n = state(1)
      return (
        {n * 2}
        <button on:click={() => n++}>more</button>
        <p>end</p>
      )`))
    const text = () => document.body.textContent!.replace(/\s+/g, ' ').trim()
    expect(text()).toMatch(/2more\s?end$/)
    t.q('button').click()
    expect(text()).toMatch(/4more\s?end$/)
  })
  it('a layout: children first; an arrow that is its roots; a block after the expression', () => {
    for (const src of [
      `export default function Layout({ children }) {\n  return (\n    {children}\n    <footer>f</footer>\n  )\n}`,
      `export const Layout = ({ children }) => (\n  {children}\n  <footer>f</footer>\n)`,
      `export default function Layout({ children }) {\n  return ((\n    {children}\n    <footer>f</footer>\n  ))\n}`,
      `export default function A(props) {\n  return ( {props.title} {if (props.more)}<p>more</p>{/if} <footer>f</footer> )\n}`,
    ]) {
      const r = qx(src)
      expect(r.diagnostics).toEqual([])
      expect(r.code).toMatch(/footer/)
    }
  })
  it('an object in parentheses is still an object, a comparison still a comparison', () => {
    // (not the result's parentheses; no root after it; a `<` that opens no element)
    for (const src of [
      `export const pick = (a, b) => ({ a } < b)\nexport default function A() { return <p>x</p> }`,
      `export const box = (children) => ({ children })\nexport default function A() { return <p>x</p> }`,
      `export function f(a, b) { return call({ a } <b)\n}\nexport default function A() { return <p>x</p> }`,
    ]) {
      const r = qx(src)
      expect(r.diagnostics).toEqual([])
      expect(r.code).toMatch(/\{ (a|children) \}/)
    }
  })
})
