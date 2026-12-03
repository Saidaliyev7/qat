// SPDX-License-Identifier: MIT
/**
 * `load()` (main spec §6): async data owned by a component. `.qx` compiles `let r = load(fn, opts)`
 * to `createLoad(fn, opts)`; reads of `r.loading`, `r.data`, `r.error` become calls.
 *
 * Without `key` a load is local to its component. With `key` it uses a cache entry shared by every
 * load of an equal key (structural equality): the entry holds the signals, so all of them see the
 * same data, requests are deduplicated, data within `stale` ms is reused and older data is shown
 * while it revalidates, and `mutate` updates every subscriber. An entry no load uses leaves the
 * cache after `stale` ms (five minutes when there is none). The cache is per root via
 * `provide(LoadCache, createCache())` (one `inject` per load), global by default.
 */
import { type Signal, batch, effect, inject, onCleanup, provide, signal, u, untrack } from '@qatjs/core'

export interface LoadOptions {
  /**
   * cache key, read reactively: a function is called, and signals in it are read as values (in an
   * array or object too). When it changes, the load moves to the new key's entry and fetches.
   */
  key?: unknown
  /** ms during which cached data is fresh (no request); default 0 */
  stale?: number
  /** retries after a failure, with exponential backoff: a count (delay 300 ms), or `{ count, delay }` (delay × 2ⁿ) */
  retry?: number | { count: number; delay?: number }
  /** refetch every `ms` while the document is visible */
  refetch?: number
  /** refetch when the window regains focus; default false */
  refetchOnFocus?: boolean
  /** share an in-flight request between loads of the same key; default true */
  dedupe?: boolean
  /**
   * server-rendered routes (Phase 7): how the server may reuse this load's value — `'static'` (once,
   * at build), a duration such as `'5m'` (stale-while-revalidate), `'user'` (never: the server
   * renders the skeleton and the browser loads it). Default: rendered per request, never shared.
   */
  cache?: 'static' | 'user' | `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`
  /** @internal the load's place in the source, written by the compiler beside a shared `cache`: what the server's cache knows a load without a `key` by */
  at?: string
  /** `'user'`: render the `cache` value on the server, then load the user's own in the browser */
  then?: 'user'
  /** `'critical'`: the server waits for this load before sending the page; `'deferred'` (the default, written out): it streams after the page */
  stream?: 'critical' | 'deferred'
}

/**
 * How a load starts when a renderer resumes it (Phase 7): `[0, data, error]` the server's value,
 * `[1, fn]` run `fn` now, `[2]` loading (it runs as usual), `[3, data]` the server's value, then
 * load as usual (`then: 'user'`).
 */
export type Seed = [0, unknown, unknown] | [1, (ctx: LoadContext) => unknown] | [2] | [3, unknown]
let seeds: ((fn: (ctx: LoadContext) => unknown, options: LoadOptions) => Seed | undefined) | undefined
/** @internal the server renderer and `@qatjs/resume` give loads their starting state */
export const resumeLoads = (source: typeof seeds) => (seeds = source)

export interface LoadContext {
  /** aborted when the load is superseded (refetch) or its last subscriber is disposed */
  signal: AbortSignal
}

export interface Load<T> {
  /** true while there is no data yet and a request is in flight, and for the whole of a `reload()` */
  loading(): boolean
  data(): T | undefined
  error(): unknown
  /**
   * Fetch again now. `loading` is true until it settles (`pending()` counts it); the previous data
   * stays visible meanwhile, unless `{ clear: true }` clears it at the start.
   */
  reload(options?: { clear?: boolean }): void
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
  /** the `stale` of the load that subscribed last, for the request's signal (`qatStale`) */
  _stale?: number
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
// (dev, under `qatjs dev`: the page's `__qat.explain()` lists the cache; 0 B in builds)
// (its own fields are mangled in the build, so it reads them here)
if (import.meta.env?.DEV && (globalThis as any).__qat_dev)
  (globalThis as any).__qat_dev_load = () =>
    [...globalCache].map(([key, e]) => ({ key, loading: untrack(e._loading), error: untrack(e._error), data: untrack(e._data), time: e._time, stale: e._stale ?? 0, pending: !!e._pending, subscribers: e._subs.size, signals: { data: e._data, error: e._error, loading: e._loading } }))

const entry = (): Entry => ({ _data: signal(undefined), _error: signal(undefined), _loading: signal(false), _time: 0, _subs: new Set() })

/**
 * structural key: JSON with object keys sorted; a signal anywhere in it counts as its value (and is
 * tracked). A Set and a Map are their content and a BigInt its digits (D356: JSON has none of them —
 * every Set was `{}`, one key, and a BigInt threw)
 */
export const keyOf = (key: unknown): string =>
  JSON.stringify(key, (_, v) => ((v = u(v)), typeof v == 'bigint' ? { $n: v + '' } : v instanceof Set || v instanceof Map ? [...v] : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v))

/** start a request into `e` (aborting the previous one); `force`: loading even with data (reload) */
function run(e: Entry, fn: (ctx: LoadContext) => unknown, retry: LoadOptions['retry'], attempt = 0, force?: boolean) {
  e._ctrl?.abort()
  const ctrl = (e._ctrl = new AbortController())
  // (`qatjs compress --pwa`: the page's fetch passes it to the service worker, whose runtime cache
  // for this request follows it; 0 B of behavior otherwise)
  ;(ctrl.signal as any).qatStale = e._stale || 0
  // (only `fn` is tracked: the load refetches when what it reads changes)
  e._loading.set(!!force || untrack(e._data) === undefined)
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
      const r: any = retry
      // (a retry waits on this request's own signal: superseded or released meanwhile, it does not run)
      if (attempt < (r?.count ?? r ?? 0)) setTimeout(() => ctrl.signal.aborted || run(e, fn, retry, attempt + 1, force), (r?.delay ?? 300) * 2 ** attempt)
      else batch(() => (e._error.set(x), e._loading.set(false)))
    },
  )
}

export function createLoad<T>(fn: (ctx: LoadContext) => T | Promise<T>, options: LoadOptions = {}): Load<Awaited<T>> {
  const cache = inject<LoadCache>(LoadCache, globalCache)
  const { stale = 0, retry, dedupe = true, refetch, refetchOnFocus } = options
  const current = signal<Entry>(entry())
  let sub: (() => void) | null = null
  let held: Entry | null = null
  // resumed (Phase 7): the entry starts in the server's state; the effect's first run then only
  // tracks what `fn` reads (an aborted signal: a fetch makes no request) instead of fetching
  const seed: any = seeds?.(fn, options)
  let dry = seed && seed[0] < 2
  if (seed) {
    let k = options.key
    while (typeof k === 'function') k = k()
    const id = k === undefined ? null : keyOf(k)
    let e = id === null ? untrack(current) : cache.get(id)
    if (!e) cache.set(id!, (e = entry()))
    // (a shared entry another load already started keeps its state)
    if (!e._pending && untrack(e._data) === undefined && !e._time)
      seed[0] == 1 ? run(e, seed[1], retry) : seed[0] == 2 ? e._loading.set(true) : (batch(() => (e._data.set(seed[1]), e._error.set(seed[2]))), (e._time = seed[0] ? 0 : Date.now()))
    current.set(e)
  }
  const release = () => {
    if (!held) return
    held._subs.delete(sub!)
    // the last subscriber gone: an in-flight shared request is no longer wanted, nor a retry that waits
    if (!held._subs.size) {
      held._ctrl?.abort()
      held._pending = null
      // and its entry leaves the cache once nothing has used it for `stale` ms (five minutes when
      // there is none): a key per search term or per id would otherwise stay for the page's life
      // (a local load's entry is in no cache: nothing is found)
      const e = held
      // (unref: on a server — a build that prerenders — the timer never holds the process)
      // (a timer takes 2³¹ − 1 ms at most and runs at once past it: `stale: Infinity` — data that
      // never ages — left the cache the moment its load did, D356. 2e9 ms: twenty-three days)
      ;(setTimeout(() => e._subs.size || cache.forEach((x, k) => x == e && cache.delete(k)), Math.min(stale || 3e5, 2e9)) as any).unref?.()
    }
    held = null
  }
  effect(() => {
    // (a function key, a signal, or the compiler's getter around an expression key: called until a value)
    let k = options.key
    while (typeof k === 'function') k = k()
    const id = k === undefined ? null : keyOf(k)
    let e = id === null ? untrack(current) : cache.get(id)
    if (!e) cache.set(id!, (e = entry()))
    e._stale = stale
    if (e !== held) {
      release()
      held = e
      e._subs.add((sub = () => run(e!, fn, retry)))
      current.set(e)
    }
    // (the resumed run first, whatever the entry's state: a keyed load resumed while its value was
    // still streaming returned at the line below, and the dry run was spent on its next key — the
    // key changed and nothing was fetched)
    if (dry) {
      dry = 0
      if (id === null)
        try {
          ;(fn({ signal: AbortSignal.abort() }) as any)?.catch?.(() => {})
        } catch {
          // (only what it read counts)
        }
      return
    }
    if (id !== null && ((e._time && Date.now() - e._time < stale) || (dedupe && e._pending))) return
    run(e, fn, retry)
  })
  onCleanup(release)
  const again = () => run(untrack(current), fn, retry)
  if (refetch) {
    const t = setInterval(() => document.hidden || again(), refetch)
    onCleanup(() => clearInterval(t))
  }
  if (refetchOnFocus) addEventListener('focus', again), onCleanup(() => removeEventListener('focus', again))
  const loading = () => current()._loading()
  // pending(): the nearest one counts this load while it is loading
  inject<Register>(pending)?.(loading)
  return {
    loading,
    data: () => current()._data(),
    error: () => current()._error(),
    // (batched: a cleared load shows loading and no data together)
    reload: (o) =>
      batch(() => {
        const e = current()
        if (o?.clear) e._data.set(undefined)
        run(e, fn, retry, 0, true)
      }),
    mutate(update, commit) {
      const e = current()
      const before = e._data()
      const shown = e._data.set(update(before))
      if (!commit) return
      // (a commit that throws as it is called has failed like one that rejects, D356)
      return new Promise((ok) => ok(typeof commit === 'function' ? commit() : commit)).then(
        (v) => (v !== undefined && e._data.set(v), v),
        (x) => {
          // (put back only what this update showed: a later update, or a reload that arrived
          // meanwhile, is newer than `before` and stays)
          batch(() => (untrack(e._data) === shown && e._data.set(before), e._error.set(x)))
          throw x
        },
      )
    },
  }
}

type Register = (loading: () => boolean) => void

/**
 * True while any `load` in the calling component's subtree is loading: one spinner per page.
 * Call it in setup, before the loads below it are created.
 */
export function pending(): Signal<boolean> {
  const busy = signal(false)
  let count = 0
  // (the function itself is the context token) a nested pending() counts for this one like a load
  inject<Register>(pending)?.(busy)
  // a registered load counts while it is loading; the effect's cleanup gives it back (also on dispose)
  provide<Register>(pending, (l) => effect(() => l() && (busy.set(!!++count), () => busy.set(!!--count))))
  return busy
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
  e._stale ??= options.stale
  if (!(e._time && Date.now() - e._time < (options.stale ?? 0)) && !e._pending) run(e, fn, undefined)
  const ent = e
  return Promise.resolve(ent._pending).then(() => (ent._error() !== undefined ? Promise.reject(ent._error()) : ent._data()))
}
