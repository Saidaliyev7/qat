/**
 * `load()` (main spec §6): async data owned by a component. `.qx` compiles `let r = load(fn, opts)`
 * to `createLoad(fn, opts)`; reads of `r.loading`, `r.data`, `r.error` become calls.
 *
 * Without `key` a load is local to its component. With `key` it uses a cache entry shared by every
 * load of an equal key (structural equality): the entry holds the signals, so all of them see the
 * same data, requests are deduplicated, data within `stale` ms is reused and older data is shown
 * while it revalidates, and `mutate` updates every subscriber. The cache is per root via
 * `provide(LoadCache, createCache())` (one `inject` per load), global by default.
 */
import { type Signal, batch, effect, inject, onCleanup, signal, untrack } from 'qat'

export interface LoadOptions {
  /** cache key; a function is read reactively (the load refetches when it changes) */
  key?: unknown
  /** ms during which cached data is fresh (no request); default 0 */
  stale?: number
  /** retries after a failure (backoff 300 ms × 2ⁿ); default 0 */
  retry?: number
  /** share an in-flight request between loads of the same key; default true */
  dedupe?: boolean
}

export interface LoadContext {
  /** aborted when the load is superseded (refetch) or its last subscriber is disposed */
  signal: AbortSignal
}

export interface Load<T> {
  /** true while there is no data yet and a request is in flight */
  loading(): boolean
  data(): T | undefined
  error(): unknown
  /** fetch again now */
  reload(): void
  /**
   * Optimistic update: `fn(data)` shows at once. With `commit`, a rejection rolls back to the
   * previous data (and sets `error`); a resolved value other than `undefined` becomes the data.
   */
  mutate(fn: (data: T | undefined) => T, commit?: Promise<unknown> | (() => Promise<unknown>)): Promise<unknown> | undefined
}

/** one cached result: shared by every load of the same key */
interface Entry {
  _data: Signal<any>
  _error: Signal<unknown>
  _loading: Signal<boolean>
  /** when the data arrived (0: never / invalidated) */
  _time: number
  _pending?: Promise<unknown> | null
  _ctrl?: AbortController | null
  /** live subscribers' reloaders */
  _subs: Set<() => void>
}

export type LoadCache = Map<string, Entry>
/** token for a per-root cache: `provide(LoadCache, createCache())` */
export const LoadCache = Symbol('qat.load.cache')
export const createCache = (): LoadCache => new Map()
const globalCache = createCache()

const entry = (): Entry => ({ _data: signal(undefined), _error: signal(undefined), _loading: signal(false), _time: 0, _subs: new Set() })

/** structural key: JSON with object keys sorted */
export const keyOf = (key: unknown): string =>
  JSON.stringify(key, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v))

/** start a request into `e` (aborting the previous one) */
function run(e: Entry, fn: (ctx: LoadContext) => unknown, retry: number, attempt = 0) {
  e._ctrl?.abort()
  const ctrl = (e._ctrl = new AbortController())
  // (only `fn` is tracked: the load refetches when what it reads changes)
  e._loading.set(untrack(e._data) === undefined)
  let p: Promise<unknown>
  try {
    p = Promise.resolve(fn({ signal: ctrl.signal }))
  } catch (x) {
    p = Promise.reject(x)
  }
  e._pending = p.then(
    (v) => {
      if (ctrl.signal.aborted) return
      e._time = Date.now()
      e._pending = null
      batch(() => (e._data.set(v), e._error.set(undefined), e._loading.set(false)))
    },
    (x) => {
      if (ctrl.signal.aborted) return
      e._pending = null
      if (attempt < retry) setTimeout(() => run(e, fn, retry, attempt + 1), 300 * 2 ** attempt)
      else batch(() => (e._error.set(x), e._loading.set(false)))
    },
  )
}

export function createLoad<T>(fn: (ctx: LoadContext) => T | Promise<T>, options: LoadOptions = {}): Load<Awaited<T>> {
  const cache = inject<LoadCache>(LoadCache, globalCache)
  const { stale = 0, retry = 0, dedupe = true } = options
  const current = signal<Entry>(entry())
  let sub: (() => void) | null = null
  let held: Entry | null = null
  const release = () => {
    if (!held) return
    held._subs.delete(sub!)
    // the last subscriber gone: an in-flight shared request is no longer wanted
    if (!held._subs.size && held._pending) (held._ctrl?.abort(), (held._pending = null))
    held = null
  }
  effect(() => {
    const k = typeof options.key === 'function' ? (options.key as () => unknown)() : options.key
    const id = k === undefined ? null : keyOf(k)
    let e = id === null ? untrack(current) : cache.get(id)
    if (!e) cache.set(id!, (e = entry()))
    if (e !== held) {
      release()
      held = e
      e._subs.add((sub = () => run(e!, fn, retry)))
      current.set(e)
    }
    if (id !== null && ((e._time && Date.now() - e._time < stale) || (dedupe && e._pending))) return
    run(e, fn, retry)
  })
  onCleanup(release)
  return {
    loading: () => current()._loading(),
    data: () => current()._data(),
    error: () => current()._error(),
    reload: () => run(current(), fn, retry),
    mutate(update, commit) {
      const e = current()
      const before = e._data()
      e._data.set(update(before))
      if (!commit) return
      return Promise.resolve(typeof commit === 'function' ? commit() : commit).then(
        (v) => (v !== undefined && e._data.set(v), v),
        (x) => {
          batch(() => (e._data.set(before), e._error.set(x)))
          throw x
        },
      )
    },
  }
}

/** mark `key`'s cached data stale and refetch it for every live load of it (all keys: no argument) */
export function invalidate(key?: unknown, cache: LoadCache = globalCache) {
  for (const [id, e] of cache)
    if (key === undefined || id === keyOf(key)) {
      e._time = 0
      for (const reload of e._subs) reload()
    }
}

/** fill the cache for `key` ahead of use (route loads, hover prefetch); resolves with the data */
export function prefetch<T>(key: unknown, fn: (ctx: LoadContext) => T | Promise<T>, options: { stale?: number; cache?: LoadCache } = {}): Promise<T> {
  const cache = options.cache ?? globalCache
  const id = keyOf(key)
  let e = cache.get(id)
  if (!e) cache.set(id, (e = entry()))
  if (!(e._time && Date.now() - e._time < (options.stale ?? 0)) && !e._pending) run(e, fn, 0)
  const ent = e
  return Promise.resolve(ent._pending).then(() => (ent._error() !== undefined ? Promise.reject(ent._error()) : ent._data()))
}
