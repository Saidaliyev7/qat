// SPDX-License-Identifier: MIT
// unit `content` (always kept): ranges, reactive content, `insert`.
import { R } from './renderer'
import { mountScope, renderEffect } from './reactive'

/** Anything a component or block may return. Nested arrays are flattened; null/boolean render nothing. */
export type Content = Node | string | number | boolean | null | undefined | Content[] | (() => Content)

// ---------------------------------------------------------------- ranges
//
// Dynamic content lives in a range `[start, ...content, end]` of sibling nodes. Blocks build their
// range inside a DocumentFragment, so start/end are siblings from the first moment; inserting the
// fragment moves everything into place at once. Content is cleared by walking start → end.

/** @internal flatten content into nodes; a function is reactive content (see `dynamic`); fragments stay whole */
export function toNodes(v: Content, out: Node[] = []): Node[] {
  if (typeof v === 'function') out.push(dynamic(v))
  else if (Array.isArray(v)) for (const x of v) toNodes(x, out)
  // (numbers convert in the renderer (DOM bindings), not in JS. An object that is no node — a
  // Date, a record — is its text, as in a template literal: it was handed to the DOM as a node,
  // which threw, and the component it stood in was not rendered at all, D355)
  else if (v != null && typeof v !== 'boolean') out.push(typeof v === 'object' ? ((v as Node).nodeType ? v : R.text('' + v)) : R.text(v as string))
  return out
}

/** @internal insert content before `before` (in before's parent) */
export function fill(before: Node, v: Content) {
  for (const n of toNodes(v)) R.insert(before.parentNode!, n, before)
}

/** @internal the nodes from `a` to `b` inclusive (siblings) */
export function span(a: Node, b: Node | null, out: Node[] = []) {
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
    const leave = __QAT_TRANSITION__ && n.$$leave
    __QAT_TRANSITION__ && (n.$$leave = null)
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
