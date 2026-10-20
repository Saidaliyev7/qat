// SPDX-License-Identifier: MIT
// unit `selector`: O(1) selection for many rows against one value.
import { Listener, Sig, link, onCleanup, renderEffect, writeNode } from './reactive'

/**
 * O(1) selection: `is(key)` is true only for the key equal to `src()`; changing `src` re-runs only
 * the observers of the old and the new key.
 * @example const isSelected = selector(selected); attr(tr, 'class', () => isSelected(id) ? 'on' : '')
 */
export function selector<K>(src: () => K): (key: K) => boolean {
  const nodes = new Map<K, Sig<boolean>>()
  const cur = renderEffect<K>((prev) => {
    const next = src()
    if (!Object.is(prev, next)) {
      const a = nodes.get(prev)
      const b = nodes.get(next)
      a && writeNode(a, false)
      b && writeNode(b, true)
    }
    return next
  })
  return (key) => {
    let n = nodes.get(key)
    if (!n) nodes.set(key, (n = new Sig(Object.is(key, cur._value))))
    if (Listener) {
      const node = n
      onCleanup(() => node._obs!.length || nodes.delete(key))
      link(node)
    }
    return n._value
  }
}
