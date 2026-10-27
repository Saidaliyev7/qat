// QX-UI-FOCUS-REMOVED (9b B2): no qat/ui sheet takes the focus outline away without a ring in its
// place; and what the rule flags and what it lets through.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { focusRingRemoved } from '../../compiler/src/index'

const ui = join(process.cwd(), 'packages/ui')
const sheets = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? sheets(join(dir, d.name)) : d.name.endsWith('.css') ? [join(dir, d.name)] : []))
const codes = (css: string) => focusRingRemoved(css, 'a.css').map((d) => `${d.code} ${d.line}:${d.col}`)

describe('QX-UI-FOCUS-REMOVED', () => {
  it('no qat/ui sheet violates it', () => {
    const found = [...sheets(join(ui, 'components')), ...sheets(join(ui, 'theme'))].flatMap((f) => focusRingRemoved(readFileSync(f, 'utf8'), f).map((d) => `${d.file}:${d.line} ${d.message}`))
    expect(found).toEqual([])
  })
  it('flags outline: none, 0 or transparent, outline-style: none and outline-width: 0 with no ring', () => {
    for (const decl of ['outline: none', 'outline:0', 'outline: transparent', 'outline-style: none', 'outline-width: 0'])
      expect(codes(`.a { color: red; ${decl}; }`), decl).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
    expect(codes(`.a { color: red }\n.b:focus { outline: none }`)).toEqual(['QX-UI-FOCUS-REMOVED 2:1'])
  })
  it('passes a ring in the same rule, or in the selector’s :focus-visible / :focus-within rule', () => {
    expect(codes(`.a:focus-visible { outline: none; box-shadow: var(--ring); }`)).toEqual([])
    expect(codes(`.a { outline: none; }\n.a:focus-visible { box-shadow: inset 0 0 0 2px var(--accent); }`)).toEqual([])
    expect(codes(`.a { outline: none; }\n.a:focus-within { outline: 2px solid var(--accent); }`)).toEqual([])
    expect(codes(`.a:focus { outline: none; outline: 2px solid; }`)).toEqual([])
  })
  it('an ancestor in the selector ringing on :focus-within passes; a sibling or a lookalike class does not', () => {
    expect(codes(`.editor textarea:focus { outline: none }\n.editor:focus-within { box-shadow: var(--ring) }`)).toEqual([])
    expect(codes(`.editor > textarea { outline: none }\n.editor:focus-within { box-shadow: var(--ring) }`)).toEqual([])
    expect(codes(`.editor-x textarea { outline: none }\n.editor:focus-within { box-shadow: var(--ring) }`)).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
    expect(codes(`.editor textarea { outline: none }\n.editor:focus-visible { box-shadow: var(--ring) }`)).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
  })
  it('a :hover or :active selector removes nothing; its :focus partner still needs a ring', () => {
    expect(codes(`.a:hover { outline: none }`)).toEqual([])
    expect(codes(`.a:hover,\n.a:focus { outline: none }\n.a:focus-visible { box-shadow: var(--ring) }`)).toEqual([])
    expect(codes(`.a:hover, .a:focus { outline: none }`)).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
  })
  it('a ring on the element\u2019s ::after (a link stretched over a card) passes', () => {
    expect(codes(`.card a:focus-visible { outline: none }\n.card a:focus-visible::after { box-shadow: var(--ring) }`)).toEqual([])
  })
  it('a ring for one selector of a list does not pass the others; box-shadow: none is no ring', () => {
    expect(codes(`.a, .b { outline: none }\n.a:focus-visible { box-shadow: var(--ring) }`)).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
    expect(codes(`.a { outline: none; box-shadow: none }`)).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
  })
  it('the suppression comment, in the rule, passes; a plain comment does not', () => {
    expect(codes(`.a { outline: none; /* qat-ignore QX-UI-FOCUS-REMOVED — the parent rings */ }`)).toEqual([])
    expect(codes(`.a { outline: none; /* the parent rings */ }`)).toEqual(['QX-UI-FOCUS-REMOVED 1:1'])
  })
  it('reads rules inside @media; ignores a commented-out outline', () => {
    expect(codes(`@media (hover: hover) {\n  .a { outline: none }\n}`)).toEqual(['QX-UI-FOCUS-REMOVED 2:3'])
    expect(codes(`.a { /* outline: none; */ color: red }`)).toEqual([])
  })
})
