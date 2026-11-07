// SPDX-License-Identifier: MIT
// `@qatjs/core/dynamic`: <Dynamic> (imported by compiled `<Dynamic>`; fix prompt A5).
import { type Content, dynamic, insert } from './dom'
import { component, untrack } from './reactive'
import { R } from './renderer'

/**
 * Render a component or tag that may change: `component={X}` or `tag="h2"`. When it changes, the
 * previous instance is disposed and the next one created; props are forwarded lazily.
 * @example component(Dynamic, { get component() { return view() }, get title() { return t() } })
 */
export function Dynamic(props: { component?: ((p: any) => Content) | string | null; tag?: string; children?: () => Content }): Node {
  return dynamic(() => {
    const c = props.component ?? props.tag
    return untrack(() => {
      if (typeof c !== 'string') return c ? component(c, props) : null
      const el = R.template(`<${c}></${c}>`)()
      if (props.children) insert(el, props.children)
      return el
    })
  })
}
