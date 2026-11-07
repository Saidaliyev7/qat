// Corpus: 10b B6, D291 — a `derived` collection chain in delta mode. Each chain is compiled in a
// component with a deep state `rows`, a written state `q`, a prop `min` and a constant `LIMIT`. Run in
// delta mode: `incremental(() => source, [[stage, callback], …], end)` from @qatjs/core/collections/delta, the
// callbacks as written, the signals they read unwrapped. Left as written: the reason, in
// meta.incremental (what `qatjs check --suggest` says), and QX-INCREMENTAL-UNPROVED when it was asked for.
// The runtime side (each operator against the chain as written, through random writes) is
// packages/qat/test/incremental.test.ts; the model gate, packages/test/test/optimize/incremental/.
import { describe, expect, it } from 'vitest'
import { compile } from '../../src/index'

const head = `import { sum, count, avg, sortBy, groupBy } from '@qatjs/core/collections'
import { helper } from './helper.js'
const LIMIT = 5
let outer = 1
export default function Report({ min }) {
  let rows = state([])
  let report = state({ rows: [] })
  let q = state('')
  let n = 0
  const isOpen = (r) => r.open
  function local(x) { return x }
`
const tail = `  return <p on:click={() => { q = 'x'; outer++ }}>{v}</p>
}`
/** the chain as `let v = derived(<chain>, { incremental: true })` (or with `options` in its place) */
const one = (chain: string, options = ', { incremental: true }', o = {}) => {
  const r = compile(`${head}  let v = derived(${chain}${options})\n${tail}`, { filename: 'src/report.qx', ...o })
  return { code: r.code, meta: r.meta.incremental ?? [], diagnostics: r.diagnostics, line: r.code.split('\n').find((l) => l.includes('const v ')) ?? '' }
}

// [chain, what the compiled line holds]
const APPLIED: [string, RegExp][] = [
  ['rows.filter((r) => r.open).length', /incremental\(\(\) => rows\(\), \[\[0, \(r\) => r\.open\]\], \[0\]/],
  ['rows.map((r) => r.price).reduce(sum, 0)', /\[\[1, \(r\) => r\.price\]\], \[1, sum, 0, 1\]/],
  ['rows.filter((r) => r.qty > 0).map((r) => r.price * r.qty).reduce(sum, 0)', /\[\[0, .*\], \[1, .*\]\], \[1, sum, 0, 1\]/],
  ['sortBy(rows, (r) => r.price)', /\[\[2, \(r\) => r\.price\]\], null/],
  ['sortBy(rows.filter((r) => r.open), (r) => r.name)', /\[\[0, \(r\) => r\.open\], \[2, \(r\) => r\.name\]\], null/],
  ['sortBy(rows, (r) => r.price).map((r) => r.id)', /\[\[2, .*\], \[1, \(r\) => r\.id\]\], null/],
  ['groupBy(rows, (r) => r.cat)', /\[\], \[5, \(r\) => r\.cat\]/],
  ['groupBy(rows.filter((r) => r.open), (r) => r.cat)', /\[\[0, \(r\) => r\.open\]\], \[5, /],
  ['rows.find((r) => r.price > 10)', /\[\], \[2, \(r\) => r\.price > 10\]/],
  ['rows.some((r) => r.qty === 0)', /\[3, /],
  ['rows.every((r) => r.qty >= 0)', /\[4, /],
  ['rows.reduce(count, 0)', /\[\], \[1, count, 0, 2\]/],
  ['rows.map((r) => r.price).reduce(avg, 0)', /\[1, avg, 0, 3\]/],
  ['rows.map((r) => r.price).reduce((a, b) => a + b, 0)', /\[1, \(a, b\) => a \+ b, 0, 1\]/],
  ['rows.map((r) => r.price).reduce((a, b) => Math.max(a, b), -1)', /\[1, \(a, b\) => Math\.max\(a, b\), -1, 0\]/],
  ['rows.map((r) => r.name).reduce(sum, "")', /\[1, sum, "", 0\]/],
  ['rows.filter((r) => r.price > min)', /\(r\) => r\.price > props\.min/],
  ['rows.filter((r) => r.name.includes(q))', /r\.name\.includes\(q\(\)\)/],
  ['rows.filter(({ open }) => open)', /\[0, \(\{ open \}\) => open\]/],
  ['report.rows.filter((r) => r.open).length', /incremental\(\(\) => report\(\)\.rows, /],
  ['rows.filter((r) => r.meta.w > LIMIT)', /r\.meta\.w > LIMIT/],
  ['rows.map((r) => Math.round(r.price)).reduce(sum, 0)', /Math\.round/],
  ['rows.filter((r) => r.tags.includes("x"))', /r\.tags\.includes/],
  ['rows.map((r) => r.name.toUpperCase().trim())', /toUpperCase/],
  ['rows.filter((r) => { const t = r.price * 2; return t > 10 })', /const t = r\.price \* 2/],
  ['sortBy(rows, (r) => -r.price).map((r) => r.price).reduce(sum, 0)', /\[\[2, .*\], \[1, .*\]\], \[1, sum, 0, 1\]/],
  ['rows.filter((r) => r.open).filter((r) => r.qty > 1).length', /\[\[0, .*\], \[0, .*\]\], \[0\]/],
  ['rows.map((r) => ({ id: r.id, total: r.price * r.qty }))', /\[\[1, \(r\) => \(\{ id: r\.id/],
  ['rows.filter((r) => r.tags.some((t) => t === q))', /r\.tags\.some\(\(t\) => t === q\(\)\)/],
  ['rows.map((r) => Number.isFinite(r.price) ? r.price : 0).reduce(sum, 0)', /Number\.isFinite/],
]

// [chain, the reason (a part of it)]
const REJECTED: [string, string][] = [
  ['rows.filter((r) => r.at < Date.now()).length', 'reads the clock'],
  ['rows.filter(() => Math.random() > 0.5)', 'calls `Math.random()`'],
  ['rows.filter((r) => r.qty > outer).length', 'reads `outer`, which may change'],
  ['rows.filter((r) => r.qty > n).length', 'reads `n`, which may change'],
  ['rows.map((r) => helper(r)).reduce(sum, 0)', 'calls `helper()`, which the compiler cannot prove pure'],
  ['rows.map((r) => local(r))', 'calls `local()`, which the compiler cannot prove pure'],
  ['rows.filter((r, i) => i > 2)', 'takes the index'],
  ['rows.map((r) => r.price).reduce(sum)', 'without an initial value'],
  ['rows.filter(isOpen).length', 'is not written in place'],
  ['rows.map((r) => r.price).reduce(helper, 0)', 'the reducer `helper` is not written in place'],
  ['rows.filter((r) => new Date(r.at) > 0)', 'creates `new Date`'],
  ['rows.filter(function (r) { return this.ok })', 'reads `this`'],
  ['rows.map((r) => r.tags.sort())', 'calls `.sort()`'],
  ['rows.map((r) => r.tags.push(1))', 'calls `.push()`'],
  ['rows.filter(async (r) => r.open)', 'async'],
  ['rows.filter((r) => window.ok)', 'reads the global `window`'],
  ['rows.map((r) => r.qty).filter((x) => x > 0, 1)', '`filter` with 2 arguments'],
  ['rows.filter((r) => r.open).length.toFixed', ''],
]

// a side effect a derived may never have: QX-DERIVED-IMPURE, before any delta mode
const IMPURE = ['rows.map((r) => (outer += r.price))', 'rows.filter((r) => fetch(r.url))', 'rows.filter((r) => { r.seen = true; return r.open })', 'rows.filter((r) => delete r.x)']

describe('a derived collection chain: delta mode', () => {
  it('has the corpus: ≥ 40 chains, each operator, every reason it is left as written', () => {
    expect(APPLIED.length + REJECTED.length + IMPURE.length).toBeGreaterThanOrEqual(40)
  })
  for (const chain of IMPURE)
    it(`a side effect, QX-DERIVED-IMPURE: ${chain}`, () => {
      const r = one(chain)
      expect(r.diagnostics.map((d) => d.code)).toContain('QX-DERIVED-IMPURE')
      expect(r.code).not.toContain('@qatjs/core/collections/delta')
    })
  for (const [chain, shape] of APPLIED)
    it(`runs in delta mode: ${chain}`, () => {
      const r = one(chain)
      expect(r.diagnostics.filter((d) => d.severity === 'error' || d.code.startsWith('QX-INCREMENTAL'))).toEqual([])
      expect(r.meta).toEqual([expect.objectContaining({ name: 'v', applied: true })])
      expect(r.line).toMatch(shape)
      expect(r.code).toContain("import { incremental } from '@qatjs/core/collections/delta'")
    })
  for (const [chain, reason] of REJECTED)
    it(`left as written: ${chain}`, () => {
      const r = one(chain)
      expect(r.line).toContain('computed(() => ')
      expect(r.code).not.toContain('@qatjs/core/collections/delta')
      if (!reason) return void expect(r.meta).toEqual([])
      expect(r.meta).toEqual([expect.objectContaining({ name: 'v', applied: false, reason: expect.stringContaining(reason) })])
      expect(r.diagnostics.filter((d) => d.code === 'QX-INCREMENTAL-UNPROVED').map((d) => d.message)).toEqual([expect.stringContaining(reason)])
    })
  it('not asked for and not known large: left as written, no warning, the reason says how to ask', () => {
    const r = one('rows.filter((r) => r.open).length', '')
    expect(r.line).toContain('computed(')
    expect(r.diagnostics.filter((d) => d.code.startsWith('QX-INCREMENTAL'))).toEqual([])
    expect(r.meta[0]).toMatchObject({ applied: false, reason: expect.stringContaining('not known large') })
  })
  it('`{ incremental: false }`: left as written, nothing listed; any other second argument is QX-MACRO-ARGS', () => {
    expect(one('rows.filter((r) => r.open).length', ', { incremental: false }').meta).toEqual([])
    expect(one('rows.filter((r) => r.open).length', ', 3').diagnostics.map((d) => d.code)).toContain('QX-MACRO-ARGS')
  })
  it('optimize.incremental: false turns it off (the model gate compares both)', () => {
    const r = one('rows.filter((r) => r.open).length', ', { incremental: true }', { optimize: { incremental: false } })
    expect(r.line).toContain('computed(')
    expect(r.meta[0]).toMatchObject({ applied: false, reason: expect.stringContaining('turned off') })
  })
  it('known large without asking: a state(static(…)) of ≥ 500 elements; below 500, not', () => {
    const src = (k: string) => `import { sum } from '@qatjs/core/collections'
import { all } from './data.js'
export default function R() {
  let rows = state(static(() => all${k}))
  let v = derived(rows.map((r) => r.price).reduce(sum, 0))
  return <p on:click={() => rows.push({ price: 1 })}>{v}</p>
}`
    for (const [k, size, applied] of [
      ['', 600, true],
      ['.slice(0, 10)', 10, false],
    ] as const) {
      const a = compile(src(k), { filename: 'src/r.qx' })
      const id = a.meta.statics![0].id
      const value = Array.from({ length: size }, (_, i) => ({ price: i }))
      const b = compile(src(k), { filename: 'src/r.qx', statics: { [id]: { code: JSON.stringify(value), value } } })
      expect(b.meta.incremental, k).toEqual([expect.objectContaining({ applied, reason: expect.stringContaining(applied ? 'holds 600' : `size is ${size}`) })])
      expect(b.code.includes('@qatjs/core/collections/delta')).toBe(applied)
    }
  })
  it('a dev build names the chain for its shadow check (file:line name); a build does not', () => {
    expect(one('rows.filter((r) => r.open).length', ', { incremental: true }', { dev: true }).line).toMatch(/\[0\], "src\/report\.qx:12 v"\)/)
    expect(one('rows.filter((r) => r.open).length').line).toMatch(/\[0\]\)$/)
  })
})
