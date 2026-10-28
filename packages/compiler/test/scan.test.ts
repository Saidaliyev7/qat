import { describe, expect, it } from 'vitest'
import { scan } from '../src/scan'
import { render } from '../src/diagnostics'
import { parseSync } from 'oxc-parser'

const kinds = (src: string) => [...scan(src).blocks.values()].map((b) => b.kind)
const codes = (src: string) => scan(src).diagnostics.map((d) => d.code)
const parses = (code: string) => parseSync('x.tsx', code, { lang: 'tsx' }).errors.length === 0

describe('scan: block tags', () => {
  it('finds every block kind and keeps offsets (same length, newlines kept)', () => {
    const src = `const a = <ul>
  {if (x > 1)}<li/>{else if (y)}<b/>{else}<i/>{/if}
  {for (const item of list)}<li/>{/for}
  {switch (k)}{case 'a'}<p/>{default}<q/>{/switch}
  {try}<s/>{catch (err, retry)}<u/>{/try}
</ul>`
    const r = scan(src)
    expect(r.code.length).toBe(src.length)
    expect(r.code.split('\n').length).toBe(src.split('\n').length)
    expect([...r.blocks.values()].map((b) => b.kind)).toEqual([
      'if', 'elseif', 'else', '/if', 'for', '/for', 'switch', 'case', 'default', '/switch', 'try', 'catch', '/try',
    ])
    expect(r.diagnostics).toEqual([])
    expect(parses(r.code)).toBe(true)
  })
  it('records head ranges', () => {
    const src = `<p>{if (a && b)}x{/if}{for (const [i, it] of entries(xs))}y{/for}{case 'k' }{catch (e)}</p>`
    const heads = [...scan(src).blocks.values()].map((b) => src.slice(b.headStart, b.headEnd))
    expect(heads).toEqual(['a && b', '', 'const [i, it] of entries(xs)', '', "'k'", 'e'])
  })
  it('handles multi-line heads', () => {
    const src = `<p>{if (
      a &&
      b
    )}x{/if}</p>`
    const r = scan(src)
    expect(kinds(src)).toEqual(['if', '/if'])
    expect(r.code.split('\n').length).toBe(4)
    expect(parses(r.code)).toBe(true)
  })
  it('allows whitespace inside tags', () => {
    expect(kinds(`<p>{ if (a) }x{ else  if (b) }y{ else }z{ /if }</p>`)).toEqual(['if', 'elseif', 'else', '/if'])
  })
  it('ignores look-alikes in strings, comments, templates and regexes', () => {
    const src = `
      const s = "{if (x)}"; const t = '{/if}'
      // {for (a of b)}
      /* {try} */
      const u = \`{switch (k)} \${'{else}'}\`
      const r = /{if (x)}/g
      const v = <p>{"{if (a)}"}</p>`
    expect(kinds(src)).toEqual([])
    expect(codes(src)).toEqual([])
  })
  it("is not confused by apostrophes and quotes in JSX text", () => {
    expect(kinds(`<p>don't "quote" {if (a)}it's{/if}</p>`)).toEqual(['if', '/if'])
  })
  it('finds blocks in JSX nested inside expressions and template literals', () => {
    const src = 'const a = <div>{items.length ? <p>{if (x)}a{/if}</p> : null}{`${<b>{for (const y of z)}c{/for}</b>}`}</div>'
    expect(kinds(src)).toEqual(['if', '/if', 'for', '/for'])
  })
  it('does not treat a regex /for/ as a block close', () => {
    expect(kinds(`<p>{/for/.test(s) ? 1 : 2}</p>`)).toEqual([])
  })
  it('treats TSX generics <T,> as code, not JSX', () => {
    const src = 'const id = <T,>(x: T) => x; const e = <T extends object>(x: T) => x; const j = <p>{if (a)}x{/if}</p>'
    expect(kinds(src)).toEqual(['if', '/if'])
  })
  it('handles comparison operators near JSX', () => {
    expect(kinds('const a = b < c ? <p>{if (d)}x{/if}</p> : null; if (x<y) {}')).toEqual(['if', '/if'])
  })
})

describe('scan: block errors', () => {
  it('reports an unclosed block at its opening tag', () => {
    const src = `<ul>\n  {for (const x of xs)}\n  <li/>\n</ul>`
    const d = scan(src).diagnostics
    expect(d.map((x) => [x.code, x.line, x.col])).toEqual([['QX-BLOCK-UNCLOSED', 2, 3]])
    // (the close it needs is the fix line, B6)
    expect(render(d[0])).toMatch(/\n→ Add \{\/for\}$/)
  })
  it('reports a mismatched close with the opening location', () => {
    const src = `<ul>\n{if (a)}\n<li/>\n{/for}\n</ul>`
    const d = scan(src).diagnostics
    expect(d[0].code).toBe('QX-BLOCK-MISMATCH')
    expect(d[0].line).toBe(4)
    expect(d[0].message).toBe('{/for} closes {if}, where {/if} was expected')
    // (where it was opened: a related location, B6)
    expect(d[0].related).toEqual([{ file: d[0].file, line: 2, col: 1, message: '{if} opened here' }])
  })
  it('reports stray tags', () => {
    expect(codes(`<p>{else}</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`<p>{/if}</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`<p>{case 1}</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`<p>{catch (e)}</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`<p>{if (a)}{else}{else}{/if}</p>`)).toEqual(['QX-BLOCK-STRAY'])
    expect(codes(`<p>{if (a)}{else}{else if (b)}{/if}</p>`)).toEqual(['QX-BLOCK-STRAY'])
  })
  it('a block cannot span an element boundary', () => {
    const d = scan(`<div>{if (a)}<p>{/if}</p></div>`).diagnostics.map((x) => x.code)
    expect(d).toContain('QX-BLOCK-STRAY')
    expect(d).toContain('QX-BLOCK-UNCLOSED')
  })
  it('reports malformed heads', () => {
    expect(codes(`<p>{if a}x{/if}</p>`)).toContain('QX-BLOCK-SYNTAX')
    expect(codes(`<p>{for (x of y) z}{/for}</p>`)).toContain('QX-BLOCK-SYNTAX')
    expect(codes(`<p>{case }</p>`)).toContain('QX-BLOCK-SYNTAX')
  })
  it('rejects blocks in attribute position', () => {
    expect(codes(`<p a={if (x)}/>`)).toContain('QX-BLOCK-ATTR')
  })
})

describe('scan: modifiers', () => {
  it('records and blanks |modifiers', () => {
    const src = `<form on:submit|prevent|once={go} on:click={x}/>`
    const r = scan(src)
    const m = [...r.modifiers.values()]
    expect(m.map((x) => [x.name, x.mods])).toEqual([['on:submit', ['prevent', 'once']]])
    expect(r.code).toBe(`<form on:submit             ={go} on:click={x}/>`)
    expect(parses(r.code)).toBe(true)
  })
})

describe('scan: <style>', () => {
  it('extracts a top-level style with attributes and blanks it', () => {
    const src = `export default function A() { return <p/> }\n<style scope="native">\n.a { color: red }\n</style>\n`
    const r = scan(src)
    expect(r.styles).toHaveLength(1)
    expect(src.slice(r.styles[0].contentStart, r.styles[0].contentEnd)).toBe('\n.a { color: red }\n')
    expect(r.styles[0].attrs).toEqual({ scope: 'native' })
    expect(r.code.length).toBe(src.length)
    expect(parses(r.code)).toBe(true)
  })
  it('style inside a component is an element, not the file style', () => {
    expect(scan(`const a = <div><style>{'.x{}'}</style></div>`).styles).toHaveLength(0)
  })
  it('only one style per file', () => {
    expect(codes(`<style>a{}</style>\n<style>b{}</style>`)).toEqual(['QX-STYLE-DUPLICATE'])
  })
  it('unclosed style', () => {
    expect(codes(`<style>a{}`)).toEqual(['QX-STYLE-UNCLOSED'])
  })
})

describe('scan: multiple roots', () => {
  it('joins adjacent roots with a comma in the whitespace', () => {
    const src = `function A() {\n  return (\n    <h1/>\n    <p>{if (a)}x{/if}</p>\n  )\n}`
    const r = scan(src)
    expect(r.code.length).toBe(src.length)
    expect(parses(r.code)).toBe(true)
    const prog = parseSync('x.tsx', r.code, { lang: 'tsx' }).program as any
    expect(prog.body[0].body.body[0].argument.expression.type).toBe('SequenceExpression')
  })
  it('three roots on one line', () => {
    const r = scan('const x = <a/> <b/> <c/>')
    expect(r.code).toBe('const x = <a/>,<b/>,<c/>')
  })
  it('roots with no whitespace between them are an error', () => {
    expect(codes('const x = <a/><b/>')).toEqual(['QX-ADJACENT-ROOTS'])
  })
})

