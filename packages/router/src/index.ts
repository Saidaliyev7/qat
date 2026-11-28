// SPDX-License-Identifier: MIT
/**
 * The router (main spec §7, fix prompt A10/A11). `router(table)` returns the app's root component:
 * `render(routes, document.body)`.
 *
 *   router({
 *     '/': page(() => import('./pages/home.qx')),
 *     '/users': layout(() => import('./layouts/users.qx'), {
 *       '/': page(() => import('./pages/users/list.qx'), { load: () => api.users() }),
 *       '/:id': page(() => import('./pages/users/detail.qx'), { load: ({ params }) => api.user(params.id), keep: true }),
 *     }),
 *     '*': page(() => import('./pages/404.qx')),
 *   })
 *
 * A navigation matches the URL, imports the chain's modules and runs its `load`s in parallel (a
 * load may `await parent()`), aborts if superseded (the superseded page never renders), then
 * commits inside `transition()` (and a view transition when available). Layouts render their
 * child into `<qat-outlet>`; a layout instance survives navigations between its children. After a
 * client-side navigation, focus moves to the new page (its `[autofocus]` or `<h1>`, else the outlet).
 */
import { type Signal, component, computed, dynamic, onCleanup, provide, report, root, signal, template, untrack } from '@qatjs/core'
import { transition } from '@qatjs/core/schedule'
import { type Compiled, flatten, matchPath } from './match'

type Comp = (props: any) => unknown
type Module = Comp | { default: Comp }
type Loader = () => Module | Promise<Module>

export interface LoadArgs {
  params: Record<string, string>
  query: URLSearchParams
  /** aborted when this navigation is superseded */
  signal: AbortSignal
  /** the data of the enclosing layout (awaiting it makes this load sequential) */
  parent: () => Promise<unknown>
  /** on the server: the request being answered (its cookies, its headers). Not there in the browser */
  request?: Request
}
/** what a guard is asked about: where the navigation goes — and, on the server, the request being answered */
export interface GuardArgs extends Route {
  request?: Request
}
export interface PageOptions {
  load?: (args: LoadArgs) => unknown
  /** rendered with `{ error, retry }` when this route's load fails */
  catch?: Loader
  /** keep instances alive when navigating away: true ≡ { max: 5 }; `key` picks the instance (default: path + query) */
  keep?: boolean | { max?: number; key?: (params: Record<string, string>) => string }
  /** prefetch on link hover and viewport entry (default true) */
  prefetch?: boolean
  /** render at once: `data` is `{ loading: true }`, then `{ value }` or `{ error }` */
  defer?: boolean
  /**
   * the most this route's initial JavaScript may weigh, gzip ('30kb', '1.5 kB', or bytes):
   * `qatjs compress` fails beyond it and `--analyze` shows it. Read at build time only.
   */
  budget?: string | number
  /**
   * how this route renders (Phase 7): `'client'` (default) in the browser; `'server'` per request,
   * resumed in the browser; `'static'` once, at build (or on the first request of a path with
   * params); `'island'` like `'server'`, with only interactive components resumed; `'auto'`: the
   * build picks `'server'` (`'static'` under the static adapter) when every render-mode check passes
   * for the route, else `'client'` — dist/report.json says which and why (10b B5). Read at build
   * time and by the server; write it as a literal.
   */
  mode?: 'client' | 'server' | 'static' | 'island' | 'auto'
  /** server modes: these subtrees (CSS selectors) resume first, the rest in idle slices */
  resume?: string[]
  /**
   * the audiences that have this route: `qatjs compress --audience <name>` builds `dist/<name>/`
   * without the routes that do not name it (their code is absent, not hidden). Without it, every
   * build has the route. Read at build time only; write it as a list of string literals.
   */
  audience?: string[]
  /**
   * build this page ahead, detached, on link hover or viewport entry, so the click is a commit
   * (`@qatjs/router/speculate`, which the compiler imports for a table that has one). Its `load` runs
   * on intent, before any click: it must be idempotent. Default false.
   */
  speculate?: boolean
  /**
   * the entries of a route with params: one params object per path that `qatjs compress --static`
   * prerenders and `sitemap.xml` lists (`paths: () => posts.map((p) => ({ slug: p.slug }))`). A
   * route with params and no `paths` is neither prerendered nor listed. Read at build time only.
   */
  paths?: PathParams[] | (() => PathParams[] | Promise<PathParams[]>)
}
/** one entry of `page(p, { paths })`: a value per param of the route */
export type PathParams = Record<string, string | number>
export interface Route {
  /** the matched pattern, e.g. '/users/:id' */
  path: string
  params: Record<string, string>
  url: URL
}
export interface Def {
  _c: Loader
  _o: PageOptions
  _k?: Table | (() => Promise<{ default: Table }>)
  _g?: [(to: GuardArgs) => unknown, string]
}
export type Table = Record<string, Def>
/** a rendered level: stable across navigations for layouts */
interface Level {
  _d: Def
  _c: Comp
  _data: Signal<unknown>
  _key: string
  /** a catch level: its props */
  _err?: { error: unknown; retry: () => void }
}

export const page = (c: Loader, o: PageOptions = {}): Def => ({ _c: c, _o: o })
/** children: a table, or a module whose default export is one (loaded on the first visit below this route's prefix, `'/admin/**'`) */
export const layout = (c: Loader, children: Table | (() => Promise<{ default: Table }>), o: PageOptions = {}): Def => ({ _c: c, _o: o, _k: children })
/**
 * `check(to)` (sync or async) false → redirect. `to` is where the navigation goes: `path`,
 * `params`, `url` — and on a server-rendered route `request`, the request being answered: who is
 * signed in is in its cookies there, as it is in `document.cookie` in the browser.
 *
 * @example
 * const signedIn = ({ request }) => /(^|; )in=1/.test(request ? (request.headers.get('cookie') ?? '') : document.cookie)
 * '/orders': guard(signedIn, page('./pages/orders.qx', { mode: 'server' }), { redirect: '/login' })
 */
export const guard = (check: (to: GuardArgs) => unknown, target: Def, o: { redirect?: string } = {}): Def => ({ ...target, _g: [check, o.redirect ?? '/'] })

const TO = Symbol()
/**
 * What a navigation does to the history. The first render and back/forward (no mode at all: the
 * browser moved already) leave it as it is, and restore the scroll position; a link pushes; a
 * redirect, a retry and `{ replace: true }` replace.
 */
const FIRST = 0
const PUSH = 1
const REPLACE = 2
const NOT_FOUND = {}
/** `throw redirect('/login')` from a load or guard */
export const redirect = (to: string) => ({ [TO]: to })
/** `throw notFound()`: render the '*' route */
export const notFound = () => NOT_FOUND

let active: Signal<Route>
let last: Router
/** navigate with the app's router (the last one created): `navigate('/done')`, `{ replace: true }` */
export const navigate = (to: string, options?: { replace?: boolean }) => last.navigate(to, options)
/**
 * dev, with the `qatjs dev` HMR client on the page (`__qat_dev`): the router a re-executed routes.js
 * swaps its table into (additions §2.2). Stripped from builds.
 */
let hot: any
/** the current route's params, reactive */
export const params = (): Record<string, string> => new Proxy({}, { get: (_, k: string) => active().params[k] })

/** a URL against the current one (default: the current one) */
const at = (h: string | URL = location.href) => new URL(h, location.href)
/** a URL without its #hash: the document it names */
const doc = (h: string) => h.split('#')[0]
const noop = () => {}

/** a URL search param as a signal: reading tracks navigations; writing updates the URL (replace) */
export function query(name: string, fallback: string): Signal<string>
export function query(name: string, fallback: number): Signal<number>
export function query<T extends string | number>(name: string, fallback: T): Signal<T> {
  const r = active
  const s: any = computed(() => {
    const v = r().url.searchParams.get(name)
    // (a number's param that is no number — `?page=abc`, `?page=` — is the fallback: it was NaN,
    // or 0, and went on into the app's arithmetic, D355)
    return v == null ? fallback : typeof fallback == 'number' ? (v && +v == +v ? +v : fallback) : v
  })
  s.set = (v: T) => {
    const url = at()
    // (no value — undefined, null, NaN — is no param: it was written `?q=undefined`)
    v == null || v === fallback || v !== v ? url.searchParams.delete(name) : url.searchParams.set(name, '' + v)
    history.replaceState(history.state, '', url)
    r.set({ ...untrack(r), url })
  }
  return s
}

const modOf = async (l: Loader) => {
  const m = await l()
  return (m as any).default ?? m
}

export interface Router {
  (): Node
  navigate(to: string, options?: { replace?: boolean }): Promise<void>
  /** a navigation is in progress (`.to`: where to) */
  pending: Signal<boolean> & { to: Signal<Route | null> }
  route: Signal<Route>
  /** before each navigation; returning false cancels it */
  onNavigate(fn: (from: Route, to: Route) => void | false): () => void
  prefetch(href: string): void
}

/** what a layout provides to its `<qat-outlet>` (the compiler injects it there) */
const OUTLET = Symbol.for('qat.outlet')

/** what stands for a page whose load failed where no `catch` page was given: the message, announced */
const ALERT = (p: { error: any }) => Object.assign(document.createElement('p'), { role: 'alert', textContent: '' + (p.error?.message ?? p.error) })

export function router(table: Table, options: { catch?: Loader } = {}): Router {
  if (import.meta.env?.DEV && hot) return hot._swap(table, options), hot
  let routes = flatten(table)
  let star = routes.find((r) => r._path == '*')
  const route = (active = signal<Route>({ path: '', params: {}, url: at() }))
  const levels = signal<Level[]>([])
  const toward = signal<Route | null>(null)
  const pending: any = computed(() => !!toward())
  pending.to = toward
  const hooks = new Set<(from: Route, to: Route) => void | false>()
  const kept = new Map<Def, Map<string, [Node[], () => void, number[]]>>()
  /** prefetched loads (with their controller, which the navigation that adopts them takes over) */
  const early = new Map<string, [Promise<unknown>[], AbortController]>()
  let ctrl: AbortController | undefined
  /** the route-change announcement, read by screen readers (visually hidden) */
  let live: Node

  /** the loads of a chain: one promise per level, all started now */
  const prepare = (chain: Def[], p: Record<string, string>, url: URL, signal: AbortSignal) => {
    const data: Promise<unknown>[] = []
    // (each is handled now, so one that fails before the modules arrive is not an unhandled rejection; its navigation reports it)
    chain.forEach((d, i) => (data[i] = (async () => d._o.load?.({ params: p, query: url.searchParams, signal, parent: () => data[i - 1] }))()).catch(noop))
    return data
  }
  const match = (url: URL) => matchPath(routes, star, url.pathname)

  const go = (url: URL, mode?: number, missing?: boolean, thrown?: [unknown]): Promise<void> => nav(url, mode, missing, thrown).catch(report) // what it cannot handle goes to onError, then console.error (D156)
  /** `thrown`: what a page of this URL threw while it was set up — the navigation is its catch page's */
  async function nav(url: URL, mode?: number, missing?: boolean, thrown?: [unknown]): Promise<void> {
    const [r, p] = missing ? [star, {}] : match(url)
    const to: Route = { path: r?._path ?? '', params: p, url }
    if (mode) for (const h of hooks) if (h(untrack(route), to) === false) return
    ctrl?.abort()
    const c = (ctrl = new AbortController())
    toward.set(to)
    const chain = r?._chain ?? []
    const prev = untrack(levels)
    const last = chain.length - 1
    let comps: Comp[] | undefined
    /** still at the guards: what one of them throws stops the navigation (D351) */
    let guarding = !thrown
    /** a level, reusing the previous instance of the same layout (or the same keyed page) */
    const lvl = (d: Def, i: number, v?: unknown, err?: Level['_err']): Level => {
      const keep: any = d._o.keep
      const key = err ? '!' : i < last ? '' : keep?.key ? keep.key(p) : url.pathname + url.search
      const old = prev[i]
      // (`v` the Def itself: a layout around a catch level, which keeps the data it has; a new one has none)
      if (old && old._d == d && old._key == key) return v == d || old._data.set(v), old
      return { _d: d, _c: comps![i], _data: signal(v == d ? undefined : v), _key: key, _err: err }
    }
    try {
      // (the layouts around the page that threw are the ones shown: their components are theirs)
      if (thrown) throw ((comps = prev.map((l) => l._c)), thrown[0])
      for (const d of chain) if (d._g && !(await d._g[0](to))) throw redirect(d._g[1])
      guarding = false
      // lazy children: the table goes in place of this route, under its prefix
      const d = chain[last]
      if (d?._k?.call) {
        // (dev: where the table went, for a hot swap of it)
        if (import.meta.env?.DEV) (d as any)._at = [r!._path.slice(0, -3), chain]
        return routes.splice(routes.indexOf(r!), 1, ...flatten((d._k = (await (d._k as any)()).default as Table), r!._path.slice(0, -3), chain)), go(url, mode, missing)
      }
      const mods = Promise.all(chain.map((d) => modOf(d._c)))
      const pre = early.get(url.href)
      early.delete(url.href)
      if (pre) c.signal.onabort = () => pre[1].abort()
      const data = pre?.[0] ?? prepare(chain, p, url, c.signal)
      comps = await mods
      // a deferred page renders at once: its data is { loading } until the load settles
      const values = await Promise.all(data.map((x, i) => (chain[i]._o.defer ? { loading: true } : x)))
      if (c.signal.aborted) return
      const next = chain.map((d, i) => lvl(d, i, values[i]))
      chain.forEach((d, i) => d._o.defer && data[i].then((value) => next[i]._data.set({ value }), (error) => next[i]._data.set({ error })))
      commit(next, to, url, mode)
    } catch (e: any) {
      if (c.signal.aborted) return
      if (e?.[TO]) return go(at(e[TO]), mode || REPLACE) // a link pushes the target in place of the redirecting url; the first render or back/forward replaces
      if (star && r != star && e == NOT_FOUND) return go(url, mode, true)
      // the nearest catch: this route's, then the enclosing layouts', then the router's (a layout
      // around it that stays keeps the data it has)
      let k = chain.length
      while (k-- && !chain[k]._o.catch);
      const loader = k < 0 ? options.catch : chain[k]._o.catch
      // (a guard that rejects: reported, and the user stays where they were — nobody was let in,
      // and there is no page of this route to stand an error in)
      if (guarding || (loader && k > 0 && !comps)) throw e
      // no catch page anywhere (D346): the navigation still happens — the URL is the one asked
      // for, and in the page's place stands the error's message, as an alert — and the error is
      // reported. (It was thrown, and the link did nothing: the user stayed where they were.)
      // (below the layouts that are there, as the page would have stood)
      if (!loader) report(e), (k = comps ? chain.length - 1 : 0)
      if (k < 0) k = 0
      const comp = loader ? await modOf(loader) : ALERT
      comps = [...(comps ?? []).slice(0, k), comp]
      commit([...chain.slice(0, k).map((d, i) => lvl(d, i, d)), lvl(chain[k] ?? page(loader!), k, undefined, { error: e, retry: () => go(at(), REPLACE) })], to, url, mode)
    } finally {
      if (c == ctrl) toward.set(null)
    }
  }

  function commit(next: Level[], to: Route, url: URL, mode?: number) {
    if (mode) {
      // (where the page being left was scrolled to, for when it is come back to)
      history.replaceState({ ...history.state, y: scrollY }, '')
      if (mode == PUSH) history.pushState({}, '', url)
      else history.replaceState({}, '', url)
    }
    const apply = () => transition(() => (route.set(to), levels.set(next))).then(() => shown(url, mode), report)
    const vt = (document as any).startViewTransition
    // (a transition skipped by the next one rejects its `ready`: nothing to report)
    vt ? vt.call(document, apply).ready.catch(noop) : apply()
  }

  /** a link in the document: watched for the viewport (prefetch), and marked when it is to the page being shown */
  const link = (el: HTMLAnchorElement & { _mine?: unknown }, url: URL | Location) => {
    io?.observe(el)
    // (the attribute, not `el.ariaCurrent`: every browser and every DOM has it)
    // (and what the router takes back is its own mark: a link the app marked itself — its
    // section's, on a page below it — was unmarked at the next navigation, D360)
    if (el.host == url.host && el.pathname == url.pathname) el.getAttribute('aria-current') == 'page' || (el.setAttribute('aria-current', 'page'), (el._mine = 1))
    else if (el._mine) el._mine = el.removeAttribute('aria-current')
  }
  // (and the links that come later — a list that arrives, a menu that opens: only as each page was
  // shown, they were neither marked nor prefetched until the next navigation, D354)
  const later =
    self.MutationObserver &&
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes as NodeListOf<any>)
          if (n.nodeType == 1) for (const a of n.matches('a[href]') ? [n] : n.querySelectorAll('a[href]')) link(a, location)
    })

  /** the new page is in the document: its links, the focus, the announcement, the scroll position */
  function shown(url: URL, mode?: number) {
    // The links in view are prefetched. The place focus goes to is the page's [autofocus] or its
    // h1, else its deepest outlet: the last of them in document order (a layout's header comes
    // before its outlet).
    let target: any
    // A link to the page being shown says so, `aria-current="page"` — what a screen reader reads
    // as "current page" and a stylesheet selects (`a[aria-current]`); by its path, whatever its
    // query or fragment. One that no longer is loses it (D351).
    for (const el of document.querySelectorAll<any>('a[href],body,qat-outlet,h1,[autofocus]'))
      if (el.href) link(el, url)
      else target = el
    if (mode !== FIRST) {
      // the new page's title is announced (in the next task: <Head> sets it in a microtask)
      setTimeout(() => (live.textContent = document.title))
      // (the focus stays where it is while the user types in a field still on the page)
      const typing = (document.activeElement as any)?.select
      if (!typing) {
        // (an element that is not focusable becomes so: its tabindex written out)
        target.tabIndex = target.tabIndex
        target.focus()
      }
    }
    // To the #hash, else the top; back/forward and the first render restore the position the
    // history holds (none: the top).
    if (mode && url.hash) document.getElementById(url.hash.slice(1))?.scrollIntoView()
    else scrollTo(0, mode ? 0 : history.state?.y)
  }

  /** level i's content: a layout keeps its instance; a keep page comes back from its LRU cache */
  const slot = (i: number) => {
    const level = computed(() => levels()[i])
    return () => {
      const L = level()
      return (
        L &&
        untrack(() => {
          // (dev: a route page is a root for HMR — its parent is the router, not the layout it renders in)
          const props = { get data() { return L._data() }, ...L._err, ...(import.meta.env?.DEV && { [Symbol.for('qat.route')]: 1 }) }
          const keep: any = !L._err && L._d._o.keep
          // A page whose setup throws: the page before it stayed on the screen, dead, under the
          // new URL. Nothing is shown in its place, and the navigation goes to the nearest catch
          // page, as for a load that fails (a catch page that throws is reported, and shows nothing).
          const made = (): any => {
            try {
              return mount(L, props, i)
            } catch (e) {
              L._err ? report(e) : go(untrack(route).url, REPLACE, false, [e])
              return []
            }
          }
          if (!keep) return made()
          let cache = kept.get(L._d)
          kept.set(L._d, (cache ??= new Map()))
          let hit = cache.get(L._key)
          cache.delete(L._key)
          hit ??= root((dispose) => [[made()].flat(9) as Node[], dispose, []])
          cache.set(L._key, hit)
          for (const [k, v] of cache) if (cache.size > (keep.max || 5) && k != L._key) v[1](), cache.delete(k)
          const [nodes, , tops] = hit
          queueMicrotask(() => nodes.forEach((n: any, j) => (n.scrollTop = tops[j])))
          onCleanup(() => nodes.forEach((n: any, j) => (tops[j] = n.scrollTop)))
          return nodes
        })
      )
    }
  }

  // a layout provides the level below: its <qat-outlet> (compiled to inject it) shows it wherever it
  // renders — at once, inside a block, after a hot swap — and the pages inject what the layout provides
  const mount = (L: Level, props: object, i: number) => component((p: any) => (L._d._k && !L._err && provide(OUTLET, slot(i + 1)), L._c(p)), props)

  /** modules and loads for `href`, reused by the navigation that follows (for 30 s) */
  const prefetch = (href: string) => {
    const url = at(href)
    const [r, p] = match(url)
    if (!r || early.has(url.href) || r._chain.some((d) => d._o.prefetch === false || d._g)) return
    preload(href)
    const ac = new AbortController()
    const data = prepare(r._chain, p, url, ac.signal)
    early.set(url.href, [data, ac])
    setTimeout(() => early.delete(url.href), 3e4)
  }
  /** modules only (no loads) for links entering the viewport: a list of links must not fetch every page's data */
  const preload = (href: string) => match(at(href))[0]?._chain.forEach((d) => d._o.prefetch !== false && modOf(d._c))
  const io = self.IntersectionObserver && new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && preload((e.target as HTMLAnchorElement).href)))

  /** the link an event is on, when it is the router's: of this origin, and not opted out, a download or for another window */
  const linkOf = (e: MouseEvent) => {
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
    return a && a.origin == location.origin && !a.matches('[data-no-router],[download],[target]:not([target=_self])') ? a : null
  }
  const hovered = (e: MouseEvent) => {
    const a = linkOf(e)
    // (not the page being shown: its link is under the pointer still when the click that led here
    // is done, and the browser says `mouseover` again once the view transition ends — the page's
    // loads ran a second time, for nothing)
    if (a && a.href != location.href) prefetch(a.href)
  }
  const clicked = (e: MouseEvent) => {
    const a = linkOf(e)
    if (!a || e.defaultPrevented) return
    // (another button or a modifier key is the browser's: a new tab, a download)
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    // (and a same-document #hash link — a skip link, an in-page anchor — is the browser's too)
    if (a.hash && doc(a.href) == doc(location.href)) return
    e.preventDefault()
    go(at(a.href), a.href == location.href ? REPLACE : PUSH)
  }

  const view = (() => {
    // (the listeners' options: the controller itself, whose `signal` is the one they read)
    const off = new AbortController()
    const o = off as AddEventListenerOptions
    live = document.body.appendChild(template('<p aria-live=polite>')())
    // (through the CSSOM, not a style attribute: a strict CSP allows it)
    ;(live as HTMLElement).style.cssText = 'position:fixed;clip:rect(0,0,0,0)'
    history.scrollRestoration = 'manual'
    addEventListener('click', clicked, o)
    addEventListener('mouseover', hovered, o)
    // (a #hash change within the page is the browser's too)
    addEventListener('popstate', () => doc(location.href) != doc(untrack(route).url.href) && go(at()), o)
    later?.observe(document.body, { childList: true, subtree: true })
    onCleanup(() => (off.abort(), io?.disconnect(), later?.disconnect(), (live as ChildNode).remove(), kept.forEach((c) => c.forEach((v) => v[1]()))))
    go(at(), FIRST)
    return dynamic(slot(0) as any)
  }) as unknown as Router
  view.navigate = (to, o = {}) => go(at(to), o.replace ? REPLACE : PUSH)
  view.pending = pending
  view.route = route
  view.onNavigate = (fn) => (hooks.add(fn), () => hooks.delete(fn))
  view.prefetch = prefetch
  last = view
  if (import.meta.env?.DEV && (globalThis as any).__qat_dev) {
    // levels whose definition is unchanged (same path, depth and module) keep their Def, so their instances survive
    hot = (globalThis as any).__qat_dev_router = view
    const key = (r: Compiled, d: Def, i: number) => r._path + i + d._c
    /** new routes in place of `prev`, keeping each level whose definition is unchanged */
    const reuse = (prev: Compiled[], next: Compiled[]) => {
      const old = new Map(prev.flatMap((r) => r._chain.map((d, i) => [key(r, d, i), d])))
      for (const r of next) r._chain = r._chain.map((d, i) => Object.assign(old.get(key(r, d, i)) ?? d, d))
      return next
    }
    ;(view as any)._swap = (t: Table, o: typeof options) => {
      routes = reuse(routes, flatten(t))
      star = routes.find((r) => r._path == '*')
      options = o
      return go(at(), REPLACE)
    }
    // a lazy child table (a federation remote's routes.js) re-executed: its routes are replaced in place
    ;(view as any).__table = (prev: Table, next: Table) => {
      const d = routes.flatMap((r) => r._chain).find((d) => d._k === prev) as any
      if (!d?._at) return false
      const mine = routes.filter((r) => r._chain.includes(d))
      routes.splice(routes.indexOf(mine[0]), mine.length, ...reuse(mine, flatten((d._k = next), d._at[0], d._at[1])))
      go(at(), REPLACE)
      return true
    }
  }
  return view
}
