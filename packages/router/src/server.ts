// SPDX-License-Identifier: MIT
/**
 * `@qatjs/router/server` (Phase 7): the router for a server render. The same table and the same
 * exports as `@qatjs/router`; a server build resolves `@qatjs/router` to this entry.
 *
 * `resolve(routes, url)` does what a client navigation does before it commits — guards, the chain's
 * loads in parallel (`parent()` joins), the modules — and returns the levels to render, or a
 * redirect / not-found status. `serve(resolution, fn)` renders with them: the view builds the same
 * nodes as the client router (`dynamic(slot(0))`, each layout's `<qat-outlet>` showing the next
 * level), so the browser can resume them.
 */
import { type Signal, component, computed, dynamic, provide, signal, untrack } from '@qatjs/core'
import type { Def, GuardArgs, LoadArgs, PageOptions, PathParams, Route, Router, Table } from './index'
import { type Compiled, flatten, matchPath } from './match'

export type { Def, LoadArgs, PageOptions, PathParams, Route, Router, Table }

type Comp = (props: any) => unknown
type Loader = () => unknown

export const page = (c: Loader, o: PageOptions = {}): Def => ({ _c: c as any, _o: o })
export const layout = (c: Loader, children: Table | (() => Promise<{ default: Table }>), o: PageOptions = {}): Def => ({ _c: c as any, _o: o, _k: children })
export const guard = (check: (to: GuardArgs) => unknown, target: Def, o: { redirect?: string } = {}): Def => ({ ...target, _g: [check, o.redirect ?? '/'] })

const TO = Symbol.for('qat.redirect')
const NOT_FOUND = { [Symbol.for('qat.notFound')]: true }
export const redirect = (to: string) => ({ [TO]: to })
export const notFound = () => NOT_FOUND

/** one level of the matched chain, as rendered */
export interface Level {
  def: Def
  comp: Comp
  data: unknown
  /** a catch level: its props */
  err?: { error: unknown; retry: () => void }
  /** the module's loader number (`__qat_route(n, …)` in a resumable build; a remote's: `'payments:0'`) */
  n?: number | string
}

/** what a request resolves to */
export interface Resolution {
  status: number
  /** a redirect's target */
  location?: string
  route: Route
  levels: Level[]
  /** the matched chain */
  chain: Def[]
  /** per level of the chain: its module's loader number, whether it has a load, whether it defers */
  info: { n?: number | string; load: boolean; defer: boolean }[]
  /** the route data of the chain, per level: a promise */
  data: (Promise<unknown> | undefined)[]
  /** what each level's load settled to: [value] or [undefined, error] (undefined: still pending) */
  settled: ([unknown] | [unknown, unknown] | undefined)[]
  /** called as level i starts rendering (a delta navigation counts the loads before it) */
  on?: (i: number) => void
}


interface ServerRouter extends Router {
  _t: Table
  _o: { catch?: Loader }
  _r?: Compiled[]
}

/** the request being rendered (a pass is synchronous: one at a time) */
let cur: Resolution | null = null
const empty = (): Route => ({ path: '', params: {}, url: new URL('http://localhost/') })
const route = () => cur?.route ?? empty()

export const params = (): Record<string, string> => new Proxy({}, { get: (_, k: string) => route().params[k] })

/** the URL's search param, as on the client (writing does nothing on the server) */
export function query(name: string, fallback: string): Signal<string>
export function query(name: string, fallback: number): Signal<number>
export function query<T extends string | number>(name: string, fallback: T): Signal<T> {
  const s: any = computed(() => {
    const v = route().url.searchParams.get(name)
    // (as the browser's, D355: a number's param that is no number is the fallback. It was NaN here
    // alone — in the server's page, which the browser then resumed with another value, D356)
    return v == null ? fallback : typeof fallback == 'number' ? (v && +v == +v ? +v : fallback) : v
  })
  s.set = s.update = () => {}
  return s
}

/**
 * Nothing to do while rendering; a form's submit handler run on the server (a progressive form
 * posted without JavaScript, `@qatjs/server/form`) navigates by redirecting: the hook says where.
 */
let went: ((to: string) => void) | undefined
export const navigate = (to?: string): Promise<void> => (to && went?.(to), Promise.resolve())
/** (@qatjs/server/form) where `navigate(to)` reports, while a handler runs on the server */
export const navigateHook = (fn: typeof went) => void (went = fn)

const modOf = async (l: Loader) => {
  const m: any = await l()
  return m.default ?? m
}

const OUTLET = Symbol.for('qat.outlet')

export function router(table: Table, options: { catch?: Loader } = {}): Router {
  const toward = signal<Route | null>(null)
  const pending: any = computed(() => !!toward())
  pending.to = toward
  const slot = (i: number) => () => {
    const L = cur?.levels[i]
    return (
      L &&
      untrack(() => {
        cur!.on?.(i)
        const props = { get data() { return L.data }, ...L.err }
        return component((p: any) => (L.def._k && !L.err && provide(OUTLET, slot(i + 1)), L.comp(p)), props)
      })
    )
  }
  const view: any = () => dynamic(slot(0) as any)
  view.navigate = navigate
  view.pending = pending
  // (the request being rendered, read each time: a computed would keep the first request's route — the
  // current one is a variable, not a signal, so nothing would tell it that the next pass began)
  view.route = route
  view.onNavigate = () => () => {}
  view.prefetch = () => {}
  view._t = table
  view._o = options
  return view as Router
}

/** the matched route of `url` in the table of `routes` */
function match(r: ServerRouter, url: URL): [Compiled | undefined, Record<string, string>, Compiled | undefined] {
  const routes = (r._r ??= flatten(r._t))
  const star = routes.find((x) => x._path == '*')
  return [...matchPath(routes, star, url.pathname), star]
}

/** a lazy table being loaded, by its route: the promise the requests that arrive meanwhile share, and their number */
const opening = new WeakMap<Compiled, { n: number; p: Promise<(() => void) | void> }>()

/**
 * Load the lazy table of `d` and put its routes in place of `m`, once. Resolves to what puts `m`
 * back, for a table that stands in for these requests only (`{ default, once: true }`: a
 * federation remote that could not be loaded is tried again by the next request). Only its own
 * entries are put back: re-flattening the whole table would flatten again the remotes already
 * expanded in place, under their `/**` prefix, an invalid pattern.
 */
const expand = (list: Compiled[], m: Compiled, d: Def, chain: Def[]) => {
  const k = d._k as () => Promise<{ default: Table }>
  const done = () => void opening.delete(m)
  // (a loader that throws as it is called has failed as one that rejects)
  const p = new Promise<{ default: Table }>((ok) => ok(k())).then((mod) => {
    const at = list.indexOf(m)
    const added = flatten((d._k = mod.default), m._path.slice(0, -3), chain)
    // (where it stood: before the route after it, when the table has no route of its own to find it by)
    const next = list[at + 1]
    list.splice(at, 1, ...added)
    done()
    return (mod as any).once
      ? () => {
          const i = added.length ? list.indexOf(added[0]) : next ? list.indexOf(next) : list.length
          d._k = k
          // (the stand-in's routes are gone already — a hot swap, another put-back: `m` is not added twice)
          list.includes(m) || list.splice(i < 0 ? list.length : i, i < 0 ? 0 : added.length, m)
        }
      : undefined
  })
  // (a table that did not load is asked for again by the next request)
  p.catch(done)
  return p
}

/**
 * Resolve `url` against the router `routes` (the default export of routes.js): guards, then the
 * chain's loads (in parallel) and modules. `throw redirect()` → 302, `notFound()` → the `'*'`
 * route with 404, a failed load → the nearest `catch` page with 500. `request`, the request being
 * answered, is given to the guards and the loads (`{ request }`): a session's cookie is read from it.
 */
export async function resolve(routes: Router, url: URL, signal: AbortSignal = new AbortController().signal, missing = false, request?: Request): Promise<Resolution> {
  const r = routes as ServerRouter
  const [m, p, star] = missing ? [match(r, url)[2], {}, undefined] : match(r, url)
  const to: Route = { path: m?._path ?? '', params: p, url }
  const chain = m?._chain ?? []
  const last = chain.length - 1
  const status = missing || (m && m == star) ? 404 : 200
  let comps: Comp[] | undefined
  const data: Promise<unknown>[] = []
  const settled: Resolution['settled'] = []
  const num = (l: unknown) => (l as any)?.qn as number | string | undefined
  const info = chain.map((d) => ({ n: num(d._c), load: !!d._o.load, defer: !!d._o.defer }))
  try {
    for (const d of chain) if (d._g && !(await d._g[0]({ ...to, request }))) throw redirect(d._g[1])
    const d = chain[last]
    if (d?._k && typeof d._k == 'function') {
      // (one expansion, whatever number of requests arrive before the table is loaded: each made
      // its own, and the second found its route gone from the list — `indexOf` -1 — and replaced
      // the list's last route, the `*` one, with the table again: no 404 from then on)
      let x = opening.get(m!)
      if (!x) opening.set(m!, (x = { n: 0, p: expand(r._r!, m!, d, chain) }))
      const mine = x
      mine.n++
      let back: (() => void) | void = undefined
      try {
        back = await mine.p
        return await resolve(routes, url, signal, missing, request)
      } finally {
        // (a stand-in, put back once the last request that waited for it is answered)
        --mine.n || back?.()
      }
    }
    const mods = Promise.all(chain.map((d) => modOf(d._c as Loader)))
    chain.forEach((d, i) => (data[i] = (async () => d._o.load?.({ params: p, query: url.searchParams, signal, parent: () => data[i - 1], request }))()))
    data.forEach((x, i) => x.then((v) => (settled[i] = [v]), (e) => (settled[i] = [undefined, e])))
    comps = await mods
    const values = await Promise.all(data.map((x, i) => (chain[i]._o.defer ? { loading: true } : x)))
    return { status, route: to, chain, info, levels: chain.map((d, i) => ({ def: d, comp: comps![i], data: values[i], n: num(d._c) })), data, settled }
  } catch (e: any) {
    if (e?.[TO]) return { status: 302, location: new URL(e[TO], url).href, route: to, chain, info, levels: [], data, settled }
    if (star && m != star && e == NOT_FOUND) return resolve(routes, url, signal, true, request)
    let k = chain.length
    while (k-- && !chain[k]._o.catch);
    const loader = k < 0 ? r._o.catch : chain[k]._o.catch
    if (!loader || (k > 0 && !comps)) throw e
    if (k < 0) k = 0
    const comp = await modOf(loader as Loader)
    const levels: Level[] = chain.slice(0, k).map((d, i) => ({ def: d, comp: comps![i], data: undefined, n: num(d._c) }))
    levels.push({ def: chain[k] ?? page(loader as Loader), comp, data: undefined, err: { error: e, retry: () => {} }, n: num(loader) })
    // (the error's own status when it has one — a load that threw "no such product" with 404 is a
    // 404 page, not a server error: crawlers and caches read the difference)
    const own = Number((e as any)?.status)
    return { status: own >= 400 && own < 600 ? own : 500, route: to, chain, info, levels, data, settled }
  }
}

/**
 * A delta navigation (`Accept: application/qat-delta`) from the page at `from` to `res`: the first
 * level that renders anew (`k`), and whether its current DOM can be claimed again (`same`: the same
 * definition, a new instance — `/users/1` → `/users/2`; a kept page's instance stays its own).
 * Null: no level renders anew (only route data changes).
 */
export function levelOf(routes: Router, from: URL, res: Resolution): { k: number; same: boolean } | null {
  const [m, p] = match(routes as ServerRouter, from)
  const prev = m?._chain ?? []
  const last = res.chain.length - 1
  const key = (d: Def, params: Record<string, string>, u: URL) => ((d._o.keep as any)?.key ? (d._o.keep as any).key(params) : u.pathname + u.search)
  for (let i = 0; i <= last; i++) {
    const d = res.chain[i]
    if (prev[i] !== d || (i === last && prev.length - 1 !== last)) return { k: i, same: false }
    if (i === last && key(d, p, from) !== key(d, res.route.params, res.route.url)) return { k: i, same: !d._o.keep }
  }
  return null
}

/**
 * The options of the page `url` matches, without running anything (its mode decides whether to).
 * A page without a `mode` takes its nearest layout's (a federation remote's, mounted with `ssr`),
 * also while that layout's table is not loaded yet.
 */
/** does `url` name no route of the table (the `*` route's, or nothing's)? — a 404, whichever way the page is rendered */
export function missing(routes: Router, url: URL): boolean {
  const [m, , star] = match(routes as ServerRouter, url)
  return !m || m == star
}

export function peek(routes: Router, url: URL): PageOptions | undefined {
  const chain = match(routes as ServerRouter, url)[0]?._chain ?? []
  const d = chain[chain.length - 1]
  const mode = modeIn(chain)
  return d && (d._k ? { mode } : { ...d._o, mode: d._o.mode ?? mode })
}
const modeIn = (chain: Def[]) => chain.findLast((x) => x?._o?.mode)?._o.mode

/** Render `fn` with `res` as the current route (the view shows its levels). */
export function serve<T>(res: Resolution, fn: () => T): T {
  const prev = cur
  cur = res
  try {
    return fn()
  } finally {
    cur = prev
  }
}

/** the page level (the last) of a resolution: its options (`mode`, `resume`, …) */
export const pageOf = (res: Resolution): PageOptions | undefined => res.levels[res.levels.length - 1]?.def._o
/** the mode a resolution renders in: its page's, else its nearest layout's (a federation remote mounted with `ssr`) */
export const modeOf = (res: Resolution): PageOptions['mode'] => pageOf(res)?.mode ?? modeIn(res.chain)

/** a path of the table that a build can enumerate (`entries`) */
export interface Entry {
  /** the route's pattern, e.g. '/blog/:slug' */
  pattern: string
  /** the page's `mode` (undefined: the default) */
  mode?: PageOptions['mode']
  /** a guard runs before it: not rendered without a request, not listed in a sitemap */
  guarded: boolean
  /** its concrete paths: the pattern itself without params, else one per `paths` entry */
  paths: string[]
  /**
   * those are all of them: a pattern without params, or one whose page gives `paths` — also when
   * it gives none (an archive with nothing in it yet). False: params and no `paths`, a route
   * whose pages are not known at build and are the browser's (D354)
   */
  all: boolean
}

/**
 * Every page route of the table with its concrete paths, for `qatjs compress --static` and the
 * sitemap: a pattern without params is its own path; a pattern with params has one path per entry
 * of its page's `paths` option (none without it). `'*'`, remote mounts (`/**`) and lazy child
 * tables are left out.
 */
export async function entries(routes: Router): Promise<Entry[]> {
  const out: Entry[] = []
  for (const x of flatten((routes as ServerRouter)._t)) {
    const d = x._chain[x._chain.length - 1]
    if (x._path == '*' || x._path.endsWith('/**') || d._k) continue
    const o = d._o
    const list: PathParams[] = x._keys.length ? await (typeof o.paths == 'function' ? o.paths() : (o.paths ?? [])) : [{}]
    const path = (p: PathParams) =>
      x._path.replace(/:(\w+)/g, (_, k: string) => {
        if (p[k] == null) throw new Error(`page(…, { paths }) of ${x._path}: an entry has no ${k}`)
        return encodeURIComponent(String(p[k]))
      })
    out.push({ pattern: x._path, mode: o.mode, guarded: x._chain.some((c) => c._g), paths: [...new Set([...list].map(path))], all: !x._keys.length || o.paths != null })
  }
  return out
}
