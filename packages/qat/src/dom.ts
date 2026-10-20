// SPDX-License-Identifier: MIT
import { R } from './renderer'
import {
  type Dispose,
  Owner,
  computed,
  dispose,
  catchErrors,
  getOwner,
  handleError,
  mountScope,
  onCleanup,
  renderEffect,
  root,
  runWithOwner,
  signal,
  swapOwner,
  untrack,
} from './reactive'

/** Anything a component or block may return. Nested arrays are flattened; null/boolean render nothing. */
export type Content = Node | string | number | boolean | null | undefined | Content[] | (() => Content)

/**
 * Parse `html` once (lazily) and return a cloner. Compiled from static JSX, hoisted to module scope.
 * @example const tpl = template('<tr><td> </td></tr>'); const tr = tpl()
 */
export function template(html: string, svg?: boolean): () => Node {
  let t: (() => Node) | undefined
  return () => (t ||= R.template(html, svg))()
}

// ---------------------------------------------------------------- binders

/** attribute/text string form: null/undefined/false → null, true → '' */
const str = (v: unknown) => (v == null || v === false ? null : v === true ? '' : '' + v)

/** initial "previous value" of binders: never equal to anything */
const NONE: unknown = {}

// Each binder is one render effect holding the last value; the DOM is written only on change.

/** a binder's value: the getter's result, or the plain value */
const val = (fn: unknown) => (typeof fn == 'function' ? fn() : fn)

/**
 * `fn` is a getter (one render effect holding the last value) or a value that cannot change
 * (written once, no effect). `write` reads `fn` itself, so a binder costs one closure.
 */
function bindValue(fn: unknown, write: (prev: any) => unknown): void {
  typeof fn == 'function' ? renderEffect(write, NONE) : write(NONE)
}

/**
 * Set an attribute reactively. `null`/`undefined`/`false` remove it, `true` sets it empty.
 * @example attr(a, 'href', () => url())
 */
export function attr(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setAttribute(el, name, str(v)), v))
}

/**
 * Set a DOM property reactively.
 * @example prop(input, 'value', () => name())
 */
export function prop(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setProperty(el, name, v), v))
}

/**
 * Toggle one class reactively. Compiled from `class:name={value}` (additions §5.2): a boolean
 * toggles `name`; a string sets the variant class `name-value` (replacing the previous one);
 * `null`/`undefined`/`false`/`''` set none.
 * @example toggleClass(li, 'done', () => todo.done); toggleClass(b, 'size', () => size)
 */
export function toggleClass(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v: any = val(fn)) => {
    v = v ? (typeof v == 'string' ? name + '-' + v : name) : ''
    // (prev[0]: a non-empty class name, not the initial sentinel)
    v !== prev && (prev[0] && R.setClass(el, prev, false), v && R.setClass(el, v as string, true))
    return v
  })
}

/**
 * Set one style property reactively. Compiled from `style:color={c}`.
 * @example style(div, 'color', () => color())
 */
export function style(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setStyle(el, name, str(v)), v))
}

// (contextmenu and beforeinput attach directly: D45)
const DELEGATED = /^((dbl)?click|focus(in|out)|input|key(down|up)|(mouse|pointer)(down|move|out|over|up)|touch(end|move|start))$/

/**
 * Attach an event handler. Delegatable events (click, input, keydown, …) use one document listener
 * unless `options` (capture/passive) are given; other events attach directly. Modifiers
 * (`|prevent |stop |self |once`) are compiled into `fn`; `|capture |passive` become `options`.
 * Compiled from `on:click={fn}`.
 * @example on(button, 'click', () => count.update(n => n + 1))
 */
export function on(el: Element, name: string, fn: (e: any) => void, options?: AddEventListenerOptions): void {
  if (DELEGATED.test(name) && !options) {
    ;(el as any)['$$' + name] = fn
    R.delegate(name)
  } else
    R.listen(
      el,
      name,
      // a throw or an async handler's rejection goes to onError, as for delegated events
      function (this: any, e: Event) {
        try {
          ;(fn.call(this, e) as any)?.catch?.((x: unknown) => handleError(x, null))
        } catch (x) {
          handleError(x, null)
        }
      },
      options,
    )
}

// ---------------------------------------------------------------- ranges
//
// Dynamic content lives in a range `[start, ...content, end]` of sibling nodes. Blocks build their
// range inside a DocumentFragment, so start/end are siblings from the first moment; inserting the
// fragment moves everything into place at once. Content is cleared by walking start → end.

/** @internal flatten content into nodes; a function is reactive content (see `dynamic`); fragments stay whole */
export function toNodes(v: Content, out: Node[] = []): Node[] {
  if (typeof v === 'function') out.push(dynamic(v))
  else if (Array.isArray(v)) for (const x of v) toNodes(x, out)
  else if (v != null && typeof v !== 'boolean') out.push(typeof v === 'object' ? v : R.text(v as string)) // numbers convert in the renderer (DOM bindings), not in JS
  return out
}

/** @internal insert content before `before` (in before's parent) */
export function fill(before: Node, v: Content) {
  for (const n of toNodes(v)) R.insert(before.parentNode!, n, before)
}

/** @internal the nodes from `a` to `b` inclusive (siblings) */
function span(a: Node, b: Node | null, out: Node[] = []) {
  for (let n: Node | null = a; n; n = n.nextSibling) if ((out.push(n), n === b)) break
  return out
}

/** @internal the nodes strictly between `start` and `end` */
export const between = (start: Node, end: Node) => (start.nextSibling === end ? [] : span(start.nextSibling!, end.previousSibling))

/** @internal remove the nodes strictly between `start` and `end` */
export function clear(start: Node, end: Node) {
  removeNodes(between(start, end))
}

/** @internal remove nodes, letting `transition` leave animations delay removal */
export function removeNodes(nodes: Node[]) {
  for (const n of nodes as any[]) {
    const leave = n.$$leave
    n.$$leave = null
    leave ? leave(() => R.remove(n)) : R.remove(n)
  }
}

/** @internal a fresh range inside its own fragment */
export function range(): [start: Node, end: Node, frag: Node] {
  const f = R.fragment()
  // comments, not empty text: empty text nodes inside table sections cost Chrome style/layout work
  // on every update (DECISIONS: D10)
  const s = R.comment()
  const e = R.comment()
  R.insert(f, s, null)
  R.insert(f, e, null)
  return [s, e, f]
}

function bind(start: Node, end: Node, fn: () => Content) {
  renderEffect(() =>
    mountScope(() => {
      const v = fn()
      const t = start.nextSibling!
      if ((typeof v === 'string' || typeof v === 'number') && t.nodeType === 3 && t.nextSibling === end)
        return (t as Text).data !== '' + v && R.setText(t, '' + v)
      clear(start, end)
      fill(end, v)
    }),
  )
}

/**
 * Insert content into `parent`: before `marker` (a placeholder from the template), or — without a
 * marker — as the parent's whole content. A function is reactive content: text updates in place,
 * anything else replaces the previous nodes (no diffing). Compiled from `{expr}` children.
 * @example insert(h1, () => title()); insert(p, () => name(), placeholder)
 */
export function insert(parent: Node, value: Content, marker?: Node | null): void {
  if (marker) return fill(marker, value)
  if (typeof value !== 'function') return void toNodes(value).forEach((n) => R.insert(parent, n, null))
  renderEffect(() =>
    mountScope(() => {
      const v = value()
      const t = parent.firstChild!
      if ((typeof v === 'string' || typeof v === 'number') && t && !t.nextSibling && t.nodeType === 3)
        return (t as Text).data !== '' + v && R.setText(t, '' + v)
      t && removeNodes(span(t, null))
      for (const n of toNodes(v)) R.insert(parent, n, null)
    }),
  )
}

/**
 * Reactive content without a parent element (component roots, block children). Returns a
 * fragment holding the range. Compiled from a top-level `{expr}`.
 * @example return [h1, dynamic(() => name())]
 */
export function dynamic(fn: () => Content): Node {
  const [s, e, f] = range()
  bind(s, e, fn)
  return f
}

// ---------------------------------------------------------------- blocks

/**
 * Conditional content: `select()` returns the index of the branch to show (or -1 for none).
 * The branch is rebuilt only when the index changes. Compiled from `{if}`/`{else if}`/`{else}` and
 * `{switch}`/`{case}`/`{default}`. (`keepBranch` in `qat/keep` keeps switched-away branches alive.)
 * @example branch(() => (user() ? 0 : 1), [() => profile(), () => login()])
 */
export function branch(select: () => number, branches: (() => Content)[]): Node {
  const [s, e, f] = range()
  const index = computed(select)
  renderEffect(() => {
    const fn = branches[index()]
    untrack(() =>
      mountScope(() => {
        clear(s, e)
        // owned by this effect: disposed when the index changes
        fn && runWithOwner(new Owner(), () => fill(e, fn()))
      }),
    )
  })
  return f
}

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
 * `map` receives the item itself; with `key` it receives an accessor that updates when a new item
 * with the same key arrives. `map`'s second parameter (if declared) is a reactive index accessor.
 * Reconciliation: common prefix/suffix and end swaps, then longest increasing subsequence for
 * minimal moves. Compiled from `{for (const item of items)}…{/for}`.
 * @example list(() => rows(), (row) => Row(row), (row) => row.id)
 */
export function list<T>(
  each: () => readonly T[] | null | undefined,
  map: (item: any, index: () => number) => Content,
  key?: (item: T) => unknown,
): Node {
  const [start, end, f] = range()
  const withIndex = map.length > 1
  let rows: Row[] = []
  onCleanup(() => rows.forEach(dispose))

  function create(item: T, k: unknown, idx: number): Row {
    const row = new Row(k)
    const prev = swapOwner(row)
    try {
      let arg: unknown = item
      let index: any
      if (key) {
        const s = signal<unknown>(item)
        row.v = s.set
        arg = s
      }
      if (withIndex) {
        const s = signal(idx)
        row.i = s.set
        index = s
      }
      const r = map(arg, index) as any
      if (r && r.nodeType && r.nodeType !== 11) row.a = row.b = r
      else {
        // multi-node row: a marker start, all nodes in a fragment so they are siblings
        const frag = R.fragment()
        R.insert(frag, (row.a = R.comment()), null)
        for (const x of toNodes(r)) R.insert(frag, x, null)
        row.b = frag.lastChild!
      }
    } finally {
      swapOwner(prev)
    }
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
    const vals = Array.from(each() || [])
    const keys = key ? vals.map((v) => key(v)) : vals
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
    if (key || withIndex)
      for (let i = 0; i < n; i++) {
        const r = next[i]
        r.v && r.v(items[i])
        r.i && r.i(i)
      }
  }

  return f
}

/** Longest increasing subsequence over `a` (ignoring -1); returns positions in `a`. */
function lis(a: Int32Array): number[] {
  const p = new Int32Array(a.length)
  const r: number[] = []
  for (let i = 0; i < a.length; i++) {
    const v = a[i]
    if (v < 0) continue
    let lo = 0
    let hi = r.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      a[r[m]] < v ? (lo = m + 1) : (hi = m)
    }
    p[i] = lo ? r[lo - 1] : -1
    r[lo] = i
  }
  for (let k = r.length, i = r[k - 1]; k--; i = p[i]) r[k] = i
  return r
}

// ---------------------------------------------------------------- render

/**
 * Mount `fn`'s content into `container` (appended). Mount hooks run synchronously after insertion.
 * @example const unmount = render(() => component(App, {}), document.body)
 */
export function render(fn: () => Content, container: Node, options?: { onError?: (e: unknown) => void }): Dispose {
  return root((d) => {
    const [s, e, f] = range()
    const o = getOwner()!
    options?.onError && catchErrors(o, options.onError)
    try {
      mountScope(() => {
        fill(e, fn())
        R.insert(container, f, null)
      })
    } catch (x) {
      handleError(x, o)
    }
    return () => {
      d()
      removeNodes(span(s, e))
    }
  })
}
