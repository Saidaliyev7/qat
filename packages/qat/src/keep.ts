// SPDX-License-Identifier: MIT
// `@qatjs/core/keep`: branches that survive being switched away (router `keep`, tabs).
import { type Content, between, clear, fill, range } from './dom'
import { type Owner, computed, dispose, getOwner, mountScope, onCleanup, renderEffect, root, untrack } from './reactive'
import { R } from './renderer'

/**
 * Like `branch`, but a switched-away branch stays alive: its owner (state, effects), its DOM (parked
 * in a fragment, so form values survive) and the scroll position of its top-level nodes come back
 * when it is shown again. All kept branches are disposed with the block. Used by the router's
 * `keep` and by tab components.
 * @example keepBranch(() => tab(), [() => inbox(), () => settings()])
 */
export function keepBranch(select: () => number, branches: (() => Content)[]): Node {
  const [s, e, f] = range()
  const index = computed(select)
  const cache: [Owner, Node, [any, number][]][] = []
  let current: Owner | null = null
  let shown = -1
  onCleanup(() => {
    cache.forEach((k) => dispose(k[0]))
    current && dispose(current)
  })
  renderEffect(() => {
    const i = index()
    i !== shown &&
      untrack(() =>
        mountScope(() => {
          if (current) {
            const nodes = between(s, e)
            const frag = R.fragment()
            cache[shown] = [current, frag, nodes.map((n: any) => [n, n.scrollTop])]
            for (const n of nodes) R.insert(frag, n, null)
          } else clear(s, e)
          shown = i
          current = null
          const k = cache[i]
          const fn = branches[i]
          if (k) {
            delete cache[i]
            current = k[0]
            fill(e, k[1])
            for (const [n, top] of k[2]) n.scrollTop = top
          } else if (fn) root(() => ((current = getOwner()), fill(e, fn())))
        }),
      )
  })
  return f
}
