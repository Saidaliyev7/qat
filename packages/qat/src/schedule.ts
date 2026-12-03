// SPDX-License-Identifier: MIT
/**
 * Scheduling (fix prompt B8): `defer`, `transition`, `chunked`. `batch` stays synchronous (core).
 *
 * `defer(fn)` and `transition(fn)` collect the signal writes `fn` makes (readers keep seeing the old
 * values) and apply them in a background task (`scheduler.postTask` 'background', else
 * `requestIdleCallback`, else `setTimeout`). `defer` applies them in slices of ≤ 8 ms with a yield
 * between slices; `transition` applies them in one batch, so the DOM they produce is committed at
 * once, and `transition.pending` is true until it has.
 */
import { type Sig, batch, hold, onCleanup, setWriter, signal, watch as coreWatch, writeNode } from './reactive'

const task = (f: () => void) => {
  const s = (globalThis as any).scheduler
  s?.postTask ? s.postTask(f, { priority: 'background' }) : ((globalThis as any).requestIdleCallback ?? setTimeout)(f)
}

/** run `fn`, collecting its writes instead of applying them */
const collect = (fn: () => void): [Sig, unknown][] => {
  const q: [Sig, unknown][] = []
  const prev = setWriter((s, v) => (q.push([s, v]), v))
  try {
    fn()
  } finally {
    setWriter(prev)
  }
  return q
}

/** apply `q` from a background task, at most `ms` per slice (Infinity: one batch) */
const apply = (q: [Sig, unknown][], ms: number) =>
  new Promise<void>((done) => {
    const slice = () => {
      const end = performance.now() + ms
      batch(() => {
        while (q.length && performance.now() < end) writeNode(...q.shift()!)
      })
      q.length ? task(slice) : done()
    }
    task(slice)
  })

/** Low-priority writes: applied after the current work, in slices; resolves once all are applied. */
export const defer = (fn: () => void): Promise<void> => apply(collect(fn), 8)

let active = 0
const pending = signal(false)

/** Like `defer`, committed in one batch; `transition.pending` is true meanwhile. */
export const transition = Object.assign(
  (fn: () => void): Promise<void> => {
    const q = collect(fn)
    pending.set(!!++active)
    return apply(q, Infinity).finally(() => pending.set(!!--active))
  },
  { pending },
)

const grown = new WeakMap<object, ReturnType<typeof signal<number>>>()

/**
 * `{for (const r of chunked(rows, 200))}`: the first `size` items now, `size` more per background
 * task until all are shown. Keys behave as in a plain `{for}`.
 */
export function chunked<T>(list: readonly T[], size: number): readonly T[] {
  let n = grown.get(list)
  n || grown.set(list, (n = signal(Math.min(size, list.length))))
  // (each read that shows a part asks for the next: the tasks ended once the list was shown whole,
  // and rows added to it after never showed, D367)
  const v = n!()
  return v < list.length ? (task(() => n!.set(v + size)), list.slice(0, v)) : list
}

/** `watch(src, fn, { debounce, throttle })`: the compiler imports this one when options are given */
export function watch<T>(src: () => T, fn: (now: T, before: T) => void, o: { debounce?: number; throttle?: number }) {
  let t: any
  let last = 0
  onCleanup(() => clearTimeout(t))
  return coreWatch(src, (now, before) => {
    const go = () => ((last = Date.now()), fn(now, before))
    clearTimeout(t)
    const wait = o.debounce ?? o.throttle! - (Date.now() - last)
    wait > 0 ? (t = setTimeout(go, wait)) : go()
  })
}

/**
 * Build `fn`'s DOM detached, now: setup and bindings run, while its `mount` hooks and effects wait
 * for the returned commit, called once the nodes are in the document. Used by the router's
 * speculative navigation (`@qatjs/router/speculate`); dispose the owner around it to abandon it.
 * @example const [nodes, commit] = root(() => hold(() => component(Page, props))); insert(…, nodes); commit()
 */
export { hold }

