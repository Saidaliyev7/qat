// SPDX-License-Identifier: MIT
/**
 * The per-signal cache (DESIGN.md §3): a load's value kept by its `cache` policy — `'static'`
 * forever (filled at build), a duration fresh for that long and then served stale while one
 * request revalidates it, `'user'` never. The value is what is cached: the pass is deterministic
 * given its values, so the fragment bound to the load renders identically from it.
 */

export interface CacheEntry {
  data: unknown
  /** when it was stored (Date.now()) */
  time: number
  /** its lifetime (Infinity: 'static') */
  life: number
  /** a revalidation in flight */
  reval?: Promise<unknown> | null
}

/** shared by every request of the process */
export const store = new Map<string, CacheEntry>()

const UNIT: Record<string, number> = { ms: 1, s: 1e3, m: 6e4, h: 36e5, d: 864e5 }

/** a policy's lifetime in ms: Infinity for 'static', null for none / 'user' / an unknown value */
export function lifetime(policy: unknown): number | null {
  if (policy === 'static') return Infinity
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(String(policy))
  return m ? Number(m[1]) * UNIT[m[2]] : null
}

/** the cached value for `key` under a lifetime: fresh, stale (revalidate it) or absent */
export function lookup(key: string, life: number): { data: unknown; stale: boolean } | undefined {
  const e = store.get(key)
  if (!e) return
  return { data: e.data, stale: Date.now() - e.time >= life }
}

export function save(key: string, data: unknown, life: number) {
  store.set(key, { data, time: Date.now(), life })
}

/** refresh a stale entry once (concurrent requests share the revalidation) */
export function revalidate(key: string, fn: () => unknown) {
  const e = store.get(key)
  if (!e || e.reval) return
  e.reval = Promise.resolve()
    .then(fn)
    .then(
      (v) => save(key, v, e.life),
      () => (e.reval = null), // keep serving the stale value; try again on a later request
    )
}

/** what `qatjs compress` writes for 'static' values (dist/server/cache.json) */
export const dump = () => Object.fromEntries([...store].filter(([, e]) => e.life === Infinity).map(([k, e]) => [k, { data: e.data, time: e.time }]))
export const restore = (o: Record<string, { data: unknown; time: number }>) => {
  for (const k in o) store.set(k, { data: o[k].data, time: o[k].time, life: Infinity })
}
