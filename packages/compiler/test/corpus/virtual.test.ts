// Corpus: Phase 11a A1, D293 — `virtual()` (@qatjs/ui/virtual) as the compiler knows it: a `{for}` over
// a virtual is its recycler (`v.list((row, i) => …)`, the row an accessor, 10a's selector applied),
// its items passed as a function in .qx, the virtual never read as a signal nor a snapshot. And the
// literal form of a style directive, `style:position="relative"`, which compiled to nothing before.
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'

const qx = (body: string, imp = "import { virtual } from '@qatjs/ui/virtual'") => compile(`${imp}\nexport default function L({ rows }) {\n  let sel = state(-1)\n${body}\n}`, { filename: 'src/l.qx' })
const LIST = `  const v = virtual(rows, { size: 32 })
  let el
  mount(() => v.attach(el))
  return <div ref={el} aria-rowcount={rows.length}><div style:height={v.total + 'px'}>{for (const [i, row] of entries(v))}<p class:on={sel === row.id} aria-rowindex={i + 1} on:click={() => (sel = row.id)}>{row.name}</p>{/for}</div></div>`

describe('virtual: the recycler', () => {
  it('`{for}` over a virtual is `v.list((row, i) => …)`: the row and the index accessors, the selector made once', () => {
    const r = qx(LIST)
    expect(r.diagnostics.filter((d) => d.severity === 'error' || /QX-(SNAPSHOT|REACTIVE-ARG)/.test(d.code))).toEqual([])
    expect(r.code).toContain('v.list((row, i) => ')
    expect(r.code).toMatch(/const _sel\$\d+ = selector\(\(\) => sel\(\)\)/)
    expect(r.code).toMatch(/_sel\$\d+\(row\(\)\.id\)/)
    expect(r.code).toContain('() => i() + 1')
    expect(r.code).not.toContain('list(() => v')
  })
  it('its items as a function (it follows them); the virtual is no signal (no u()), no snapshot', () => {
    const r = qx(LIST)
    expect(r.code).toContain('const v = virtual(() => (props.rows), { size: 32 })')
    expect(r.code).toContain('v.total')
    expect(r.code).not.toContain('u(v)')
  })
  it('from a copied qat/ui folder too (`../virtual/virtual.ts`); a function written stays as written', () => {
    const r = qx(LIST.replace('virtual(rows,', 'virtual(() => rows,'), "import { virtual } from '../virtual/virtual.ts'")
    expect(r.code).toContain('virtual(() => props.rows, { size: 32 })')
    expect(r.code).toContain('v.list((row, i) => ')
  })
  it('another `virtual` (not qat/ui’s) is an ordinary call and an ordinary {for}', () => {
    const r = qx(LIST, "import { virtual } from './my-lib.js'")
    expect(r.code).not.toContain('v.list(')
    expect(r.code).toContain('u(v)')
  })
})

describe('style directives: the literal form', () => {
  it('`style:position="relative"` is set once, as `style:position={"relative"}` is', () => {
    const a = compile('export default function A({ h }) { return <div style:height={h} style:position="relative">x</div> }', { filename: 'a.qx' })
    expect(a.code).toContain("style.setProperty('position', 'relative')")
    expect(a.code).toContain("style(_div$1, 'height', () => props.h)")
  })
  it('QX-VIRTUAL-ROW: each item is one element — a block, text or two parts as the row is an error (11b, D298)', () => {
    const errors = (row: string) => qx(`  const v = virtual(rows, { size: 32 })\n  return <div>{for (const row of v)}${row}{/for}</div>`).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)
    expect(errors('{if (row.on)}<p>{row.name}</p>{/if}')).toEqual(['QX-VIRTUAL-ROW'])
    expect(errors('<p>a</p><p>b</p>')).toEqual(['QX-VIRTUAL-ROW'])
    expect(errors('{row.name}')).toEqual(['QX-VIRTUAL-ROW'])
    expect(errors('<div class="row">{if (row.on)}<p>{row.name}</p>{/if}</div>')).toEqual([])
    // (a row's own errors are said once: its children were read twice, and each of theirs said twice, D349)
    expect(errors('<p>a</p>{...row.more}')).toEqual(['QX-PARSE'])
    expect(qx(`  const v = virtual(rows, { size: 32 })\n  return <div>{for (const row of v)}{if (row.on)}<p/>{/if}{/for}</div>`).diagnostics.find((d) => d.code === 'QX-VIRTUAL-ROW')?.message).toMatch(/one element.*a block/)
  })
})
