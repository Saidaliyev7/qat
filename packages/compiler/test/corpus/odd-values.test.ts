// @vitest-environment happy-dom
// Values nobody writes on purpose and everybody writes by accident (D355): a prop that was not
// given, a count where a yes or no is meant, a date where text is meant. Each of these compiled
// with no word and did the wrong thing on the page.
import { describe, expect, it } from 'vitest'
import { app } from '../harness'

const C = (body: string) => `export default function A(props) { ${body} }`
const html = () => document.body.innerHTML.replace(/<!--.*?-->/g, '')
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
