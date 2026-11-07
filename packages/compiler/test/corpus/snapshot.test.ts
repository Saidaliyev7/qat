// @vitest-environment happy-dom
// Corpus: QX-SNAPSHOT (9b B6, D249) — `const x = <an expression that reads state>` in setup, shown in
// the template or read in an effect, was taken once: warned, with the fix-it `let x = derived(…)`.
import { describe, expect, it } from 'vitest'
import type { Diagnostic } from '../../src/diagnostics'
import { app, codes, qx } from '../harness'

const one = (body: string) => `export default function A(props) { ${body} }`
/** `src` with a diagnostic's first fix-it applied */
const apply = (src: string, d: Diagnostic) => [...d.fix!.edits].sort((a, b) => b.start - a.start).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), src)

describe('QX-SNAPSHOT: positive', () => {
  it('shown in the template', () => {
    const r = qx(one('let count = state(1); const doubled = count * 2; return <p>{doubled}</p>'))
    const d = r.warnings.find((w) => w.code === 'QX-SNAPSHOT')!
    expect(d.message).toBe('`doubled` reads `count` once, at setup, so where it is shown or read it never changes')
  })
  it('read in an effect, and from a derived value and a destructured prop', () => {
    expect(codes(one('let n = state(1); const label = n + "x"; effect(() => console.log(label)); return <p>a</p>'))).toContain('QX-SNAPSHOT')
    expect(codes(`export default function A({ size }) { let n = state(1); let twice = derived(n * 2); const sum = twice + size; return <p>{sum}</p> }`)).toContain('QX-SNAPSHOT')
  })
  it('names every reactive value it read', () => {
    const d = qx(one('let a = state(1); let b = state(2); const s = a + b; return <p>{s}</p>')).warnings.find((w) => w.code === 'QX-SNAPSHOT')!
    expect(d.args?.reads).toBe('`a`, `b`')
  })
})

describe('QX-SNAPSHOT: negative', () => {
  it.each([
    ['a const of plain values', 'const max = 10 * 2; return <p>{max}</p>'],
    ['a function (it reads when called)', 'let n = state(1); const read = () => n * 2; return <p>{read()}</p>'],
    ['derived already', 'let n = state(1); let twice = derived(n * 2); return <p>{twice}</p>'],
    ['read only in setup, never shown', 'let n = state(1); const first = n; console.log(first); return <p>a</p>'],
    ['reads only inside its own callback', 'let n = state(1); const handler = () => n; return <button on:click={handler}>a</button>'],
    ['ignored where the snapshot is meant', 'let n = state(1);\n// qat-ignore QX-SNAPSHOT — the first value, on purpose\nconst start = n; return <p>{start}</p>'],
  ])('%s', (_, body) => expect(codes(one(body))).not.toContain('QX-SNAPSHOT'))
  it('not in .tsx (reads are explicit there: `n()`)', () => {
    expect(codes(`import { state } from '@qatjs/core'\nexport default function A() { const n = state(1); const t = n() * 2; return <p>{t}</p> }`, { filename: 'case.tsx' })).not.toContain('QX-SNAPSHOT')
  })
})

describe('QX-SNAPSHOT: the fix-it, round trip', () => {
  it('`let x = derived(…)`: the warning gone, and the value follows', async () => {
    const src = one('let count = state(1); const doubled = count * 2; return <button on:click={() => count++}>{doubled}</button>')
    const d = qx(src).warnings.find((w) => w.code === 'QX-SNAPSHOT')!
    const fixed = apply(src, d)
    expect(fixed).toContain('let doubled = derived(count * 2)')
    expect(codes(fixed)).not.toContain('QX-SNAPSHOT')
    const t = await app(fixed)
    const b = t.q('button') as HTMLButtonElement
    expect(b.textContent).toBe('2')
    b.click()
    expect(b.textContent).toBe('4')
  })
})
