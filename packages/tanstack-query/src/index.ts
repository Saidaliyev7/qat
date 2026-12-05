/**
 * @qatjs/tanstack-query (Phase 11a A3, D295): TanStack Query's `QueryClient` as the cache of a load.
 * `query(fn, options)` has `load`'s shape — `loading`, `data`, `error`, `reload`, `mutate` — and
 * keeps its data in the app's `QueryClient`, shared with the code already written against it (a
 * React island, a `queryClient.invalidateQueries(…)` elsewhere, TanStack's devtools and
 * persisters). `@qatjs/load` is not touched: its own cache stays the default, and this is for an app
 * that has a QueryClient already.
 *
 * Its rules are TanStack's where the two differ: a query refetches when its key changes (not on
 * what `fn` reads); without a `key` it is the component's own (a key of its own, dropped with it).
 *
 * @example
 * // main.js, once
 * queryClient(new QueryClient())
 * // products.qx
 * const products = query(({ signal }) => api.products({ signal }), { key: ['products', page] })
 * {if (products.loading)} <Spinner /> {else} {products.data?.length} products {/if}   (in .qx, read as a load's)
 */
import { type QueryClient, type QueryKey, type QueryObserverResult, QueryObserver, notifyManager } from '@tanstack/query-core'
import { batch, effect, getOwner, inject, onCleanup, provide, signal, untrack } from '@qatjs/core'
import { type Load, type LoadContext, type LoadOptions, keyOf, pending } from '@qatjs/load'

export interface QueryOptions extends Pick<LoadOptions, 'key' | 'stale' | 'retry' | 'refetch' | 'refetchOnFocus'> {
  /** the client; by default the one `queryClient()` gave the calling component's subtree, or the app */
  client?: QueryClient
}

const Client = Symbol('qat.tanstack.client')
let app: QueryClient | undefined
// (TanStack's notifications in one qat batch: a result's fields change together)
notifyManager.setBatchNotifyFunction(batch)

/**
 * The QueryClient the queries use. In a component: its subtree's (`provide`); anywhere else: the
 * app's.
 */
export function queryClient(client: QueryClient): QueryClient {
  getOwner() ? provide(Client, client) : (app = client)
  return client
}

/** a key as TanStack's: load's structural key (signals read as values), an array kept an array */
export function toKey(key: unknown): QueryKey {
  const v = JSON.parse(keyOf(key))
  return Array.isArray(v) ? v : [v]
}

let local = 0

/** a load whose cache is the QueryClient's (`load`'s shape; see the module's comment) */
export function query<T>(fn: (ctx: LoadContext) => T | Promise<T>, options: QueryOptions = {}): Load<Awaited<T>> {
  const client = options.client ?? inject<QueryClient | undefined>(Client) ?? app
  if (!client) throw new Error('@qatjs/tanstack-query: no QueryClient — call queryClient(new QueryClient()) once, at the app’s start')
  const own = options.key === undefined && ['@qatjs/local', ++local]
  const { stale = 0, retry, refetch, refetchOnFocus } = options
  const r: any = retry
  const opts = (queryKey: QueryKey) => ({
    queryKey,
    queryFn: ({ signal }: { signal: AbortSignal }) => fn({ signal }) as Promise<Awaited<T>>,
    staleTime: stale,
    // (load's defaults: no retry, no refetch on focus)
    retry: r?.count ?? r ?? 0,
    retryDelay: (n: number) => (r?.delay ?? 300) * 2 ** n,
    refetchInterval: refetch ?? (false as const),
    refetchOnWindowFocus: !!refetchOnFocus,
    ...(own && { gcTime: 0 }),
  })
  let key: QueryKey = []
  let observer: QueryObserver<any> | undefined
  // (until the effect below has run — a component's setup reads `loading` before its effects, a
  // server render runs none — there is no observer's result: the query is then about to fetch.
  // It was `undefined`, and the read threw "reading 'fetchStatus'", D375)
  const result = signal<QueryObserverResult<Awaited<T>>>({ fetchStatus: 'fetching' } as any)
  // (a rejected mutate's error, until the next fetch or key)
  const failed = signal<unknown>(undefined)
  // (a reload: loading for the whole of it, data kept)
  const forced = signal(false)
  let stop: (() => void) | undefined
  // (the component's, not the effect's: a new key keeps the observer subscribed)
  onCleanup(() => (stop?.(), own && client.removeQueries({ queryKey: key, exact: true })))
  effect(() => {
    // (the key read here: a function, a signal, or the compiler's getter, called until a value)
    let k: unknown = options.key
    while (typeof k === 'function') k = (k as () => unknown)()
    const next = own || toKey(k)
    untrack(() => {
      key = next
      failed.set(undefined)
      if (observer) return observer.setOptions(opts(key))
      const o = (observer = new QueryObserver<any>(client, opts(key)))
      result.set(o.getOptimisticResult(client.defaultQueryOptions(opts(key))) as any)
      stop = o.subscribe((x) => result.set(x))
    })
  })
  const loading = () => {
    const x = result()
    return x.fetchStatus === 'fetching' && (x.data === undefined || forced())
  }
  // (`pending()` above counts it, as a load)
  inject<((l: () => boolean) => void) | undefined>(pending)?.(loading)
  const entry = () => client.getQueryCache().find({ queryKey: key, exact: true })
  return {
    loading,
    data: () => result().data,
    error: () => failed() ?? result().error ?? undefined,
    reload(o) {
      batch(() => {
        failed.set(undefined)
        forced.set(true)
        if (o?.clear) entry()?.setState({ data: undefined })
      })
      observer!.refetch({ cancelRefetch: true }).finally(() => forced.set(false))
    },
    mutate(update, commit) {
      const at = key
      const before = client.getQueryData<Awaited<T>>(at)
      client.setQueryData(at, update(before))
      if (!commit) return
      return Promise.resolve(typeof commit === 'function' ? commit() : commit).then(
        (v) => (v !== undefined && client.setQueryData(at, v), v),
        (x) => {
          // (the error is its key's: a key that changed meanwhile showed the old one's, D367)
          batch(() => (client.getQueryCache().find({ queryKey: at, exact: true })?.setState({ data: before }), at === key && failed.set(x)))
          throw x
        },
      )
    },
  }
}

/** mark the queries under `key` stale and refetch the live ones (TanStack's prefix match) */
export function invalidate(key: unknown, client = app): Promise<void> {
  return client!.invalidateQueries({ queryKey: toKey(key) })
}
