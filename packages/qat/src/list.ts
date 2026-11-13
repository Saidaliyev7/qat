// SPDX-License-Identifier: MIT
// unit `list`: `{for}`, keyed reconciliation (`list.key`: item accessors; `list.index`: index accessors).
import { type Content, clear, range, removeNodes, span, toNodes } from './content'
import { lis } from './lis'
import { Owner, dispose, getOwner, handleError, mountScope, onCleanup, renderEffect, signal, swapOwner, untrack } from './reactive'
import { R } from './renderer'

/** A list row is its own owner: key, first/last node, and setters for item/index signals. */
class Row extends Owner {
  k: unknown
  a!: Node
  b!: Node
  v?: (v: unknown) => void
  i?: (i: number) => void
  constructor(k: unknown) {
    super(getOwner(), false)
    this.k = k
  }
}

function insertRow(parent: Node, row: Row, before: Node | null) {
  if (row.a === row.b) R.insert(parent, row.a, before)
  else for (const x of span(row.a, row.b)) R.insert(parent, x, before)
}

/**
 * Keyed list. `map` is called once per key, in order. Without `key` items are keyed by identity and
 * `map` receives the item itself; with `key` (called with the item and its index) it receives an accessor that updates when a new item
 * with the same key arrives. `map`'s second parameter (if declared) is a reactive index accessor.
 * Reconciliation: common prefix/suffix and end swaps, then longest increasing subsequence for
 * minimal moves. Compiled from `{for (const item of items)}…{/for}`.
 * @example list(() => rows(), (row) => Row(row), (row) => row.id)
 */
export function list<T>(
  each: () => readonly T[] | null | undefined,
  map: (item: any, index: () => number) => Content,
  key?: (item: T, index: number) => unknown,
): Node {
  const [start, end, f] = range()
  const withIndex = __QAT_LIST_INDEX__ && map.length > 1
  let rows: Row[] = []
  onCleanup(() => rows.forEach(dispose))

  function create(item: T, k: unknown, idx: number): Row {
    const row = new Row(k)
    const prev = swapOwner(row)
    let arg: unknown = item
    let index: any
    let r: any
    try {
      if (__QAT_LIST_KEY__ && key) {
        const s = signal<unknown>(item)
        row.v = s.set
        arg = s
      }
      if (withIndex) {
        const s = signal(idx)
        row.i = s.set
        index = s
      }
      r = map(arg, index)
    } catch (e) {
      // a row that throws is an empty row (its marker alone), its error reported: the list goes on
      handleError(e, row)
    }
    // (still under the row: reactive content it returned is its own; nothing here throws)
    if (r && r.nodeType && r.nodeType !== 11) row.a = row.b = r
    else {
      // multi-node row: a marker start, all nodes in a fragment so they are siblings
      const frag = R.fragment()
      R.insert(frag, (row.a = R.comment()), null)
      for (const x of toNodes(r)) R.insert(frag, x, null)
      row.b = frag.lastChild!
    }
    swapOwner(prev)
    return row
  }

  /** create rows from..to, in order, inserting each before `before` */
  function append(items: T[], keys: unknown[], from: number, to: number, out: Row[], before: Node) {
    for (let i = from; i <= to; i++) insertRow(before.parentNode!, (out[i] = create(items[i], keys[i], i)), before)
  }

  /** clear the whole list; one DOM operation when the list owns its parent */
  function clearAll(parent: Node) {
    if (parent.firstChild === start && parent.lastChild === end && parent.nodeType === 1) {
      R.setProperty(parent as Element, 'textContent', '')
      R.insert(parent, start, null)
      R.insert(parent, end, null)
    } else clear(start, end)
  }

  renderEffect(() => {
    const vals = [...(each() || [])]
    const keys = __QAT_LIST_KEY__ && key ? vals.map(key) : vals
    untrack(() => mountScope(() => reconcile(vals, keys)))
  })

  function reconcile(items: T[], keys: unknown[]) {
    const parent = end.parentNode!
    const old = rows
    const n = items.length
    const o = old.length
    const next: Row[] = (rows = new Array(n))
    let s = 0
    let oEnd = o - 1
    let nEnd = n - 1
    for (;;) {
      if (s <= oEnd && s <= nEnd && old[s].k === keys[s]) next[s] = old[s++]
      else if (s <= oEnd && s <= nEnd && old[oEnd].k === keys[nEnd]) next[nEnd--] = old[oEnd--]
      else if (s < oEnd && s < nEnd && old[s].k === keys[nEnd] && old[oEnd].k === keys[s]) {
        // the first and last rows of the window traded places
        const a = old[s]
        const b = old[oEnd--]
        const after = b.b.nextSibling
        insertRow(parent, b, a.a)
        insertRow(parent, a, after)
        next[s++] = b
        next[nEnd--] = a
      } else break
    }
    const len = nEnd - s + 1
    if (len > 0 || s <= oEnd) {
      const index = new Map<unknown, number>()
      const sources = new Int32Array(len > 0 ? len : 0).fill(-1)
      const removed: Node[] = []
      let moved = false
      let last = 0
      let reused = 0
      if (o) for (let i = s; i <= nEnd; i++) index.set(keys[i], i)
      for (let i = s; i <= oEnd; i++) {
        const row = old[i]
        const j = index.get(row.k)
        if (j === undefined || next[j]) dispose(row), span(row.a, row.b, removed)
        else (next[j] = row), (sources[j - s] = i), reused++, j < last ? (moved = true) : (last = j)
      }
      if (!reused && !s && oEnd === o - 1) {
        // nothing survives
        clearAll(parent)
        append(items, keys, 0, n - 1, next, end)
        return
      }
      removeNodes(removed)
      // create new rows in order, then place everything from the end backwards
      for (let j = 0; j < len; j++) if (sources[j] < 0) next[s + j] = create(items[s + j], keys[s + j], s + j)
      const stay = moved ? lis(sources) : []
      let k = stay.length - 1
      let after = nEnd + 1 < n ? next[nEnd + 1].a : end
      for (let j = len - 1; j >= 0; j--) {
        const row = next[s + j]
        let move = sources[j] < 0
        if (!move && moved) stay[k] === j ? k-- : (move = true)
        if (move) insertRow(parent, row, after)
        after = row.a
      }
    }
    if ((__QAT_LIST_KEY__ && key) || withIndex)
      for (let i = 0; i < n; i++) {
        const r = next[i]
        r.v?.(items[i])
        r.i?.(i)
      }
  }

  return f
}
