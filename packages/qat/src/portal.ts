// SPDX-License-Identifier: MIT
// `@qatjs/core/portal`: <Portal> (imported by compiled `<Portal>`; fix prompt A4).
import { type Content, dynamic, removeNodes, span } from './dom'
import { onCleanup } from './reactive'
import { R } from './renderer'

/**
 * Render `children` into `to` (a selector or an element; default `document.body`) while keeping the
 * component tree: `inject`, `{try}`, disposal and `keep` follow the owner, not the DOM. DOM events
 * bubble through the DOM tree only.
 * @example component(Portal, { to: '#modals', children: () => dialog() })
 */
export function Portal(props: { to?: string | Node; children?: () => Content }): null {
  const to = props.to
  const target = typeof to === 'string' ? document.querySelector(to)! : to || document.body
  const range = dynamic(props.children || (() => null))
  const start = range.firstChild!
  const end = range.lastChild
  R.insert(target, range, null)
  // (everything between its markers: what its content became since, too)
  onCleanup(() => removeNodes(span(start, end)))
  return null
}
