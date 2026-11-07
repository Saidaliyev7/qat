// SPDX-License-Identifier: MIT
// `@qatjs/core/boundary`: error boundaries (imported by compiled `{try}…{catch (err, retry)}…{/try}`).
import { type Content, clear, fill, range, toNodes } from './dom'
import { type Owner, catchErrors, dispose, getOwner, handleError, mountScope, onCleanup, root, runWithOwner, signal, untrack } from './reactive'

/**
 * Error boundary (fix prompt A9). Errors thrown while creating `tryFn`'s content, or later by its
 * effects, watches, mount hooks and derived values, replace it with `catchFn(err, retry)`. `err` is an
 * accessor; `retry()` disposes the content and builds `tryFn` again. An error thrown while building
 * the catch content goes to the next boundary out. Event-handler errors are not caught here (they go
 * to `onError`). Compiled from `{try}…{catch (err, retry)}…{/try}`.
 * @example tryCatch(() => Chart(), (err, retry) => ['Failed: ', dynamic(() => err().message)])
 */
export function tryCatch(tryFn: () => Content, catchFn: (err: () => any, retry: () => void) => Content): Node {
  const [s, e, f] = range()
  const err = signal<unknown>(undefined as unknown)
  const owner = getOwner()
  let current: Owner | null = null
  let failed = false
  onCleanup(() => current && dispose(current))
  const show = (fn: (o: Owner) => Content) => {
    current && dispose(current)
    clear(s, e)
    mountScope(() =>
      runWithOwner(owner, () =>
        root(() => {
          const o = (current = getOwner()!)
          const v = fn(o)
          // a nested failure may already have swapped in the catch branch
          current === o && fill(e, v)
        }),
      ),
    )
  }
  const fail = (x: unknown) => {
    err.set(x)
    if (failed) return
    failed = true
    try {
      show(() => catchFn(err, retry))
    } catch (y) {
      handleError(y, owner)
    }
  }
  const attempt = (o: Owner) => {
    catchErrors(o, fail)
    try {
      return toNodes(tryFn())
    } catch (x) {
      fail(x)
    }
  }
  const retry = () => {
    failed = false
    show(attempt)
    failed || err.set(undefined)
  }
  untrack(() => show(attempt))
  return f
}
