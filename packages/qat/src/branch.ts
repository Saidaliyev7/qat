// SPDX-License-Identifier: MIT
// unit `branch`: `{if}` and `{switch}`.
import { type Content, clear, fill, range } from './content'
import { Owner, computed, mountScope, renderEffect, runWithOwner, untrack } from './reactive'

/**
 * Conditional content: `select()` returns the index of the branch to show (or -1 for none).
 * The branch is rebuilt only when the index changes. Compiled from `{if}`/`{else if}`/`{else}` and
 * `{switch}`/`{case}`/`{default}`. (`keepBranch` in `@qatjs/core/keep` keeps switched-away branches alive.)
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
