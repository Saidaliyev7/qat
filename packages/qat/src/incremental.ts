// SPDX-License-Identifier: MIT
// `@qatjs/core/collections/delta` (10b B6, D291): a collection chain in delta mode. The compiler emits
// `incremental(src, stages, end)` for a `derived` whose body is a chain of known operators over a deep
// store collection with callbacks it proved pure; nothing else calls it.
//
// The deep proxy is the core's, and the core is frozen: it cannot report which element changed. So
// each element gets a computed of its record (what the stages make of it), and the records are read in
// √n blocks: a change reruns one element's callbacks and one block's scan (√n reads), which yields
// (index, old, new); each stage then forwards only that. It is a graph of computeds, so it is
// glitch-free and lazy like any `derived`: a read inside a batch sees the write before it.
//
// - The first computation, and any with fewer than 500 elements, runs the chain as written (`full`),
//   as the untouched `derived` would: it costs what that one does, and a page rendered once (a server)
//   never builds more. The per-element graph is built by the next computation (the first change), and
//   again by the one after a change of the structure (the length, or a new array). No timer: the
//   result of every read is what it would be without delta mode, at every moment.
// - Invertible reducers (sum, count, avg, a literal `(a, b) => a + b`) apply an inverse; other reducers
//   fold the records again (no callback reruns). A sum is folded again every n changes, and on any
//   value that is not a finite number, so float error never accumulates.
// - In `qatjs dev` (and qat/test), every delta result is checked against the chain as written:
//   `QX-INCREMENTAL-MISMATCH`. A build has no check.
import { type Computed, computed, onCleanup, root, untrack } from '@qatjs/core'
import { cmp, groupBy, sortBy } from './collections'

/** a stage: `[0, filter]`, `[1, map]` or `[2, sortBy's key]` */
export type Stage = [0 | 1 | 2, (x: any) => any]
/**
 * the end of the chain (none: the array): `[0]` length, `[1, reducer, init, inverse]` reduce
 * (inverse 1 sum, 2 count, 3 avg, 0 none), `[2, f]` find, `[3, f]` some, `[4, f]` every, `[5, key]`
 * groupBy
 */
export type End = [number, ((...a: any[]) => any)?, unknown?, number?]

/** below this many elements the chain always runs as written (the spec's floor) */
const MIN = 500
/** an element the filters leave out */
const OUT: any[] = []
const G = globalThis as any
const STAGE = ['length', 'reduce', 'find', 'some', 'every', 'groupBy']

/**
 * A `derived` collection chain in delta mode (compiled output only).
 * @example const total = incremental(() => rows(), [[0, (r) => r.qty > 0], [1, (r) => r.price * r.qty]], [1, sum, 0, 1])
 */
export function incremental<T>(src: () => any, stages: Stage[], end: End | null, where?: string): Computed<T> {
  const sorted = stages.some((s) => s[0] === 2)
  const [kind = -1, fn, init, inverse = 0] = end ?? []
  const full = () => {
    let xs = src()
    for (const [s, f] of stages) xs = s ? (s > 1 ? sortBy(xs, f) : xs.map(f)) : xs.filter(f)
    return kind < 0 ? xs : kind ? (kind > 1 ? (kind > 2 ? (kind > 3 ? (kind > 4 ? groupBy(xs, fn!) : xs.every(fn!)) : xs.some(fn!)) : xs.find(fn!)) : xs.reduce(fn!, init)) : xs.length
  }
  /** an element's record: OUT, or [value, sort key, the end's own value (a predicate's, a group key)] */
  const record = (x: any): any[] => {
    let k
    for (const [s, f] of stages)
      if (!s) {
        if (!f(x)) return OUT
      } else if (s < 2) x = f(x)
      else k = f(x)
    return [x, k, kind > 1 ? fn!(x) : undefined]
  }

  // ---- the per-element graph (built by the computation after the first, for one structure)
  let built: readonly [unknown, number] | null = null
  let first = true
  let recs: any[][] = []
  let blocks: Computed<number>[] = []
  let drops: (() => void)[] = []
  let changes: any[] = []
  let live = false
  let B = 1
  // the state each stage keeps: per block, how many are in and how many pass the end's predicate;
  // the order (sorted: the indices in, by key; `keys`, each index's key as placed); the value array
  let inBlock: number[] = []
  let trueBlock: number[] = []
  let n = 0
  let trues = 0
  let order: number[] = []
  let keys: unknown[] = []
  let keyType: string | null = null
  let out: unknown[] = []
  let total = 0
  let folds = 0
  let res: any
  let stale = true
  // the structure: the array and its length (each element's node reads its own index, so an index
  // written is an element's change; a length or a new array is a new structure)
  const structure = computed(() => {
    const a = src()
    return [a, a.length] as const
  })

  const drop = () => {
    for (const d of drops) d()
    drops = []
    blocks = []
    recs = []
    changes = []
    built = null
    live = false
  }
  onCleanup(drop)
  /** a key the binary search may order: one type throughout, numbers not NaN */
  const orderable = (k: unknown) => typeof k === keyType && k === k
  const before = (i: number, k: unknown, j: number) => {
    const c = cmp(keys[j], k)
    return c < 0 || (!c && j < i)
  }
  const at = (i: number, k: unknown) => {
    let lo = 0
    let hi = order.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      before(i, k, order[m]) ? (lo = m + 1) : (hi = m)
    }
    return lo
  }
  /** the order from scratch, as sortBy makes it (the indices in, by key, ties by index) */
  const resort = () => {
    order = []
    for (let i = 0; i < recs.length; i++) recs[i] !== OUT && order.push(i)
    order.sort((a, b) => cmp(keys[a], keys[b]) || a - b)
    out = order.map((i) => recs[i][0])
  }
  /** the values in, in the chain's order */
  const values = () => (sorted ? out : recs.filter((r) => r !== OUT).map((r) => r[0]))
  const fold = () => {
    total = 0
    folds = 0
    for (const r of recs) if (r !== OUT) total += r[0]
  }
  const result = () => {
    if (kind < 0) return (res = out.slice())
    if (!kind) return (res = n)
    if (kind < 2) {
      if (inverse) {
        if (inverse > 1) return (res = inverse > 2 ? (n ? (init as number) + total / n : init) : (init as number) + n)
        if (typeof init === 'number' && Number.isFinite(total)) return (res = init + total)
      }
      return (res = values().reduce(fn!, init))
    }
    if (kind < 3) {
      if (sorted) {
        for (const i of order) if (recs[i][2]) return (res = recs[i][0])
        return (res = undefined)
      }
      for (let b = 0; b < trueBlock.length; b++)
        if (trueBlock[b]) for (let i = b * B; i < recs.length; i++) if (recs[i] !== OUT && recs[i][2]) return (res = recs[i][0])
      return (res = undefined)
    }
    if (kind < 5) return (res = kind < 4 ? trues > 0 : trues === n)
    const o: Record<PropertyKey, unknown[]> = Object.create(null)
    for (const i of sorted ? order : recs.keys()) if (recs[i] !== OUT) (o[recs[i][2]] ??= []).push(recs[i][0])
    return (res = o)
  }

  function build(len: number) {
    B = Math.ceil(Math.sqrt(len))
    recs = new Array(len)
    for (let lo = 0; lo < len; lo += B)
      root((d) => {
        drops.push(d)
        const hi = Math.min(len, lo + B)
        const nodes: Computed<any[]>[] = []
        for (let i = lo; i < hi; i++) nodes.push(computed(() => record(src()[i])))
        let v = 0
        blocks.push(
          computed(() => {
            for (let i = lo; i < hi; i++) {
              const r = nodes[i - lo]()
              if (r !== recs[i]) live && changes.push(i, recs[i], r), (recs[i] = r)
            }
            return ++v
          }),
        )
      })
    for (const b of blocks) b()
    reset()
    live = stale = true
  }

  /** each stage's state, from the records */
  function reset() {
    const len = recs.length
    inBlock = new Array(blocks.length).fill(0)
    trueBlock = new Array(blocks.length).fill(0)
    n = trues = 0
    keys = new Array(len)
    keyType = null
    for (let i = 0; i < len; i++) {
      const r = recs[i]
      if (r === OUT) continue
      n++, inBlock[(i / B) | 0]++
      if (r[2]) trues++, trueBlock[(i / B) | 0]++
      keys[i] = r[1]
    }
    if (sorted) {
      const first = keys.find((k, i) => recs[i] !== OUT)
      keyType = typeof first === 'number' || typeof first === 'string' ? typeof first : null
      for (let i = 0; i < len; i++) if (recs[i] !== OUT && !orderable(keys[i])) keyType = null
      resort()
    } else out = values()
    fold()
  }

  /** forward each (index, old, new) through the stages' state */
  function apply() {
    let any = false
    // (many at once — an in-place sort, a signal every callback reads: the state from the records)
    if (changes.length > recs.length >> 2) return reset(), true
    for (let c = 0; c < changes.length; c += 3) {
      const i: number = changes[c]
      const o: any[] = changes[c + 1]
      const r: any[] = changes[c + 2]
      const was = o !== OUT
      const is = r !== OUT
      if (was === is && (!is || (o[0] === r[0] && o[1] === r[1] && o[2] === r[2]))) continue
      any = true
      const b = (i / B) | 0
      // the position in the output (unsorted): those in before it
      let p = 0
      if (!sorted && kind < 0) {
        for (let j = 0; j < b; j++) p += inBlock[j]
        for (let j = b * B; j < i; j++) recs[j] !== OUT && p++
      }
      if (was) {
        n--, inBlock[b]--
        if (o[2]) trues--, trueBlock[b]--
        if (typeof o[0] === 'number') total -= o[0]
        else folds = Infinity
      }
      if (is) {
        n++, inBlock[b]++
        if (r[2]) trues++, trueBlock[b]++
        if (typeof r[0] === 'number') total += r[0]
        else folds = Infinity
      }
      if (sorted) {
        if (keyType && (!was || orderable(o[1])) && (!is || orderable(r[1]))) {
          if (was) {
            const q = at(i, o[1])
            order.splice(q, 1), out.splice(q, 1)
          }
          keys[i] = r[1]
          if (is) {
            const q = at(i, r[1])
            order.splice(q, 0, i), out.splice(q, 0, r[0])
          }
        } else (keyType = null), (keys[i] = r[1]), resort()
      } else if (kind < 0) was && is ? (out[p] = r[0]) : was ? out.splice(p, 1) : out.splice(p, 0, r[0])
    }
    if (any && (++folds > recs.length || !Number.isFinite(total))) fold()
    return any
  }

  return computed<T>(() => {
    const items = structure()
    if (items !== built) {
      drop()
      if (first || items[1] < MIN) return (first = false), full()
      build(items[1])
      built = items
    }
    // (a block reruns when read, which may be while this computed is being checked, before it runs:
    // the changes are kept until they are applied here)
    for (const b of blocks) b()
    const at = changes[0]
    if (apply() || stale) (stale = false), result()
    changes = []
    // dev: the delta result against the chain as written (QX-INCREMENTAL-MISMATCH)
    const check = G.__qat_shadow
    if (check && !check(res, untrack(full), { where, element: at, stage: kind < 0 ? (sorted ? 'sortBy' : 'filter/map') : STAGE[kind] })) return (drop(), untrack(full))
    return res
  })
}
