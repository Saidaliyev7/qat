// @vitest-environment happy-dom
// Values nobody writes on purpose and everybody writes by accident (D355): a prop that was not
// given, a count where a yes or no is meant, a date where text is meant. Each of these compiled
// with no word and did the wrong thing on the page.
import { describe, expect, it } from 'vitest'
import { app, qx } from '../harness'

const C = (body: string) => `export default function A(props) { ${body} }`
const mount = async (body: string) => (document.body.replaceChildren(), app(C(body)))

describe('a child that is an object', () => {
  // (the component was not rendered at all — "Cannot read properties of undefined (reading
  // 'length')" on the console, and a blank where it stood)
  it('is its text, as in a template literal: a Date, a plain object, a Map, a Promise', async () => {
    for (const [v, text] of [['new Date(0)', String(new Date(0))], ['{ a: 1 }', '[object Object]'], ['new Map()', '[object Map]'], ['Promise.resolve(1)', '[object Promise]'], ['{ toString: () => "said" }', 'said']] as const) {
      await mount(`const v = ${v}; return <p id="p">{v}</p>`)
      expect(document.getElementById('p')?.textContent, v).toBe(text)
    }
  })
  it('also when it comes later, and among other children', async () => {
    const t = await mount(`let v = state('text'); return <div><button on:click={() => (v = new Date(0))}>go</button><p id="p">a {v} b</p></div>`)
    t.q('button').click()
    expect(document.getElementById('p')!.textContent).toBe(`a ${new Date(0)} b`)
  })
  it('a node, an array, a function and nothing are what they were', async () => {
    await mount(`const el = document.createElement('i'); return <p id="p">{el}{[1, [2, null]]}{() => 'f'}{null}{false}{0}</p>`)
    expect(document.getElementById('p')!.innerHTML.replace(/<!--.*?-->/g, '')).toBe('<i></i>12f0')
  })
})

describe('class={…} that is not there', () => {
  // (`class={props.class}` in a component nobody gave a class: class="undefined" on the page)
  it('undefined, null and false are no class — from a state, from a prop, and when it goes', async () => {
    for (const v of ['undefined', 'null', 'false']) {
      await mount(`let v = state(${v}); return <a id="a" class={v}>x</a>`)
      expect(document.getElementById('a')!.className, v).toBe('')
    }
    await mount(`return <a id="a" class={props.cls}>x</a>`)
    expect(document.getElementById('a')!.className).toBe('')
    const t = await mount(`let v = state('on'); return <button id="a" class={v} on:click={() => (v = undefined)}>x</button>`)
    expect(document.getElementById('a')!.className).toBe('on')
    t.q('button').click()
    expect(document.getElementById('a')!.className).toBe('')
  })
})

describe('an attribute that is there or is not', () => {
  // (`disabled={errors.length}` with no errors was disabled="0": disabled)
  it('0, an empty string and NaN are "not": the attribute is absent, a state or a constant', async () => {
    for (const v of ['0', "''", 'NaN', 'null', 'undefined', 'false']) {
      await mount(`let v = state(${v}); return <form><button id="b" disabled={v}>b</button><div id="h" hidden={v}>h</div><details id="d" open={v}>d</details><input id="i" required={v} readonly={v} /></form>`)
      const has = (id: string, a: string) => document.getElementById(id)!.hasAttribute(a)
      expect([has('b', 'disabled'), has('h', 'hidden'), has('d', 'open'), has('i', 'required'), has('i', 'readonly')], v).toEqual([false, false, false, false, false])
      // (and written where the compiler knows the value: into the template)
      await mount(`const v = ${v}; return <form><button id="b" disabled={v}>b</button><input id="i" type="checkbox" checked={v} /></form>`)
      expect([has('b', 'disabled'), has('i', 'checked')], 'constant ' + v).toEqual([false, false])
    }
  })
  it('true, a number and a word are "is": the word stays (hidden="until-found")', async () => {
    await mount(`let n = state(3); let w = state('until-found'); let y = state(true); return <form><button id="b" disabled={n}>b</button><div id="h" hidden={w}>h</div><details id="d" open={y}>d</details></form>`)
    expect([document.getElementById('b')!.hasAttribute('disabled'), document.getElementById('h')!.getAttribute('hidden'), document.getElementById('d')!.getAttribute('open')]).toEqual([true, 'until-found', ''])
  })
  it('it follows its value: 2 errors, then none', async () => {
    const t = await mount(`let errors = state([1, 2]); return <button id="b" disabled={errors.length} on:click={() => (errors = [])}>b</button>`)
    const b = document.getElementById('b') as HTMLButtonElement
    expect(b.hasAttribute('disabled')).toBe(true)
    b.removeAttribute('disabled')
    t.q('button').click()
    expect(b.hasAttribute('disabled')).toBe(false)
  })
  it('an attribute that is a value keeps 0 and the empty string', async () => {
    await mount(`let v = state(0); let e = state(''); return <ol><li id="l" value={v} tabindex={v} title={e} data-n={v}>x</li></ol>`)
    const l = document.getElementById('l')!
    expect([l.getAttribute('tabindex'), l.getAttribute('title'), l.getAttribute('data-n')]).toEqual(['0', '', '0'])
  })
})

describe('a field’s value that is not there', () => {
  // (`<input value={user.name}>` before the user arrived showed the word "undefined")
  it('undefined and null are an empty field: at first, later, and through bind:value', async () => {
    const t = await mount(`let v = state(undefined); let w = state('typed'); let b = state(undefined); return <form><input id="i" value={v} /><textarea id="t" value={v} /><input id="w" value={w} /><input id="b" bind:value={b} /><button type="button" on:click={() => (w = undefined)}>clear</button></form>`)
    const value = (id: string) => (document.getElementById(id) as HTMLInputElement).value
    expect([value('i'), value('t'), value('w'), value('b')]).toEqual(['', '', 'typed', ''])
    t.q('button').click()
    expect(value('w')).toBe('')
  })
  it('a <select> whose value is not there throws nothing', async () => {
    const errors: unknown[] = []
    const orig = console.error
    console.error = (...a: unknown[]) => errors.push(a[0])
    try {
      await mount(`let v = state(undefined); return <select id="s" value={v}><option value="">none</option><option value="a">a</option></select>`)
    } finally {
      console.error = orig
    }
    expect(errors).toEqual([])
    expect((document.getElementById('s') as HTMLSelectElement).value).toBe('')
  })
  it('a checkbox and a radio with no value keep the one they have without any, "on": what the form sends (qat/ui’s <Checkbox> sent "undefined")', async () => {
    await mount(`let v = state(undefined); return <form><input id="c" type="checkbox" value={v} /><input id="r" type="radio" value={v} /><input id="g" type="checkbox" value="given" /></form>`)
    expect(['c', 'r', 'g'].map((id) => (document.getElementById(id) as HTMLInputElement).value)).toEqual(['on', 'on', 'given'])
  })
  it('0 and false are values', async () => {
    await mount(`let v = state(0); return <input id="i" value={v} />`)
    expect((document.getElementById('i') as HTMLInputElement).value).toBe('0')
  })
})

describe('the same through a spread', () => {
  it('disabled: 0 and class: undefined in {...rest} are "not" and none', async () => {
    document.body.replaceChildren()
    await app(`function B({ label, ...rest }) { return <button id="b" {...rest}>{label}</button> }\nexport default function A() { return <B label="x" disabled={0} hidden="" class={undefined} title={0} /> }`)
    const b = document.getElementById('b')!
    expect([b.hasAttribute('disabled'), b.hasAttribute('hidden'), b.getAttribute('class'), b.getAttribute('title')]).toEqual([false, false, null, '0'])
  })
})

describe('markup that cannot be what it says: said at compile time, not found on the page', () => {
  const errors = (body: string) => { try { return qx(C(body)).errors.map((e) => e.code) } catch (e: any) { return ['COMPILER THREW: ' + e.message] } }
  it('the compiler says it and does not throw: a namespaced tag, a character reference that is no character', () => {
    // (`base.replace is not a function` and `Invalid code point 1114112`, from compile() itself)
    expect(errors(`return <svg:rect />`)).toEqual(['QX-TAG-NAMESPACE'])
    expect(errors(`return <foo:bar>x</foo:bar>`)).toEqual(['QX-TAG-NAMESPACE'])
    expect(errors(`return <p>&#x110000; &#xD800; &#0; &#65;</p>`)).toEqual([])
    expect(qx(C(`return <p>&#x110000; &#65;</p>`)).code).toContain('&amp;#x110000; A')
  })
  it('an element that has no content, given some: it was dropped without a word', () => {
    for (const body of [`return <div><br>text</br></div>`, `return <div><input aria-label="i">x</input></div>`, `let w = state(1); return <div><hr>{w}</hr></div>`, `return <div><img alt="a"><i>in</i></img></div>`]) expect(errors(body), body).toEqual(['QX-HTML-NESTING'])
    expect(errors(`return <div><br /><input aria-label="i" /><hr></hr><img alt="a">\n</img></div>`)).toEqual([])
  })
  it('<html>, <head> and <body> in a component: the parser drops them, and the component threw as it was made', () => {
    expect(errors(`let w = state(1); return <div><body><b>{w}</b></body></div>`)).toEqual(['QX-HTML-NESTING'])
    expect(errors(`return <html><head><title>t</title></head></html>`)).toEqual(['QX-HTML-NESTING'])
  })
  it('innerHTML or textContent and children too: one writes over the other (the component threw, or the children were gone)', () => {
    expect(errors(`let w = state('<i>h</i>'); return <p innerHTML={w}>child {w}</p>`)).toEqual(['QX-CONTENT-TWICE'])
    expect(errors(`let w = state('t'); return <p textContent={w}><b>child</b></p>`)).toEqual(['QX-CONTENT-TWICE'])
    expect(errors(`let w = state('t'); return <p textContent={w}></p>`)).toEqual([])
    expect(errors(`let w = state('t'); return <p textContent={w}>\n</p>`)).toEqual([])
  })
  it('{for} over what is written there and is no list — a number, a record — is said (D358: the page said "(each || []) is not iterable", or drew nothing)', () => {
    expect(errors(`return <ul>{for (const i of 3)}<li>{i}</li>{/for}</ul>`)).toEqual(['QX-FOR-NOT-LIST'])
    expect(errors(`return <ul>{for (const [k, v] of { a: 1 })}<li>{k}</li>{/for}</ul>`)).toEqual(['QX-FOR-NOT-LIST'])
    expect(errors(`return <ul>{for (const [i, x] of entries(5))}<li>{x}</li>{/for}</ul>`)).toEqual(['QX-FOR-NOT-LIST'])
    expect(errors(`return <ul>{for (const c of 'abc')}<li>{c}</li>{/for}{for (const x of props.rows)}<li>{x}</li>{/for}{for (const x of [1, 2])}<li>{x}</li>{/for}</ul>`)).toEqual([])
  })
  it('style:--x={…}: a custom property has its way of being written, and the error says it (D356: it was "Unexpected token")', () => {
    expect(errors(`return <p style:--gap={props.gap}>x</p>`)).toEqual(['QX-STYLE-CUSTOM'])
    expect(errors(`return <p style:--gap-size="4px" style:color="red">x</p>`)).toEqual(['QX-STYLE-CUSTOM'])
    expect(errors(`return <p style={{ '--gap': props.gap }} style:color="red">x</p>`)).toEqual([])
  })
  it('a state written where it is shown: it ran a million times, then said so', () => {
    expect(errors(`let w = state(1); return <p>{w++}</p>`)).toEqual(['QX-MARKUP-WRITE'])
    expect(errors(`let w = state(1); return <p title={(w += 1)}>x</p>`)).toEqual(['QX-MARKUP-WRITE'])
    expect(errors(`let w = state(1); return <p>{if (w-- > 0)}x{/if}</p>`)).toEqual(['QX-MARKUP-WRITE'])
    // (in a handler, and a plain assignment of another state, it is what everyone writes)
    expect(errors(`let w = state(1); let v = state(0); return <button on:click={() => w++} title={String(w)}>{(v = 2)}{[1].map(() => w)}</button>`)).toEqual([])
  })
})
