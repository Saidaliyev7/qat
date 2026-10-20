// SPDX-License-Identifier: MIT
// unit `render` (always kept): mounting an app.
import { type Content, fill, range, removeNodes, span } from './content'
import { type Dispose, catchErrors, getOwner, handleError, mountScope, root } from './reactive'
import { R } from './renderer'

/**
 * Mount `fn`'s content into `container` (appended). Mount hooks run synchronously after insertion.
 * @example const unmount = render(() => component(App, {}), document.body)
 */
export function render(fn: () => Content, container: Node, options?: { onError?: (e: unknown) => void }): Dispose {
  return root((d) => {
    const [s, e, f] = range()
    const o = getOwner()!
    __QAT_BOUNDARY__ && options?.onError && catchErrors(o, options.onError)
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
