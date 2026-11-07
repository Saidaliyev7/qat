// SPDX-License-Identifier: MIT
/**
 * The string renderer: the core's `Renderer` over `SNode`s. It also tags the comments the runtime
 * creates, by the renderer calls that create them (DESIGN.md §1): `fragment(); comment(); comment()`
 * is a range (`[` … `]`), any other runtime comment a list row's start (`|`).
 */
import type { Renderer } from '@qatjs/core'
import { COMMENT, ELEMENT, FRAGMENT, SNode, comment, parse, setProp, text } from './dom'

/** the node the renderer created last (for the range rule) */
let last: SNode | null = null
let beforeLast: SNode | null = null
const made = <T extends SNode>(n: T): T => ((beforeLast = last), (last = n), n)

export const string: Renderer = {
  template(html, svg) {
    const f = parse(svg ? `<svg>${html}</svg>` : html)
    const c = svg ? f.firstChild! : f
    const node = c.firstChild && !c.firstChild.nextSibling ? c.firstChild : c
    if (node !== c) node.parentNode?.removeChild(node)
    else if (svg) for (const x of c.childNodes) x._svg = true
    return () => made(node.cloneNode(true)) as any
  },
  text: (v) => made(Object.assign(text('' + v), { _rt: true })) as any,
  comment() {
    const c = comment()
    // the second of two comments made right after a fragment: a range's end, the first its start
    if (last?.nodeType === COMMENT && last._k === '|' && beforeLast?.nodeType === FRAGMENT) (last._k = '['), (c._k = ']')
    else c._k = '|'
    return made(c) as any
  },
  fragment: () => made(new SNode(FRAGMENT)) as any,
  insert: (p: any, n: any, b: any) => void p.insertBefore(n, b),
  remove: (n: any) => n.remove(),
  setText: (n: any, v) => void (n.data = v),
  setAttribute: (el: any, k, v) => (v == null ? el.removeAttribute(k) : el.setAttribute(k, v)),
  setProperty: (el: any, k, v) => setProp(el, k, v),
  setClass: (el: any, k, on) => el.classList.toggle(k, on),
  setStyle: (el: any, k, v) => el.style.setProperty(k, v),
  listen: (el: any, k) => el.addEventListener(k),
  delegate: () => {},
}

/** A container element of the server document (`<div id="app">`), connected so `isConnected` holds. */
export function container(tag = 'div'): SNode {
  const el = new SNode(ELEMENT, tag)
  el._doc = true
  return el
}
