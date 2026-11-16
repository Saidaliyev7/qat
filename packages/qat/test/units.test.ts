// @vitest-environment happy-dom
// Core trimming (additions §6.2): each removable unit on its own. A trimmed core is the full
// core's modules with some unit flags off (what `qatjs compress` builds from dist/units/): each test
// builds one from the sources with esbuild, imports it, and checks that the unit works with nothing
// but the core around it, and that a unit left out leaves no code behind.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { lis } from '../src/lis'
const STARTED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

const pkg = join(import.meta.dirname, '..')
const catalogue = JSON.parse(readFileSync(join(pkg, 'units.json'), 'utf8'))
const out = join(import.meta.dirname, '.out')
mkdirSync(out, { recursive: true })
let n = 0

/** every boolean flag off but `on`; `events`: the delegation table ('' = the full one) */
const flags = (on: string[], events = '') =>
  Object.fromEntries(Object.entries(catalogue.flags).map(([k, v]) => [k, typeof v === 'boolean' ? String(on.includes(k)) : JSON.stringify(events)]))

/** a trimmed core: `names` exported from the qat entry, built with `define` (minified, as shipped) */
async function core(names: string[], define: Record<string, string>): Promise<{ code: string; q: any }> {
  const r = await build({
    stdin: { contents: `export { ${names.join(', ')} } from './index'`, resolveDir: join(pkg, 'src'), loader: 'ts' },
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
    mangleProps: /^_[a-z]/,
    define: { ...define, 'import.meta.env.DEV': 'false' },
    logLevel: 'silent',
  })
  const code = r.outputFiles[0].text
  const file = join(out, `core-${process.pid}-${STARTED}-${n++}.mjs`)
  writeFileSync(file, code)
  return { code, q: await import(/* @vite-ignore */ file) }
}

afterEach(() => {
  document.body.innerHTML = ''
})
const BASE = ['render', 'component', 'template', 'insert', 'signal']

describe('the catalogue and the builds', () => {
  it('every flag in the sources is in units.json, and every unit flag is one of them', () => {
    const src = readdirSync(join(pkg, 'src'))
      .filter((f) => f.endsWith('.ts') && f !== 'flags.ts')
      .map((f) => readFileSync(join(pkg, 'src', f), 'utf8'))
      .join('\n')
    const used = new Set(src.match(/__QAT_[A-Z_]+__/g))
    expect([...used].sort()).toEqual(Object.keys(catalogue.flags).sort())
    for (const u of Object.values<any>(catalogue.units)) for (const f of u.flags ?? []) expect(used).toContain(f)
  })
  it('`renderer`: each method of the DOM renderer that a flag can remove, with the unit of that flag', () => {
    // (what `qatjs compress` keeps when an app uses `dom` directly: the method's unit, not the whole core)
    const src = readFileSync(join(pkg, 'src/renderer.ts'), 'utf8')
    const flagged = [...src.matchAll(/^ {2}(\w+): (__QAT_[A-Z_]+__)/gm)].map((m) => [m[1], m[2]])
    expect(flagged.map(([name]) => name).sort()).toEqual(Object.keys(catalogue.renderer).filter((k) => k !== 'template').sort())
    for (const [name, flag] of flagged) expect(catalogue.units[catalogue.renderer[name]].flags, name).toContain(flag)
    // (and `template`, whose second argument is the SVG flag's)
    expect(catalogue.renderer.template).toBe('svg')
  })
  it('dist/ and dist/min/ are the full core (no flag left); dist/units/ keeps every flag free', () => {
    const read = (d: string) => readdirSync(join(pkg, d)).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(pkg, d, f), 'utf8')).join('\n')
    // (a unit flag left; `__QAT_DEVTOOLS__`, @qatjs/store's devtools global that @qatjs/core/cold writes too, is not one)
    const flags = (text: string) => [...new Set(text.match(/__QAT_[A-Z_]+__/g))].filter((f) => f in catalogue.flags)
    expect(flags(read('dist/min'))).toEqual([])
    expect(flags(read('dist'))).toEqual([])
    const units = new Set(flags(read('dist/units')))
    expect([...units].sort()).toEqual(Object.keys(catalogue.flags).sort())
  })
  it('the delegation table of units.json is the runtime’s', () => {
    expect(readFileSync(join(pkg, 'src/events.ts'), 'utf8')).toContain(`/^(${catalogue.delegated})$/`)
  })
})

describe('core (every app): a static page', () => {
  it('renders with no unit, and none of their algorithms is in the build', async () => {
    const { code, q } = await core(BASE, flags([]))
    const Page = () => q.template('<main><h1>Hello</h1><p>static</p></main>')()
    q.render(() => q.component(Page, {}), document.body)
    expect(document.body.innerHTML).toContain('<h1>Hello</h1>')
    for (const s of ['composedPath', 'addEventListener', 'Int32Array', 'removeProperty', 'removeAttribute', 'classList', '<svg>', '$$leave']) expect(code).not.toContain(s)
  })
})

describe('svg', () => {
  it('an <svg> root template is SVG-namespaced; without the unit, HTML templates only', async () => {
    const { q } = await core(BASE, flags(['__QAT_SVG__']))
    const c = q.template('<circle r="1"></circle>', true)() as Element
    expect(c.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect((await core(BASE, flags([]))).code).not.toContain('<svg>')
  })
})

describe('binders: attr, prop, class, style', () => {
  it('each binder works with only its own renderer method', async () => {
    const cases: [string, string, (el: HTMLElement) => unknown, string][] = [
      ['attr', '__QAT_ATTR__', (el) => el.getAttribute('title'), 'removeAttribute'],
      ['prop', '__QAT_PROP__', (el) => (el as any).title, ''],
      ['toggleClass', '__QAT_CLASS__', (el) => el.className, 'classList'],
      ['style', '__QAT_STYLE__', (el) => el.style.getPropertyValue('color'), 'removeProperty'],
    ]
    for (const [fn, flag, read, method] of cases) {
      const { code, q } = await core([...BASE, fn], flags([flag]))
      const el = q.template('<p></p>')() as HTMLElement
      const v = q.signal(fn === 'toggleClass' ? true : 'red')
      q[fn](el, fn === 'toggleClass' ? 'on' : fn === 'style' ? 'color' : 'title', v)
      expect(read(el)).toBe(fn === 'toggleClass' ? 'on' : 'red')
      v.set(fn === 'toggleClass' ? false : 'blue')
      expect(read(el)).toBe(fn === 'toggleClass' ? '' : 'blue')
      for (const [, , , other] of cases) if (other && other !== method) expect(code).not.toContain(other)
    }
  })
})

describe('events.delegated and events.direct', () => {
  it('a two-entry delegation table: listed types delegate, others attach directly', async () => {
    const add = vi.spyOn(document, 'addEventListener')
    const { code, q } = await core([...BASE, 'on'], flags(['__QAT_DELEGATE__', '__QAT_LISTEN__'], 'click|input'))
    expect(code).not.toContain('pointer') // (the full table is not in the build)
    const b = q.template('<button></button>')() as HTMLElement
    document.body.append(b)
    const click = vi.fn()
    const key = vi.fn()
    const listen = vi.spyOn(b, 'addEventListener')
    q.on(b, 'click', click)
    q.on(b, 'keydown', key)
    expect((b as any).$$click).toBe(click)
    expect(add.mock.calls.map((c) => c[0])).toContain('click')
    expect(listen.mock.calls.map((c) => c[0])).toEqual(['keydown'])
    b.click()
    b.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }))
    expect(click).toHaveBeenCalledTimes(1)
    expect(key).toHaveBeenCalledTimes(1)
  })
  it('delegated only: no direct listener path; direct only: no document dispatcher', async () => {
    const d = await core([...BASE, 'on'], flags(['__QAT_DELEGATE__'], 'input'))
    expect(d.code).toContain('composedPath')
    const i = d.q.template('<input>')() as HTMLInputElement
    document.body.append(i)
    const f = vi.fn()
    d.q.on(i, 'input', f)
    i.dispatchEvent(new Event('input', { bubbles: true }))
    expect(f).toHaveBeenCalledTimes(1)
    const l = await core([...BASE, 'on'], flags(['__QAT_LISTEN__']))
    expect(l.code).not.toContain('composedPath')
    const form = l.q.template('<form></form>')() as HTMLFormElement
    const s = vi.fn()
    l.q.on(form, 'submit', s)
    form.dispatchEvent(new Event('submit'))
    expect(s).toHaveBeenCalledTimes(1)
  })
})

describe('branch', () => {
  it('{if}: switches branches with nothing else of the core’s blocks', async () => {
    const { code, q } = await core([...BASE, 'branch'], flags([]))
    const on = q.signal(true)
    const p = q.template('<p>yes</p>')
    const s = q.template('<span>no</span>')
    q.render(() => q.branch(() => (on() ? 0 : 1), [() => p(), () => s()]), document.body)
    expect(document.body.textContent).toBe('yes')
    on.set(false)
    expect(document.body.textContent).toBe('no')
    expect(code).not.toContain('Int32Array')
  })
})

describe('list (with list.key and list.index)', () => {
  const rows = (ul: Element) => [...ul.children].map((c) => c.textContent).join(',')
  it('{for} without key or index: identity rows, reordered with minimal moves', async () => {
    const { q } = await core([...BASE, 'list'], flags(['__QAT_LIST__']))
    const a = { t: 'a' }
    const b = { t: 'b' }
    const c = { t: 'c' }
    const items = q.signal([a, b, c])
    const ul = q.template('<ul></ul>')() as Element
    document.body.append(ul)
    let made = 0
    ul.append(q.list(items, (x: any) => (made++, Object.assign(q.template('<li></li>')(), { textContent: x.t }))))
    const first = ul.firstElementChild
    items.set([c, a, b])
    expect(rows(ul)).toBe('c,a,b')
    expect(made).toBe(3)
    expect(ul.children[1]).toBe(first) // (a kept its node)
    items.set([])
    expect(rows(ul)).toBe('')
  })
  it('list.key: a new item with the same key updates its row; list.index: a reactive index', async () => {
    const { q } = await core([...BASE, 'list'], flags(['__QAT_LIST__', '__QAT_LIST_KEY__', '__QAT_LIST_INDEX__']))
    const items = q.signal([{ id: 1, t: 'a' }, { id: 2, t: 'b' }])
    const ul = q.template('<ul></ul>')() as Element
    document.body.append(ul)
    let made = 0
    ul.append(
      q.list(
        items,
        (x: any, i: any) => {
          made++
          const li = q.template('<li></li>')()
          q.insert(li, () => `${i()}:${x().t}`)
          return li
        },
        (x: any) => x.id,
      ),
    )
    expect(rows(ul)).toBe('0:a,1:b')
    items.set([{ id: 2, t: 'B' }, { id: 1, t: 'a' }])
    expect(rows(ul)).toBe('0:B,1:a')
    expect(made).toBe(2)
  })
  it('lis: the longest increasing subsequence (positions), ignoring -1', () => {
    expect(lis(Int32Array.from([0, 1, 2]))).toEqual([0, 1, 2])
    expect(lis(Int32Array.from([2, 0, 1]))).toEqual([1, 2])
    expect(lis(Int32Array.from([3, -1, 1, 2, 0]))).toEqual([2, 3])
    expect(lis(Int32Array.from([-1, -1]))).toEqual([])
  })
})

describe('transition', () => {
  it('without the unit, removal never waits for a leave animation (no $$leave in the build)', async () => {
    const { code, q } = await core([...BASE, 'branch'], flags([]))
    expect(code).not.toContain('$$leave')
    const on = q.signal(true)
    const p = q.template('<p>x</p>')
    q.render(() => q.branch(() => (on() ? 0 : -1), [() => Object.assign(p(), { $$leave: () => {} })]), document.body)
    on.set(false)
    expect(document.body.textContent).toBe('')
  })
  it('with it, a leave hook delays the removal', async () => {
    const { q } = await core([...BASE, 'branch'], flags(['__QAT_TRANSITION__']))
    const on = q.signal(true)
    let done: () => void = () => {}
    const p = q.template('<p>x</p>')
    q.render(() => q.branch(() => (on() ? 0 : -1), [() => Object.assign(p(), { $$leave: (d: () => void) => (done = d) })]), document.body)
    on.set(false)
    expect(document.body.textContent).toBe('x')
    done()
    expect(document.body.textContent).toBe('')
  })
})

describe('boundary', () => {
  it('render(…, { onError }) routes errors to its handler; without the unit no handler lookup is built', async () => {
    const { q } = await core([...BASE, 'onError'], flags(['__QAT_BOUNDARY__']))
    const caught = vi.fn()
    q.render(() => q.component(() => { throw new Error('boom') }, {}), document.body, { onError: caught })
    expect(caught).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }))
    const without = await core([...BASE, 'onError'], flags([]))
    const root = vi.fn()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    without.q.onError(root)
    without.q.render(() => without.q.component(() => { throw new Error('bang') }, {}), document.body)
    expect(root).toHaveBeenCalledWith(expect.objectContaining({ message: 'bang' }))
    log.mockRestore()
    expect((await core(['provide', 'inject', 'report'], flags([]))).code.length).toBeLessThan((await core(['provide', 'inject', 'report'], flags(['__QAT_BOUNDARY__']))).code.length)
  })
})

describe('selector', () => {
  it('is its own module: O(1) selection with only the reactive core', async () => {
    const { q } = await core(['selector', 'signal', 'effect'], flags([]))
    const sel = q.signal(1)
    const is = q.selector(sel)
    const runs = [0, 0, 0]
    for (const k of [0, 1, 2]) q.effect(() => (is(k), runs[k]++))
    sel.set(2)
    expect(runs).toEqual([1, 2, 2])
  })
})
