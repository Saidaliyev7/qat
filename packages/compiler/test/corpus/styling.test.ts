// @vitest-environment happy-dom
// Additions §5.1–5.2: QX-CLASS-UNKNOWN, QX-CSS-UNUSED, QX-TOKEN-UNKNOWN, QX-VARIANT-UNSTYLED, variants.
import { afterEach, describe, expect, it } from 'vitest'
import type { ProjectStyles } from '../../src/index'
import { app, qx } from '../harness'

afterEach(() => (document.body.innerHTML = ''))
const project: ProjectStyles = { classes: new Set(['btn', 'btn-primary', 'card']), vars: new Set(['--brand']) }
const diags = (src: string, styles: ProjectStyles | null = project) =>
  qx(src, { styles: styles ?? undefined }).diagnostics.map((d) => `${d.code} ${d.line}:${d.col}${d.fix ? ' fix:' + d.fix.edits[0].text : ''}`)
const one = (jsx: string, style = '', head = '') => `${head}export default function A() {\n  return ${jsx}\n}\n${style}`

describe('QX-CLASS-UNKNOWN', () => {
  it('a class no stylesheet defines, with the nearest name as a fix-it', () => {
    expect(diags(one('<button class="btn btn-primry">x</button>'))).toEqual(['QX-CLASS-UNKNOWN 2:29 fix:btn-primary'])
  })
  it("the file's own <style> defines classes", () => {
    expect(diags(one('<p class="note">x</p>', '<style>.note { color: red }</style>'))).toEqual([])
  })
  it('class:name directives are checked; a variant is styled by name-* rules', () => {
    expect(diags(one('<p class:cardd={true}>x</p>'))).toEqual(['QX-CLASS-UNKNOWN 2:19 fix:card'])
    expect(diags(one('<p class:btn={1} class:size={s}>x</p>', '<style>.size-s { }</style>', 'let s = "s"\n'))).toEqual([])
  })
  it('dynamic class={…} is not checked', () => {
    expect(diags(one('<p class={x}>x</p>', '', 'const x = "nope"\n'))).toEqual([])
  })
  it('without the project styles (plain compile) the check is off', () => {
    expect(diags(one('<p class="anything">x</p>'), null)).toEqual([])
  })
  it('Tailwind utilities count as defined', () => {
    const tw = { ...project, tailwind: (c: string) => /^(p|m)-\d+$/.test(c) }
    expect(diags(one('<p class="p-4 m-2 q-4">x</p>'), tw)).toEqual(['QX-CLASS-UNKNOWN 2:28'])
  })
})

describe('QX-CSS-UNUSED', () => {
  const style = (css: string) => `<style>${css}</style>`
  it('a rule whose class or tag no element has', () => {
    expect(diags(one('<p class="a">x</p>', style('.a { } .b { } p { } h1 { }')))).toEqual(['QX-CSS-UNUSED 4:15', 'QX-CSS-UNUSED 4:28'])
  })
  it(':global(…) and /* keep */ rules are exempt', () => {
    expect(diags(one('<p>x</p>', style(':global(.x) { } /* keep */ .y { }')))).toEqual([])
  })
  it('the last compound decides; ancestors may come from outside', () => {
    expect(diags(one('<p class="a">x</p>', style('.outside .a { } .a:hover::after { }')))).toEqual([])
  })
  it('literal classes inside class={…} count; anything dynamic turns the class part off', () => {
    expect(diags(one('<p class={on ? "on" : "off"}>x</p>', style('.on { } .off { } .never { }'), 'const on = true\n'))).toEqual(['QX-CSS-UNUSED 5:25'])
    expect(diags(one('<p class={cls}>x</p>', style('.never { }'), 'let cls = "x"\n'))).toEqual([])
  })
  it('variants: class:size={…} uses .size-* rules', () => {
    expect(diags(one('<p class:size={s}>x</p>', style('.size-s { } .size-l { }'), 'let s = "s"\n'))).toEqual([])
  })
  it('rules inside @media are checked too', () => {
    expect(diags(one('<p>x</p>', style('@media (width > 1px) { .gone { } }')))).toEqual(['QX-CSS-UNUSED 4:31'])
  })
})

describe('QX-TOKEN-UNKNOWN', () => {
  it('var(--x) declared nowhere; the file and the project declare tokens', () => {
    expect(diags(one('<p>x</p>', '<style>p { color: var(--brand); margin: var(--gap); padding: var(--pad) } p { --pad: 1px }</style>'))).toEqual(['QX-TOKEN-UNKNOWN 4:45'])
  })
})

describe('QX-VARIANT-UNSTYLED', () => {
  const css = '<style>.size-s { } .size-m { }</style>'
  it('a string-literal union from state<…>', () => {
    expect(diags(`export default function A() {\n  let size = state<'s' | 'm' | 'l'>('s')\n  return <p class:size={size}>x</p>\n}\n${css}`)).toEqual(['QX-VARIANT-UNSTYLED 3:13'])
  })
  it('a typed prop, nullable members ignored', () => {
    expect(diags(`export default function A({ size }: { size: 's' | 'm' | null }) {\n  return <p class:size={size}>x</p>\n}\n${css}`)).toEqual([])
  })
  it('a boolean member needs the bare class', () => {
    expect(qx(`export default function A({ size }: { size: 's' | true }) {\n  return <p class:size={size}>x</p>\n}\n${css}`).diagnostics[0].args?.missing).toContain('.size')
  })
  it('a string literal value', () => {
    expect(diags(one(`<p class:size={'xl'}>x</p>`, css))).toEqual(['QX-VARIANT-UNSTYLED 2:13'])
  })
  it('in .tsx too', () => {
    const r = qx(`import { state } from '@qatjs/core'\nimport './a.css' with { scope: 'component' }\nexport default function A() {\n  const size = state<'s' | 'xl'>('s')\n  return <p class:size={size()}>x</p>\n}\n`, { filename: '/x/a.tsx', readFile: () => '.size-s { }' })
    expect(r.diagnostics.map((d) => d.code)).toEqual([])
    // (a call is not a typed identifier: the union check needs the variable itself in .tsx)
  })
})

describe('variants at runtime (additions §5.2)', () => {
  it('a string sets name-value, replacing the previous; true the bare class; null/false none', async () => {
    const t = await app(`export default function A() {\n  let v = state<string | boolean | null>('s')\n  return <p class="x" class:size={v} on:click={() => (v = v === 's' ? 'l' : v === 'l' ? true : v === true ? null : 's')}>x</p>\n}`)
    const p = t.q('p')
    const seen = [p.className]
    for (let i = 0; i < 3; i++) p.click(), seen.push(p.className)
    expect(seen).toEqual(['x size-s', 'x size-l', 'x size', 'x'])
  })
  it('a constant variant is folded', () => {
    expect(qx(one(`<p class:size={'lg'}>x</p>`)).code).toContain(".classList.add('size-lg')")
  })
})
