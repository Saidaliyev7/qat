// @vitest-environment happy-dom
// Corpus: JSX (SPEC §4) — attributes, directives, events, bindings, text, structure, errors.
import { afterEach, describe, expect, it } from 'vitest'
import { app, codes, qx } from '../harness'

const g = globalThis as any
afterEach(() => {
  document.body.innerHTML = ''
})
const one = (body: string) => app(`export default function A() { ${body} }`)

describe('jsx: static structure', () => {
  it('static attributes are in the template', () => {
    expect(qx(`export default function A() { return <a href="/x" title='t' data-k="1">x</a> }`).code).toContain(`template('<a href="/x" title="t" data-k="1">x</a>')`)
  })
  it('boolean attributes', async () => {
    const t = await one(`return <input disabled readonly={true} hidden={false} />`)
    expect(t.html()).toBe('<input disabled="" readonly="">')
  })
  it('void elements have no closing tag', () => {
    expect(qx(`export default function A() { return <p><br /><img src="a.png" alt="" /></p> }`).code).toContain(`'<p><br><img src="a.png" alt=""></p>'`)
  })
  it('text is escaped', async () => {
    const t = await one(`return <p>{'<b>&'} 1 &lt; 2</p>`)
    expect(t.q('p').textContent).toBe('<b>& 1 < 2')
  })
  it('attribute values are escaped', async () => {
    const t = await one(`return <p title={'say "hi" & go'}>x</p>`)
    expect(t.q('p').title).toBe('say "hi" & go')
  })
  it('JSX whitespace rules: indentation and newlines collapse', async () => {
    const t = await one(`return (
      <p>
        Hello
        world,   friend
      </p>
    )`)
    expect(t.q('p').textContent).toBe('Hello world,   friend')
  })
  it('literal expressions are static text', () => {
    expect(qx(`export default function A() { return <p>{'a'}{1}{\`b\`}</p> }`).code).toContain(`'<p>a1b</p>'`)
  })
  it('compile-time constants fold into the template (no binder, no effect)', async () => {
    const src = `const SIZE = 3
const KIND = 'box'
export default function A() {
  const label = \`size \${SIZE * 2}\`
  const on = !false
  return <p class={KIND} data-size={SIZE} title={label} hidden={!on} class:on={on} class:off={SIZE > 5 ? true : ''} style:width={SIZE + 'px'}>{label}!</p>
}`
    const code = qx(src).code
    expect(code).toContain(`template('<p class="box" data-size="3" title="size 6">size 6!</p>')`)
    expect(code).toContain(`.classList.add('on')`)
    expect(code).toContain(`.style.setProperty('width', '3px')`)
    expect(code).not.toMatch(/\b(attr|prop|toggleClass|style|insert)\(/)
    const t = await app(src)
    expect(t.html()).toBe('<p class="box on" data-size="3" title="size 6" style="width: 3px;">size 6!</p>')
  })
  it('values that cannot change but are not compile-time constants go to binders as values (D35)', async () => {
    const src = `function cb() {}
export default function A() {
  let rows = state([{ id: 1, on: true }, { id: 2, on: false }])
  return <ul>{for (const { id, on } of rows)}<li id={'r' + id} class:on={on} style:order={id} title={cb} /><my-el fn={cb} cfg={id} />{/for}</ul>
}`
    const code = qx(src).code
    expect(code).toContain(`attr(_li$1, 'id', 'r' + id)`)
    expect(code).toContain(`toggleClass(_li$1, 'on', on)`)
    expect(code).toContain(`style(_li$1, 'order', id)`)
    // functions, and custom-element props of unknown type, stay getters
    expect(code).toContain(`attr(_li$1, 'title', () => cb)`)
    expect(code).toContain(`prop(_myel$1, 'fn', () => cb)`)
    expect(code).toContain(`prop(_myel$1, 'cfg', () => id)`)
    const t = await app(src)
    const li = t.q('li') as HTMLElement
    expect([li.id, li.className, li.style.order, li.title]).toEqual(['r1', 'on', '1', 'function cb() {}'])
  })
  it('what is not a compile-time constant keeps its binder', () => {
    const code = qx(`import { X } from './x'
export default function A({ id }: { id: string }) {
  const { a } = { a: 'x' }
  let n = state(1)
  const d = derived(n + 1)
  return <p title={X} id={id} data-a={a} data-d={d} data-n={n * 2} />
}`).code
    for (const name of ['title', 'id', 'data-a', 'data-d', 'data-n']) expect(code).toContain(`attr(_p$1, '${name}', `)
  })
  it('<title> and <textarea> content is text only: one binding, no markers (RCDATA)', async () => {
    const src = 'export default function A() { let n = state(\'Kettle\'); return <div><title>{n} · `Shop` \\ $</title><b on:click={() => (n = \'Lamp\')}>x</b></div> }'
    expect(qx(src).code).toContain("prop(_title$1, 'textContent', () => `${n()} · \\`Shop\\` \\\\ $`)")
    const t = await app(src)
    expect(t.q('title').textContent).toBe('Kettle · `Shop` \\ $')
    t.q('b').click()
    expect(t.q('title').textContent).toBe('Lamp · `Shop` \\ $')
  })
  it('comments in JSX are dropped', async () => {
    const t = await one(`return <p>{/* note */}x</p>`)
    expect(t.html()).toBe('<p>x</p>')
  })
  it('adjacent static text and dynamic parts', async () => {
    const t = await one(`let n = state(3); return <p>a {n} b {n * 2} c</p>`)
    expect(t.q('p').textContent).toBe('a 3 b 6 c')
  })
  it('nested elements keep paths right', async () => {
    const t = await one(`let n = state(1); return <div><span>x</span><ul><li>a</li><li>{n}</li></ul><b>{n + 1}</b></div>`)
    expect(t.html()).toBe('<div><span>x</span><ul><li>a</li><li>1</li></ul><b>2</b></div>')
  })
  it('several roots in a conditional expression', async () => {
    const t = await one(`let a = state(true); return <div>{a ? <b>yes</b> : <i>no</i>}</div>`)
    expect(t.html()).toBe('<div><b>yes</b></div>')
  })
  it('JSX in variables and arrays', async () => {
    const t = await one(`const head = <h1>T</h1>; const items = [<li>a</li>, <li>b</li>]; return <section>{head}<ul>{items}</ul></section>`)
    expect(t.html()).toBe('<section><h1>T</h1><ul><li>a</li><li>b</li></ul></section>')
  })
  it('a single dynamic child becomes the whole content (no markers)', () => {
    const out = qx(`export default function A() { let n = state(0); return <p>{n}</p> }`).code
    expect(out).toContain(`template('<p></p>')`)
    expect(out).toMatch(/insert\(_p\$1, n\)/)
  })
  it('custom elements: unknown attributes are properties, data-/aria- stay attributes', () => {
    const out = qx(`export default function A() { const v = { a: 1 }; return <my-el config={v} data-x={v.a} aria-label={v.a}/> }`).code
    expect(out).toMatch(/prop\(_myel\$1, 'config'/)
    expect(out).toMatch(/attr\(_myel\$1, 'data-x'/)
    expect(out).toMatch(/attr\(_myel\$1, 'aria-label'/)
  })
  it('svg roots and svg-only fragments', () => {
    expect(qx(`export default function A() { return <svg viewBox="0 0 2 2"><circle r="1"/></svg> }`).code).toContain(`'<svg viewBox="0 0 2 2"><circle r="1"></circle></svg>'`)
    expect(qx(`export default function A() { return <circle r="1"/> }`).code).toContain(`, true)`)
  })
})

describe('jsx: attributes and properties', () => {
  it('dynamic attribute', async () => {
    const t = await one(`let href = state('/a'); return <a href={href} on:click|prevent={() => (href = '/b')}>x</a>`)
    expect(t.q('a').getAttribute('href')).toBe('/a')
    t.q('a').click()
    expect(t.q('a').getAttribute('href')).toBe('/b')
  })
  it('null and false remove an attribute', async () => {
    const t = await one(`let v = state('x'); return <p title={v} on:click={() => (v = null)}>p</p>`)
    t.q('p').click()
    expect(t.q('p').hasAttribute('title')).toBe(false)
  })
  it('an enumerated attribute keeps its keyword (spellcheck="false"), and a boolean is that keyword (D344: false removed it, and the default is on)', async () => {
    // the JSX types accept the keywords (packages/qat/types/jsx.d.ts EnumeratedValues): examples/docs'
    // editor writes spellcheck="false", which `qatjs check` rejected as "string is not boolean"
    const t = await one(`return <textarea aria-label="x" spellcheck="false" draggable="true" translate="no" />`)
    const el = t.q('textarea')
    expect([el.getAttribute('spellcheck'), el.getAttribute('draggable'), el.getAttribute('translate')]).toEqual(['false', 'true', 'no'])
    const off = await one(`let s = state(false); return <textarea aria-label="y" spellcheck={s} />`)
    expect(off.q('textarea').getAttribute('spellcheck')).toBe('false')
  })
  it('value and checked are properties', () => {
    const out = qx(`export default function A() { let v = state('a'); return <input value={v} checked={!!v} /> }`).code
    expect(out).toMatch(/prop\(_input\$1, 'value'/)
    expect(out).toMatch(/prop\(_input\$1, 'checked'/)
  })
  it('class={expr} uses className', async () => {
    const t = await one(`let on = state(true); return <p class={on ? 'a b' : 'c'} on:click={() => (on = !on)}>x</p>`)
    expect(t.q('p').className).toBe('a b')
    t.q('p').click()
    expect(t.q('p').className).toBe('c')
  })
  it('class:name together with a static class', async () => {
    const t = await one(`let on = state(false); return <p class="base" class:active={on} on:click={() => (on = true)}>x</p>`)
    t.q('p').click()
    expect(t.q('p').className).toBe('base active')
  })
  it('class:name without a value is a static class', () => {
    expect(qx(`export default function A() { return <p class:x/> }`).code).toContain(`'<p class="x"></p>'`)
  })
  it('style={{…}} with an object literal sets each property', async () => {
    const t = await one(`let c = state('red'); return <p style={{ color: c, fontSize: '2px', '--gap': '1px' }} on:click={() => (c = 'blue')}>x</p>`)
    const p = t.q('p')
    expect(p.style.color).toBe('red')
    expect(p.style.fontSize).toBe('2px')
    expect(p.style.getPropertyValue('--gap')).toBe('1px')
    p.click()
    expect(p.style.color).toBe('blue')
  })
  it('a custom element’s static camelCase or non-string value is its property, typed; a plain string attribute stays an attribute (B3)', async () => {
    const t = await one(`return <x-pick autoApply={true} max={5} label="Day" placeholder="Pick" data-x={1} />`)
    const el: any = t.q('x-pick')
    expect(el.autoApply).toBe(true) // (as an attribute, HTML would have lowercased it: autoapply)
    expect(el.max).toBe(5)
    expect(el.getAttribute('max')).toBe('5') // (and its attribute, for the server's HTML and a bridge's observed attributes)
    expect(el.getAttribute('auto-apply')).toBe('')
    expect(el.getAttribute('label')).toBe('Day')
    expect(el.getAttribute('data-x')).toBe('1')
    expect(qx(`export default function A() { return <x-pick autoApply={true} /> }`).code).toContain(`'<x-pick auto-apply=""></x-pick>'`)
  })
  it('an object literal as an attribute value is the object (B2: `() => ({…})`, never a block)', async () => {
    // (one property once read as a labeled block, its value undefined; two, a syntax error)
    const t = await one(`let n = state(1); return <p title={{ toString: () => 'one' }} data-n={{ n, toString: () => 'n=' + n }} on:click={() => n++}>x</p>`)
    expect(t.q('p').title).toBe('one')
    expect(t.q('p').getAttribute('data-n')).toBe('n=1')
    t.q('p').click()
    expect(t.q('p').getAttribute('data-n')).toBe('n=2')
  })
  it('style="…" is static; style:prop is one property', async () => {
    const t = await one(`let w = state(10); return <p style="margin: 1px" style:width={w + 'px'}>x</p>`)
    expect(t.q('p').style.margin).toBe('1px')
    expect(t.q('p').style.width).toBe('10px')
  })
  it('style={expr} (non-literal) becomes a style string', async () => {
    const t = await one(`const s = { color: 'green', backgroundColor: 'red' }; return <p style={s}>x</p>`)
    expect(t.q('p').style.color).toBe('green')
    expect(t.q('p').style.backgroundColor).toBe('red')
  })
  it('namespaced attributes pass through', () => {
    expect(qx(`export default function A() { return <svg><use xlink:href="#a"/></svg> }`).code).toContain('xlink:href="#a"')
  })
  it('identifiers bound inside the reactive expression are plain values (no u())', () => {
    const out = qx(`import { items } from './store'
      export default function A() {
        let total = derived(items.reduce((a, x) => a + x.price, 0))
        return <ul on:click={(e) => { const t = e.target; let n = 0; for (const k of [1]) n += k; console.log(t, n) }}>
          {items.map(({ name }, i) => <li>{i}:{name}</li>)}{total}
        </ul>
      }`).code
    expect(out).toContain('u(items).reduce((a, x) => a + x.price, 0)')
    expect(out).toContain('console.log(t, n)')
    expect(out).toMatch(/u\(items\)\.map\(\(\{ name \}, i\) =>/)
    expect(out).not.toMatch(/u\((a|x|e|t|n|k|i|name)\)/)
  })
  it('imported values in attributes are read through u()', () => {
    const out = qx(`import { theme } from './store'
      export default function A() { return <p class={theme}>x</p> }`).code
    expect(out).toContain('u(theme)')
  })
})

describe('jsx: events', () => {
  it('on:click', async () => {
    g.__n = 0
    const t = await one(`return <button on:click={() => __n++}>b</button>`)
    t.q('button').click()
    expect(g.__n).toBe(1)
  })
  it('|prevent and |stop', async () => {
    g.__outer = 0
    const t = await one(`return <div on:click={() => __outer++}><a href="#" on:click|prevent|stop={() => {}}>x</a></div>`)
    const e = new MouseEvent('click', { bubbles: true, cancelable: true })
    t.q('a').dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    expect(g.__outer).toBe(0)
  })
  it('|once', async () => {
    g.__n = 0
    const t = await one(`return <button on:click|once={() => __n++}>b</button>`)
    t.q('button').click()
    t.q('button').click()
    expect(g.__n).toBe(1)
  })
  it('|self', async () => {
    g.__n = 0
    const t = await one(`return <div on:click|self={() => __n++}><i>x</i></div>`)
    t.q('i').click()
    expect(g.__n).toBe(0)
    t.q('div').click()
    expect(g.__n).toBe(1)
  })
  it('|capture and |passive become listener options', () => {
    const out = qx(`export default function A() { return <div on:touchstart|passive={() => 1} on:click|capture={() => 2}/> }`).code
    expect(out).toContain('{ passive: true }')
    expect(out).toContain('{ capture: true }')
  })
  it('a handler reference (not an arrow)', async () => {
    g.__n = 0
    const t = await one(`const go = () => __n++; return <button on:click={go}>b</button>`)
    t.q('button').click()
    expect(g.__n).toBe(1)
  })
  it('non-delegated events (focus) still work', async () => {
    g.__n = 0
    const t = await one(`return <input on:focus={() => __n++} />`)
    t.q('input').dispatchEvent(new FocusEvent('focus'))
    expect(g.__n).toBe(1)
  })
  it('errors: missing handler, unknown modifier', () => {
    expect(codes(`export default function A() { return <p on:click /> }`)).toContain('QX-ON-HANDLER')
    expect(codes(`export default function A() { return <p on:click|later={() => 1} /> }`)).toContain('QX-MODIFIER')
  })
})

describe('jsx: bind:', () => {
  it('bind:value on <select> uses change', async () => {
    const t = await one(`let v = state('b'); return <div><select bind:value={v}><option value="a">a</option><option value="b">b</option></select><p>{v}</p></div>`)
    const sel = t.q('select') as HTMLSelectElement
    expect(sel.value).toBe('b')
    sel.value = 'a'
    sel.dispatchEvent(new Event('change', { bubbles: true }))
    expect(t.q('p').textContent).toBe('a')
  })
  it('bind:value to a deep state property', async () => {
    const t = await one(`let form = state({ name: 'x' }); return <div><input bind:value={form.name} /><p>{form.name}</p></div>`)
    const input = t.q('input') as HTMLInputElement
    input.value = 'y'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(t.q('p').textContent).toBe('y')
  })
  it('bind:value on a range uses valueAsNumber', () => {
    expect(qx(`export default function A() { let v = state(1); return <input type="range" bind:value={v} /> }`).code).toContain('v.set(_input$1.valueAsNumber)')
  })
  it('bind:files', () => {
    expect(qx(`export default function A() { let f = state(null); return <input type="file" bind:files={f} /> }`).code).toContain('_input$1.files')
  })
  it('errors: non-assignable target, unknown binding', () => {
    expect(codes(`export default function A() { return <input bind:value={1 + 1} /> }`)).toContain('QX-BIND-TARGET')
    expect(codes(`export default function A() { const c = 1; return <input bind:value={c} /> }`)).toContain('QX-BIND-TARGET')
    expect(codes(`export default function A() { let v = state(1); return <input bind:size={v} /> }`)).toContain('QX-BIND-UNKNOWN')
  })
})

describe('jsx: ref', () => {
  it('ref={el} assigns the element', async () => {
    const t = await one(`let el; mount(() => (globalThis.__el = el)); return <p ref={el}>x</p>`)
    expect(g.__el).toBe(t.q('p'))
  })
  it('ref={fn} calls the function', async () => {
    await one(`return <p ref={(e) => (globalThis.__el2 = e.tagName)}>x</p>`)
    expect(g.__el2).toBe('P')
  })
  it('ref to a state stores the element in it', async () => {
    const t = await one(`let el = state(null); return <p ref={el}>{el ? el.tagName : ''}</p>`)
    expect(t.text()).toBe('P')
  })
})

describe('jsx: errors (React syntax and more)', () => {
  it('className with a fix-it', () => {
    const d = qx(`export default function A() { return <p className="x" /> }`).diagnostics[0]
    expect(d.code).toBe('QX-REACT-ATTR')
    expect(d.fix!.edits[0].text).toBe('class')
  })
  it('htmlFor with a fix-it', () => {
    expect(qx(`export default function A() { return <label htmlFor="a" /> }`).diagnostics[0].fix!.edits[0].text).toBe('for')
  })
  it('a variable a ref={…} assigns holds an element: read as it is, never through u() (9b B2)', () => {
    const code = qx(`export default function A() { let input; return <p><input aria-label="a" ref={input} /><button on:click={() => input.focus()}>x</button></p> }`).code
    expect(code).toContain('() => input.focus()')
    expect(code).not.toContain('u(input)')
  })
  it('onClick on an element is on:click (9b B3: React names are accepted on elements; corpus/events.test.ts)', () => {
    const r = qx(`export default function A() { return <button onClick={() => 1}>x</button> }`)
    expect(r.errors).toEqual([])
    expect(r.code).toContain(`on(_button$1, 'click', () => 1)`)
  })
  it('fragments', () => {
    expect(codes(`export default function A() { return <><p/></> }`)).toContain('QX-FRAGMENT')
  })
  it('spreading onto elements is @qatjs/core/spread (D344; corpus/markup.test.ts)', () => {
    const r = qx(`export default function A(p) { return <p {...p} /> }`)
    expect(r.errors).toEqual([])
    expect(r.code).toContain(`from '@qatjs/core/spread'`)
  })
  it('key outside {for} warns', () => {
    const r = qx(`export default function A() { return <p key="x" /> }`)
    expect(r.warnings.map((d) => d.code)).toEqual(['QX-KEY-OUTSIDE-FOR'])
    expect(r.code).not.toContain('key')
  })
  it('adjacent roots without whitespace', () => {
    expect(codes(`export default function A() { return <p/><b/> }`)).toContain('QX-ADJACENT-ROOTS')
  })
  it('unknown transition', () => {
    expect(codes(`export default function A() { return <p transition:spin /> }`)).toContain('QX-TRANSITION')
  })
  it('transition:fade imports @qatjs/core/transition', () => {
    const out = qx(`export default function A() { return <p transition:fade={{ duration: 100 }}>x</p> }`).code
    expect(out).toContain("from '@qatjs/core/transition'")
    expect(out).toMatch(/transition\(_p\$1, fade, \{ duration: 100 \}\)/)
  })
})
