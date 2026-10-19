// @vitest-environment happy-dom
// Corpus: scoped <style> (SPEC §7, fix prompt B6).
import { afterEach, describe, expect, it } from 'vitest'
import { compile, hash } from '../../src/index'
import { scopeCSS } from '../../src/css'
import { app, codes } from '../harness'

const A = 'q-abc123'
const s = (css: string) => scopeCSS(css, A).replace(/\s+/g, ' ').trim()

afterEach(() => {
  document.body.innerHTML = ''
})

describe('selectors', () => {
  it('a class gets the attribute', () => expect(s('.a { x: 1 }')).toBe('.a[q-abc123] { x: 1 }'))
  it('only the last compound is scoped', () => expect(s('.a .b > .c { }')).toBe('.a .b > .c[q-abc123] { }'))
  it('element selectors', () => expect(s('ul li { }')).toBe('ul li[q-abc123] { }'))
  it('pseudo-classes keep the attribute before them', () => expect(s('a:hover { }')).toBe('a[q-abc123]:hover { }'))
  it('pseudo-elements keep the attribute on the originating element', () => expect(s('.a::before { }')).toBe('.a[q-abc123]::before { }'))
  it('functional pseudo-classes', () => expect(s('li:not(.x):nth-child(2n+1) { }')).toBe('li[q-abc123]:not(.x):nth-child(2n+1) { }'))
  it('a compound that is only pseudo-classes', () => expect(s(':hover { }')).toBe('[q-abc123]:hover { }'))
  it('attribute selectors', () => expect(s('input[type="text"] { }')).toBe('input[type="text"][q-abc123] { }'))
  it('universal selector', () => expect(s('* { }')).toBe('*[q-abc123] { }'))
  it('selector lists', () => expect(s('.a, .b:focus, p { }')).toBe('.a[q-abc123], .b[q-abc123]:focus, p[q-abc123] { }'))
  it('combinators without spaces', () => expect(s('.a>.b+.c~.d { }')).toBe('.a>.b+.c~.d[q-abc123] { }'))
  it(':global() escapes scoping for its part only', () => expect(s(':global(body.dark) .a { }')).toBe('body.dark .a[q-abc123] { }'))
  it(':global() as the last compound leaves the selector unscoped', () => expect(s('.a :global(.b) { }')).toBe('.a .b { }'))
  it(':global() alone', () => expect(s(':global(html) { }')).toBe('html { }'))
  it(':deep() reaches into child components', () => expect(s('.a :deep(.b) { }')).toBe('.a[q-abc123] .b { }'))
  it(':deep() at the start', () => expect(s(':deep(.b) { }')).toBe('[q-abc123] .b { }'))
})

describe('at-rules and values', () => {
  it('@media recurses', () => expect(s('@media (min-width: 1px) { .a { } }')).toBe('@media (min-width: 1px) { .a[q-abc123] { } }'))
  it('@supports and @container recurse', () => {
    expect(s('@supports (display: grid) { .g { } }')).toBe('@supports (display: grid) { .g[q-abc123] { } }')
    expect(s('@container (min-width: 1px) { .c { } }')).toBe('@container (min-width: 1px) { .c[q-abc123] { } }')
  })
  it('@keyframes are renamed, and so are animation references', () => {
    expect(s('@keyframes spin { to { rotate: 1turn } } .a { animation: spin 1s linear; animation-name: spin }')).toBe(
      '@keyframes spin-abc123 { to { rotate: 1turn } } .a[q-abc123] { animation: spin-abc123 1s linear; animation-name: spin-abc123 }',
    )
  })
  it('names that are not keyframes are untouched', () => expect(s('.a { animation: fade 1s }')).toBe('.a[q-abc123] { animation: fade 1s }'))
  it('@font-face and @import pass through', () => {
    expect(s("@import url('x.css'); @font-face { font-family: F }")).toBe("@import url('x.css'); @font-face { font-family: F }")
  })
  it('comments and strings with braces', () => expect(s('/* .x { } */ .a::after { content: "{}" }')).toBe('/* .x { } */ .a[q-abc123]::after { content: "{}" }'))
  it('scope="native" wraps in @scope without rewriting', () => {
    expect(scopeCSS('.a { }', A, true)).toBe('@scope ([q-abc123]) {\n.a { }\n}')
  })
})

describe('integration', () => {
  it('the hash is stable per file path', () => {
    expect(hash('src/a.qx')).toBe(hash('src/a.qx'))
    expect(hash('src/a.qx')).not.toBe(hash('src/b.qx'))
    expect(hash('x')).toMatch(/^[0-9a-z]{6}$/)
  })
  it('every element of the file gets the attribute; child component roots do not', async () => {
    const t = await app({
      'main.qx': `import C from './c.qx'
        export default function A() { return <div><p>a</p><C /></div> }
        <style>p { color: red }</style>`,
      'c.qx': `export default function C() { return <span>c</span> }`,
    })
    const attr = 'q-' + hash('main.qx')
    expect(t.host.querySelector('div')!.hasAttribute(attr)).toBe(true)
    expect(t.host.querySelector('p')!.hasAttribute(attr)).toBe(true)
    expect(t.host.querySelector('span')!.hasAttribute(attr)).toBe(false)
  })
  it('compile() returns the scoped CSS and registers it with qat/style', () => {
    const r = compile(`export default function A() { return <p/> }\n<style>p { margin: 0 }</style>`, { filename: 'x.qx' })
    expect(r.css).toBe(`p[q-${hash('x.qx')}] { margin: 0 }`)
    expect(r.code).toContain("import { css as _css$ } from 'qat/style'")
  })
  it('the <style> does not appear in the output', () => {
    const r = compile(`export default function A() { return <p/> }\n<style>p { margin: 0 }</style>`, { filename: 'x.qx' })
    expect(r.code).not.toContain('<style>')
  })
  it('only one <style> per file', () => {
    expect(codes(`<style>a{}</style>\n<style>b{}</style>`)).toContain('QX-STYLE-DUPLICATE')
  })
})
