// virtual() (qat/ui, Phase 11a A1, D293): a window over a large list — only the items in view, plus
// `overscan` on each side, have nodes, and the nodes are a pool, recycled as the list scrolls.
//
//   const v = virtual(rows, { size: 32 })          // fixed size: exact
//   const v = virtual(rows, { size: 48, measure: true })   // measured: an estimate, then each drawn item's own
//   mount(() => v.attach(scroller))
//   <div ref={scroller} class="list" style:height="480px">
//     <div style:height={v.total + 'px'} style:position="relative">
//       {for (const row of v)} <div class="row">{row.name}</div> {/for}
//     </div>
//   </div>
//
// `{for (const [i, row] of entries(v))}` gives the item's index too (`aria-rowindex={i + 1}` in a
// grid, `aria-posinset={i + 1}` in a list: the row says where it is in the whole).
// `{for}` over a virtual is the compiler's: each pool slot is a row, its item an accessor, so a slot
// given a new item rewrites only the bindings whose values changed (and 10a's selector applies to
// `sel === row.id`). A slot's index and item are computeds of the window: scrolling by a row changes
// one slot — no array, no allocation, no reconciliation. The window's first `initial` items are what
// a server renders (with the total size): resume claims them, the rest virtualizes in the browser.
// Measured sizes: a ResizeObserver per drawn item, a Fenwick tree of the differences from the
// estimate (O(log n) to update and to find), and scroll anchoring — an item above the view that
// grows moves the scroll offset with it, so the view never jumps. A `keep` page coming back: the
// offset and the measured sizes are kept here, and the offset is written back when the scroller is
// laid out again. `axis: 'x'` is the horizontal variant; a grid is a virtual of rows and one of
// columns on the same scroller.
import { type Signal, computed, list, onCleanup, signal, style, untrack } from 'qat'

export interface VirtualOptions {
  /** an item's size in px: exact, or (with `measure`) the estimate before it is drawn */
  size: number
  /** items drawn beyond the view on each side (default 4) */
  overscan?: number
  axis?: 'x' | 'y'
  /** measure each drawn item: sizes vary */
  measure?: boolean
  /** the view's size (px) before the scroller is measured — what a server renders; without it, `initial` items */
  view?: number
  /** items drawn before the scroller's size is known, without `view` (default 20) */
  initial?: number
}

interface Slot {
  index: Signal<number>
  item: Signal<any>
  node?: HTMLElement
}

/** (iterated only by the compiler's `{for}`, which takes `list`: it is declared iterable for the type checker) */
export interface Virtual<T> extends Iterable<T> {
  /** the size of them all, px */
  readonly total: number
  /** the window: the first item drawn, and the one after the last */
  readonly first: number
  readonly last: number
  /** follow a scroller's offset and size; returns the detach */
  attach(el: HTMLElement): () => void
  /** an item's offset, px */
  offset(i: number): number
  /** scroll item `i` into view (to the nearest edge); its row is then drawn, to focus */
  scrollTo(i: number): void
  /** (the compiler's `{for}`) */
  list(map: (item: () => T, index: () => number) => Node): Node
}

export function virtual<T>(items: T[] | (() => T[]), o: VirtualOptions): Virtual<T> {
  const all = computed(() => (typeof items === 'function' ? (items as () => T[])() : items) ?? [])
  const x = o.axis === 'x'
  const over = o.overscan ?? 4
  const est = o.size
  const K = x ? 'scrollLeft' : 'scrollTop'
  const W = x ? 'clientWidth' : 'clientHeight'
  const top = signal(0)
  const view = signal(o.view ?? 0)
  // (measured: each index's difference from the estimate, a Fenwick tree; `ver` moves when one changes)
  const ver = signal(0)
  let tree = new Float64Array(1)
  let seen = new Float64Array(0)
  let el: HTMLElement | null = null
  const n = () => all().length
  const sized = computed(() => (o.measure && ((tree = new Float64Array(n() + 1)), (seen = new Float64Array(n()))), n()))
  const diff = (i: number) => {
    let s = 0
    for (; i > 0; i -= i & -i) s += tree[i]
    return s
  }
  const offset = (i: number) => (o.measure ? (sized(), ver(), i * est + diff(i)) : i * est)
  /** the item at `px` */
  const at = (px: number) => {
    if (!o.measure) return Math.floor(px / est)
    let lo = 0
    let hi = n()
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1
      offset(m) <= px ? (lo = m) : (hi = m - 1)
    }
    return lo
  }
  const first = computed(() => Math.max(0, at(top()) - over))
  const last = computed(() => Math.min(n(), view() ? at(top() + view() - 1) + 1 + over : first() + (o.initial ?? 20)))
  // the pool: grows to the largest window, never shrinks (its nodes are kept). A slot's index and
  // item are signals the window writes when they change — a write of the same value notifies
  // nothing, so scrolling by a row reruns only the slots it recycles, not every row's bindings. The
  // ring is the pool's size (item i is slot i mod pool), fixed while the window's own size moves by
  // a row as the offset crosses rows: no slot is remapped but the ones that enter and leave.
  const slots: Slot[] = []
  const sync = computed(() => {
    const f = first()
    const l = last()
    const a = all()
    while (slots.length < l - f) slots.push({ index: signal(-1), item: signal(undefined) })
    const p = slots.length
    for (let s = 0; s < p; s++) {
      let i = f + ((((s - f) % p) + p) % p)
      if (i >= l) i = -1
      // (a slot out of the window keeps its last item: hidden, its bindings still read a row)
      i < 0 || slots[s].item.set(a[i])
      slots[s].index.set(i)
    }
    return slots.length
  })
  // (the list sees a new array only when the pool grows: a scroll does not reconcile it)
  let drawn: Slot[] = []
  const pool = computed(() => (sync() !== drawn.length && (drawn = slots.slice()), drawn))
  const ro =
    o.measure && typeof ResizeObserver == 'function'
      ? new ResizeObserver((entries) => {
          for (const e of entries) {
            const slot = slots.find((s) => s.node === e.target)
            const i = slot ? untrack(slot.index) : -1
            if (i < 0) continue
            const box = e.borderBoxSize[0]
            const d = box[x ? 'inlineSize' : 'blockSize'] - est - seen[i]
            if (!d) continue
            seen[i] += d
            for (let j = i + 1; j < tree.length; j += j & -j) tree[j] += d
            // (anchoring: an item above the view grew or shrank — the view moves with it)
            if (el && untrack(() => offset(i)) < untrack(top)) top.set((el[K] += d))
            ver.set(untrack(ver) + 1)
          }
        })
      : null
  onCleanup(() => ro?.disconnect())
  const place = (s: Slot, node: any) => {
    s.node = node
    style(node, 'position', 'absolute')
    style(node, 'inset', x ? '0 auto 0 0' : '0 0 auto')
    ro?.observe(node)
    // (bindings of the slot's index and of the measured sizes: other slots never rerun)
    style(node, 'display', () => s.index() < 0 && 'none')
    style(node, 'transform', () => `translate${x ? 'X' : 'Y'}(${s.index() < 0 ? 0 : offset(s.index())}px)`)
    return node
  }
  const v = {
    get total() {
      return offset(n())
    },
    get first() {
      return first()
    },
    get last() {
      return last()
    },
    offset,
    attach(e) {
      el = e
      e.style.overflowAnchor = 'none'
      const scroll = () => top.set(e[K])
      e.addEventListener('scroll', scroll, { passive: true })
      const fit = new ResizeObserver(() => {
        view.set(e[W] || untrack(view))
        // (shown again — a kept page: its offset comes back, the sizes were never lost)
        if (e[K] !== untrack(top)) e[K] = untrack(top)
      })
      fit.observe(e)
      const detach = () => (e.removeEventListener('scroll', scroll), fit.disconnect())
      onCleanup(detach)
      return detach
    },
    scrollTo(i) {
      const a = offset(i)
      const t = untrack(top)
      const b = offset(i + 1) - untrack(view)
      top.set(a < t ? a : b > t ? b : t)
      el && (el[K] = untrack(top))
    },
    list: (map) =>
      list(
        pool,
        (a: () => Slot) => place(a(), map(a().item as () => T, a().index)),
        (s) => s,
      ),
  } as Virtual<T>
  return v
}
