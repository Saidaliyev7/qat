// SPDX-License-Identifier: MIT
/**
 * Every DOM mutation the runtime performs goes through the active renderer, so a string/SSR
 * renderer can be swapped in without changing compiled output. Nodes must be DOM-shaped:
 * `firstChild`, `nextSibling`, `parentNode` are read directly by compiled code and the runtime.
 */
export interface Renderer {
  /** Parse `html` once; return a function that clones it (single root → that node, else a fragment). SVG templates have one root. */
  template(html: string, svg?: boolean): () => Node
  /** a text node; `value` may be a number (convert it the way `String()` does) */
  text(value: string | number): Node
  /** An empty comment, used as a range marker. */
  comment(): Node
  fragment(): Node
  insert(parent: Node, node: Node, before: Node | null): void
  remove(node: Node): void
  setText(node: Node, value: string): void
  setAttribute(el: Element, name: string, value: string | null): void
  setProperty(el: Element, name: string, value: unknown): void
  setClass(el: Element, name: string, on: boolean): void
  setStyle(el: Element, name: string, value: string | null): void
  /** Attach a non-delegated listener. */
  listen(el: Element, name: string, fn: (e: Event) => void, options?: AddEventListenerOptions): void
  /** Ensure the single root listener for a delegated event type exists. */
  delegate(name: string): void
}

import { handleError } from './reactive'

const delegated = new Set<string>()

/** @internal call an event handler; a throw or an async handler's rejection goes to onError (never an unhandled rejection) */
export function handle(h: (e: Event) => unknown, self: unknown, e: Event) {
  try {
    ;(h.call(self, e) as any)?.catch?.((x: unknown) => handleError(x, null))
  } catch (x) {
    handleError(x, null)
  }
}

/** The one document listener per delegated event type: walks the composed path calling `$$type` handlers. */
function dispatch(e: Event) {
  let node: any
  Object.defineProperty(e, 'currentTarget', { configurable: true, get: () => node })
  for (node of e.composedPath()) {
    const h = node['$$' + e.type]
    if (h && !node.disabled) {
      handle(h, node, e)
      if (e.cancelBubble) break
    }
  }
}

/**
 * The default renderer: real DOM. In a trimmed core (`qatjs compress`) the methods of units the app
 * does not use are left out (`__QAT_*__` flags; the full core has them all).
 */
export const dom: Renderer = {
  template(html, svg) {
    const t = document.createElement('template')
    t.innerHTML = __QAT_SVG__ && svg ? `<svg>${html}</svg>` : html
    const c = __QAT_SVG__ && svg ? t.content.firstChild! : t.content
    const node = c.childNodes.length === 1 ? c.firstChild! : c
    return () => node.cloneNode(true)
  },
  text: (v) => document.createTextNode(v as string), // numbers are converted by the DOM bindings
  comment: () => document.createComment(''),
  fragment: () => document.createDocumentFragment(),
  insert: (p, n, b) => p.insertBefore(n, b),
  remove: (n) => (n as ChildNode).remove(),
  setText: (n, v) => ((n as Text).data = v),
  setAttribute: __QAT_ATTR__ ? (el, k, v) => (v == null ? el.removeAttribute(k) : el.setAttribute(k, v)) : (undefined as never),
  setProperty: __QAT_PROP__ || __QAT_LIST__ ? (el, k, v) => ((el as any)[k] = v) : (undefined as never),
  setClass: __QAT_CLASS__ ? (el, k, on) => el.classList.toggle(k, on) : (undefined as never),
  setStyle: __QAT_STYLE__ ? (el, k, v) => (el as HTMLElement).style[v == null ? 'removeProperty' : 'setProperty'](k, v!) : (undefined as never),
  listen: __QAT_LISTEN__ ? (el, k, fn, o) => el.addEventListener(k, fn, o) : (undefined as never),
  delegate: __QAT_DELEGATE__ ? (k) => delegated.has(k) || (delegated.add(k), document.addEventListener(k, dispatch)) : (undefined as never),
}

/** @internal the active renderer */
export let R: Renderer = dom

/**
 * Swap the renderer (e.g. for string rendering). Call it before any template is cloned.
 * @example setRenderer(myStringRenderer)
 */
export function setRenderer(r: Renderer): void {
  R = r
}
