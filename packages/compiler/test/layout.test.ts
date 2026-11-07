// layout(): the .qx structure tools that rewrite text need (@qatjs/prettier-plugin).
import { describe, expect, it } from 'vitest'
import { layout } from '../src'

describe('layout', () => {
  it('lists block tags in source order; a result block starts at its own `{`', () => {
    const src = 'function A() { return ({if (a)}<b/>{else}<i/>{/if}) }'
    const l = layout(src)
    expect(l.blocks.map((b) => [b.kind, src.slice(b.start, b.end)])).toEqual([['if', '{if (a)}'], ['else', '{else}'], ['/if', '{/if}']])
    expect(l.roots.map((r) => src.slice(r.start, r.end))).toEqual(['{if (a)}<b/>{else}<i/>{/if}'])
  })
  it('adjacent roots: the range and the whitespace between them', () => {
    const src = 'function A() { return <h1/>\n  <p/> {for (const x of xs)}<i/>{/for} }'
    const [r] = layout(src).roots
    expect(src.slice(r.start, r.end)).toBe('<h1/>\n  <p/> {for (const x of xs)}<i/>{/for}')
    expect(r.gaps.map((g) => src.slice(g.start, g.end))).toEqual(['\n  ', ' '])
  })
  it('modifiers, styles and multi-line literals', () => {
    const src = 'const s = `a\nb`\nconst e = <p on:click|prevent|stop={f} title="x\ny" />;\n<style lang="scss">.a{}</style>\n'
    const l = layout(src)
    expect(l.modifiers.map((m) => [m.name, m.mods])).toEqual([['on:click', ['prevent', 'stop']]])
    expect(l.styles.map((s) => [s.attrs.lang, src.slice(s.contentStart, s.contentEnd)])).toEqual([['scss', '.a{}']])
    expect(l.literals.map((r) => src.slice(r.start, r.end))).toEqual(['`a\nb`', '"x\ny"'])
  })
  it('syntax errors only (compile-time lints are not its business)', () => {
    expect(layout('const a = <p>{if (x)}a</p>').diagnostics.map((d) => d.code)).toEqual(['QX-BLOCK-UNCLOSED'])
    expect(layout('const a = <p className="x" />').diagnostics).toEqual([])
  })
  it('plain TSX by file name: no scanning', () => {
    expect(layout('const a = <$q0 a="__">x</$q0>', 'x.tsx').diagnostics).toEqual([])
  })
})
