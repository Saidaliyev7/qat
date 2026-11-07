// Corpus: Phase 10a (b), D281 — a derived read once where a binder compares its value, whose body
// only reads and computes, is inlined into that reader (its statement goes). The corpus of changed
// and untouched files is packages/test/test/optimize/inlineDerived; these are the rules around it.
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'

const qx = (src: string, o = {}) => compile(src, { filename: 'src/a.qx', ...o })
const tsx = (src: string, o = {}) => compile(src, { filename: 'src/a.tsx', ...o })
const QX = "export default function A() {\n  let n = state(1)\n  let twice = derived(n * 2)\n  return <p on:click={() => n++}>{twice}</p>\n}\n"
const TSX = "import { state, derived } from '@qatjs/core'\nexport default function A() {\n  const n = state(1)\n  const twice = derived(() => n() * 2)\n  return <p on:click={() => n.set(n() + 1)}>{twice()}</p>\n}\n"

describe('10a (b): a derived with one reader', () => {
  it('is its body at the reader, in .qx and in .tsx alike', () => {
    const a = qx(QX)
    expect(a.code).toContain('insert(_p$1, () => (n() * 2))')
    expect(a.code).not.toContain('computed(')
    expect(a.meta.optimized).toContain('inlineDerived')
    expect(tsx(TSX).code).toContain('insert(_p$1, () => (n() * 2))')
  })
  it('is kept when exported, and in dev and recording builds unless asked', () => {
    expect(qx("export let twice = derived(2 * 2)\nexport default function A() {\n  return <p>{twice}</p>\n}\n").code).toContain('computed(')
    expect(qx(QX, { record: 'src/a.qx' }).code).toContain('computed(')
    expect(qx(QX, { record: 'src/a.qx', optimize: { inlineDerived: true } }).code).not.toContain('computed(')
    expect(qx(QX, { optimize: { inlineDerived: false } }).code).toContain('computed(')
  })
})
