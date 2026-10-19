// `qat/boundary`: error boundaries (imported by compiled `{try}…{catch (err)}…{/try}`).
import { type Content, clear, fill, range, toNodes } from './dom'
import { type Owner, dispose, getOwner, mountScope, onCleanup, onError, root, runWithOwner, signal, untrack } from './reactive'

/**
 * Error boundary. Errors thrown while creating `tryFn`'s content, or later by effects inside it,
 * replace it with `catchFn(error)` (a signal accessor). Compiled from `{try}…{catch (err)}…{/try}`.
 * @example tryCatch(() => Chart(), (err) => ['Failed: ', dynamic(() => err().message)])
 */
export function tryCatch(tryFn: () => Content, catchFn: (err: () => any) => Content): Node {
  const [s, e, f] = range()
  const err = signal<unknown>(undefined)
  const owner = getOwner()
  let current: Owner | null = null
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
    const first = untrack(err) === undefined
    err.set(x)
    first && show(() => catchFn(err))
  }
  untrack(() =>
    show((o) => {
      onError(o, fail)
      try {
        return toNodes(tryFn())
      } catch (x) {
        fail(x)
      }
    }),
  )
  return f
}
