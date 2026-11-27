// Corpus: 10b B1, D286 — route data a page reads only as an element's whole innerHTML/textContent is
// left out of the resume seed: the server's table makes it not enumerable (JSON skips it, the render
// reads it), and the client's binding falls back to what the element holds (on resume, the server's).
import { describe, expect, it } from 'vitest'
import { compile, compileRoutes } from '../../src/index'

const omit = (src: string) => compile(src, { filename: 'src/pages/p.qx', program: true }).meta.program?.dataOmit ?? []

describe('dataOmit: what only an element shows', () => {
  it.each([
    ['innerHTML of a destructured data', 'export default function P({ data }) { return <article innerHTML={data.html} /> }', ['html']],
    ['textContent, through props', 'export default function P(props) { return <pre textContent={props.data.code} /> }', ['code']],
    ['a nested path', 'export default function P({ data }) { return <div><div innerHTML={data.bill.html} /><b>{data.bill.gzip}</b></div> }', ['bill.html']],
    ['two, one read elsewhere too', 'export default function P({ data }) { return <div><p innerHTML={data.a} /><p innerHTML={data.b} /><i>{data.b.length}</i></div> }', ['a']],
  ])('%s', (_, src, want) => expect(omit(src)).toEqual(want))
  it.each([
    ['data passed on whole', 'const f = (d) => d\nexport default function P({ data }) { f(data); return <article innerHTML={data.html} /> }'],
    ['its parent read whole', 'export default function P({ data }) { return <div innerHTML={data.bill.html}>{JSON.stringify(data.bill)}</div> }'],
    ['inside a template, not the whole value', 'export default function P({ data }) { return <article innerHTML={`<p>${data.html}</p>`} /> }'],
    ["a component's prop", 'function C(p) { return <i>{p.v}</i> }\nexport default function P({ data }) { return <C innerHTML={data.html} /> }'],
  ])('kept: %s', (_, src) => expect(omit(src)).toEqual([]))
})

describe('the two sides', () => {
  it("the page's binding falls back to its element", () => {
    const code = compile('export default function P({ data }) { return <article innerHTML={data.html} /> }', { filename: 'p.qx', domData: ['html'] }).code
    expect(code).toMatch(/prop\((_article\$1), 'innerHTML', \(\) => \(props\.data\.html\) \?\? \1\.innerHTML\)/)
  })
  it("the server's table: the field rendered, not serialized; a streamed level keeps it", async () => {
    const src = `import { router, page } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/p.qx', { load: () => ({ html: '<p>x</p>', title: 'T' }) }),\n  '/s': page('./pages/s.qx', { load: () => ({ html: 'y' }), stream: 'deferred' }),\n})\n`
    const { code } = compileRoutes(src, { filename: 'src/routes.js', resume: true, seedOmit: (spec) => (spec === './pages/p.qx' || spec === './pages/s.qx' ? ['html'] : undefined) })
    expect(code.match(/__qat_hide\(/g)).toHaveLength(1) // (one level wrapped: the streamed one is not)
    const hide = new Function(`${code.slice(0, code.indexOf('\n'))}; return __qat_hide`)()
    const v = hide(() => ({ html: '<p>x</p>', title: 'T' }), ['html'])()
    expect([v.html, JSON.stringify(v)]).toEqual(['<p>x</p>', '{"title":"T"}'])
    const later = await hide(async () => ({ bill: { html: 'h', gzip: 9 } }), ['bill.html'])()
    expect(JSON.stringify(later)).toBe('{"bill":{"gzip":9}}')
  })
})
