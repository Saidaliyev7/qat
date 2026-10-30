// Corpus: 10b B2, D287 — static() in .qx: a strict-mode reserved word the scanner turns into a call the
// parser can read, a macro the compiler knows, and nothing else of the language touched.
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'

const qx = (src: string, o = {}) => compile(src, { filename: 'src/a.qx', ...o })

describe('static() in .qx', () => {
  it('is a macro: its function, its imports, an id — and, given its result, the literal', () => {
    const src = "import { routes } from './routes.js'\nexport default function A() { const n = static(() => routes.length); return <p>{n}</p> }"
    const a = qx(src)
    expect(a.diagnostics).toEqual([])
    expect(a.meta.statics).toEqual([{ id: expect.any(String), code: '() => routes.length', imports: [{ local: 'routes', imported: 'routes', source: './routes.js' }], line: 2 }])
    const b = qx(src, { statics: { [a.meta.statics![0].id]: { code: '3', value: 3 } } })
    expect(b.code).toContain('const n = (3)')
    expect(b.code).not.toContain('routes.js')
    // (a number: folded into the template, no effect)
    expect(b.code).not.toContain('insert(')
  })
  it('only where an expression starts: a member named static, a class member and strings stay as written', () => {
    const r = qx("class K { static make() { return 1 } }\nconst o = { static: (x) => x }\nexport default function A() { const s = 'static(no)'; return <p>{o.static(K.make())}{s}</p> }")
    expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(r.code).toContain('static make()')
    expect(r.code).toContain('o.static(')
    expect(r.code).toContain("'static(no)'")
    expect(r.meta.statics).toBeUndefined()
  })
  it('one function without parameters', () => {
    expect(qx('export default function A() { const n = static(1); return <p>{n}</p> }').diagnostics.map((d) => d.code)).toEqual(['QX-MACRO-ARGS'])
    expect(qx('export default function A() { const n = static((x) => x); return <p>{n}</p> }').diagnostics.map((d) => d.code)).toEqual(['QX-MACRO-ARGS'])
  })
})
