// @vitest-environment happy-dom
// 10b B6, D291: collection chains in delta mode (`@qatjs/core/collections/delta`) against the chain as
// written. Each chain runs over a deep store of 600 rows (above the 500 floor); the first write builds
// the per-element graph, the rest go through it. Random writes:
// a price, a quantity across the filter's edge (entered, left, stayed, changed), a category (a
// group move), a flag, a nested property, a push, a splice, an index replaced, the whole array
// replaced, a signal a callback reads, a write read back inside a batch. After each one the delta
// result equals the chain's. The built package is what runs (`qat`, as an app imports it).
import { describe, expect, it } from 'vitest'
import { batch, computed, root, signal } from '@qatjs/core'
import { avg, count, groupBy, sortBy, sum } from '@qatjs/core/collections'
import { type End, type Stage, incremental } from '@qatjs/core/collections/delta'
import { deep } from '@qatjs/core/deep'

type Row = { id: number; name: string; price: number; qty: number; cat: string; open: boolean; meta: { w: number }; f: number }
let seed = 1
const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n)
const NAMES = ['ada', 'bo', 'cy', 'dee', 'eli', 'fay', 'gus']
const row = (id: number): Row => ({ id, name: NAMES[rand(7)] + id, price: rand(100), qty: rand(5) - 1, cat: 'abcd'[rand(4)], open: rand(2) > 0, meta: { w: rand(10) }, f: rand(1000) / 7 })
const threshold = signal(50)
const rate = signal(2)

// the chains: [name, stages, end]; the plain chain is the same functions, as written
const F = (r: Row) => r.qty > 0
const M = (r: Row) => r.price * r.qty
const K = (r: Row) => r.price
const CHAINS: [string, Stage[], End | null][] = [
  ['filter', [[0, F]], null],
  ['map', [[1, M]], null],
  ['filter → map', [[0, F], [1, M]], null],
  ['map → filter', [[1, M], [0, (x: number) => x > 50]], null],
  ['sortBy', [[2, K]], null],
  ['filter → sortBy', [[0, F], [2, K]], null],
  ['sortBy → map', [[2, K], [1, (r: Row) => r.id]], null],
  ['sortBy → filter', [[2, K], [0, (r: Row) => r.open]], null],
  ['filter → map → sortBy', [[0, F], [1, M], [2, (x: number) => -x]], null],
  ['sortBy on a string key', [[2, (r: Row) => r.name]], null],
  ['sortBy on mixed keys (falls back to a full sort)', [[2, (r: Row) => (r.open ? r.price : r.name)]], null],
  ['map to new objects', [[1, (r: Row) => ({ id: r.id, t: r.price * r.qty })]], null],
  ['nested property', [[0, (r: Row) => r.meta.w > 4]], null],
  ['filter → length', [[0, F]], [0]],
  ['sortBy → length', [[2, K]], [0]],
  ['map → reduce(sum)', [[1, M]], [1, sum, 0, 1]],
  ['filter → map → reduce(sum)', [[0, F], [1, M]], [1, sum, 0, 1]],
  ['filter → sortBy → map → reduce(sum)', [[0, F], [2, K], [1, M]], [1, sum, 0, 1]],
  ['reduce((a, b) => a + b, 10)', [[1, K]], [1, (a: number, b: number) => a + b, 10, 1]],
  ['filter → reduce(count)', [[0, (r: Row) => r.open]], [1, count, 0, 2]],
  ['map → reduce(avg)', [[1, K]], [1, avg, 0, 3]],
  ['filter → map → reduce(avg) (none in: the initial value)', [[0, (r: Row) => r.price > 98], [1, K]], [1, avg, 0, 3]],
  ['reduce(max): not invertible, folded again', [[1, M]], [1, (a: number, b: number) => Math.max(a, b), -Infinity, 0]],
  ['reduce(concat): not invertible', [[0, (r: Row) => r.price > 90], [1, (r: Row) => r.cat]], [1, (a: string, b: string) => a + b, '', 0]],
  ['sortBy → reduce(concat): in sorted order', [[2, K], [1, (r: Row) => r.cat]], [1, (a: string, b: string) => a + b, '', 0]],
  ['map → reduce(sum) over floats', [[1, (r: Row) => r.f]], [1, sum, 0, 1]],
  ['map → reduce(sum) with a NaN', [[1, (r: Row) => (r.price === 13 ? NaN : r.price)]], [1, sum, 0, 1]],
  ['find', [], [2, (r: Row) => r.price > 90]],
  ['filter → find', [[0, F]], [2, (r: Row) => r.cat === 'b']],
  ['find nothing', [], [2, (r: Row) => r.price > 1000]],
  ['sortBy → find', [[2, K]], [2, (r: Row) => r.open]],
  ['some', [], [3, (r: Row) => r.price > 98]],
  ['filter → some', [[0, F]], [3, (r: Row) => r.cat === 'd' && r.price > 95]],
  ['every', [], [4, (r: Row) => r.qty >= -1]],
  ['filter → every', [[0, F]], [4, (r: Row) => r.price < 99]],
  ['groupBy', [], [5, (r: Row) => r.cat]],
  ['filter → groupBy', [[0, F]], [5, (r: Row) => r.cat]],
  ['sortBy → groupBy', [[2, K]], [5, (r: Row) => r.cat]],
  ['map → groupBy a number', [[1, K]], [5, (x: number) => x % 3]],
  ['groupBy a boolean', [], [5, (r: Row) => String(r.open)]],
  ['a signal in a filter', [[0, (r: Row) => r.price > threshold()]], [0]],
  ['a signal in a map', [[1, (r: Row) => r.price * rate()]], [1, sum, 0, 1]],
  ['a signal in a sort key', [[2, (r: Row) => (r.price * rate()) % 7]], null],
  ['a signal in a predicate', [], [3, (r: Row) => r.price > threshold() + 45]],
]

/** the chain as written: what the untouched derived computes */
function plain(xs: any, stages: Stage[], end: End | null): any {
  for (const [s, f] of stages) xs = s === 0 ? xs.filter(f) : s === 1 ? xs.map(f) : sortBy(xs, f)
  if (!end) return xs
  const [k, f, init] = end
  return [() => xs.length, () => xs.reduce(f, init), () => xs.find(f), () => xs.some(f), () => xs.every(f), () => groupBy(xs, f as any)][k]()
}
/** equal, numbers within float error (a sum in another order) */
const same = (a: any, b: any): boolean =>
  typeof a === 'number' && typeof b === 'number'
    ? Object.is(a, b) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
    : a && b && typeof a === 'object' && typeof b === 'object'
      ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k, i) => k === Object.keys(b)[i] && same(a[k], b[k]))
      : Object.is(a, b)

const WRITES: [string, (rows: Row[], list: { set(v: Row[]): void }) => void][] = [
  ['a price', (rows) => (rows[rand(rows.length)].price = rand(100))],
  ['a quantity', (rows) => (rows[rand(rows.length)].qty = rand(5) - 1)],
  ['a category', (rows) => (rows[rand(rows.length)].cat = 'abcd'[rand(4)])],
  ['a flag', (rows) => ((rows[rand(rows.length)].open = !rows[0].open))],
  ['a nested property', (rows) => (rows[rand(rows.length)].meta.w = rand(10))],
  ['a float', (rows) => (rows[rand(rows.length)].f = rand(1000) / 7)],
  ['a name', (rows) => (rows[rand(rows.length)].name = NAMES[rand(7)] + 'x')],
  ['a push', (rows) => rows.push(row(9000 + rand(1000)))],
  ['a splice', (rows) => rows.splice(rand(rows.length), 1)],
  ['an index replaced', (rows) => (rows[rand(rows.length)] = row(8000 + rand(1000)))],
  ['the array replaced', (rows, list) => list.set(deep(rows.map((r) => ({ ...r, meta: { ...r.meta } }))))],
  ['a signal', () => (rand(2) ? threshold.set(rand(100)) : rate.set(1 + rand(3)))],
  ['two writes in a batch', (rows) => batch(() => ((rows[rand(rows.length)].price = rand(100)), (rows[rand(rows.length)].qty = rand(5) - 1)))],
]

describe('@qatjs/core/collections/delta: every chain equals the chain as written, through random writes', () => {
  it('has the corpus: ≥ 40 chains, each operator, every filter transition, invertible and not, signals in callbacks', () => {
    expect(CHAINS.length).toBeGreaterThanOrEqual(40)
  })
  for (const [name, stages, end] of CHAINS)
    it(name, () => {
      seed = name.length * 7919
      const list = signal(deep(Array.from({ length: 600 }, (_, i) => row(i))))
      const [d, p, dispose] = root((dispose) => [incremental<any>(() => list(), stages, end), computed(() => plain(list(), stages, end)), dispose] as const)
      expect(same(d(), p())).toBe(true)
      for (let step = 0; step < 120; step++) {
        const [what, write] = WRITES[rand(WRITES.length)]
        write(list(), list)
        // (read back at once, as a handler would)
        expect(same(d(), p()), `${what} (step ${step})`).toBe(true)
      }
      dispose()
    }, 30_000) // (a sort's chains rerun the chain as written beside it at every step: seconds under a loaded suite)
})

describe('the delta mode', () => {
  it('one element written reruns that element’s callbacks, not the others (600 rows); below 500 the chain reruns as written', () => {
    let calls = 0
    const counted = (r: Row) => (calls++, r.qty > 0)
    for (const [length, after] of [
      [600, 1],
      [400, 400],
    ]) {
      const list = signal(deep(Array.from({ length }, (_, i) => row(i))))
      const d = root(() => incremental<number>(() => list(), [[0, counted]], [0]))
      d()
      list()[8].qty = 2
      d()
      calls = 0
      list()[7].qty = list()[7].qty > 0 ? -1 : 3
      d()
      expect(calls, `${length} rows`).toBe(after)
    }
  })
  it('inside a batch, a read after a write sees it (a graph of computeds: no queued effect between)', () => {
    const list = signal(deep(Array.from({ length: 600 }, (_, i) => row(i))))
    const d = root(() => incremental<number>(() => list(), [[1, K]], [1, sum, 0, 1]))
    d()
    list()[9].price += 1
    d()
    const before = d()
    batch(() => {
      list()[3].price += 5
      expect(d()).toBe(before + 5)
    })
  })
  it('dev: each delta result is checked against the chain as written; a mismatch is reported with its stage and element, and the written result wins', () => {
    const seen: any[] = []
    ;(globalThis as any).__qat_shadow = (got: any, want: any, at: any) => (seen.push(at), got === want)
    try {
      const list = signal(deep(Array.from({ length: 600 }, (_, i) => row(i))))
      const d = root(() => incremental<number>(() => list(), [[0, F]], [0], 'report.qx:12 open'))
      d()
      list()[4].qty = 3
      d() // (the graph is built)
      list()[5].qty = list()[5].qty > 0 ? -1 : 2
      d()
      expect(seen.at(-1)).toEqual({ where: 'report.qx:12 open', element: 5, stage: 'length' })
      // (a hook that says no: the result is the chain as written)
      ;(globalThis as any).__qat_shadow = () => false
      list()[6].qty = list()[6].qty > 0 ? -1 : 2
      expect(d()).toBe(plain(list(), [[0, F]], [0]))
    } finally {
      delete (globalThis as any).__qat_shadow
    }
  })
  it('the first computation runs the chain as written (a page rendered once never builds more); the next one builds the graph', () => {
    let calls = 0
    const list = signal(deep(Array.from({ length: 600 }, (_, i) => row(i))))
    const d = root(() => incremental<number>(() => list(), [[0, (r: Row) => (calls++, r.open)]], [0]))
    d()
    expect(calls).toBe(600)
    list()[1].open = !list()[1].open
    d()
    calls = 0
    list()[2].open = !list()[2].open
    d()
    expect(calls).toBe(1)
  })
  it('disposed with its owner: the graph is released, no write reaches it', () => {
    let calls = 0
    const list = signal(deep(Array.from({ length: 600 }, (_, i) => row(i))))
    const [d, dispose] = root((dispose) => [incremental<number>(() => list(), [[0, (r: Row) => (calls++, r.open)]], [0]), dispose] as const)
    d()
    list()[3].open = !list()[3].open
    d()
    dispose()
    calls = 0
    list()[2].open = !list()[2].open
    expect(calls).toBe(0)
  })
})
