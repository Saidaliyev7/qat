// SPDX-License-Identifier: MIT
/**
 * `@qatjs/router/speculate` (additions §6.2, speculative navigation): an opt-in entry, outside the
 * first-party total (D165). A route table with `page(p, { speculate: true })` is compiled to
 * `speculate(router, table)` in place of `router(table)`, so only such apps load it.
 *
 * On link hover or viewport entry, once the router's prefetch of the module and the `load` data has
 * completed and the main thread is idle, the target page is built into a detached tree: setup and
 * bindings run, under the owner of the layout it will render in (so `inject` sees the same
 * context); its `mount` hooks and effects wait (`hold` from @qatjs/core/schedule). On the click the router
 * navigates as always, its view renders the held tree instead of building one (the navigation is a
 * commit), and `mount` and the effects run then. Announcement, focus and view transitions are the
 * router's, unchanged.
 *
 * Rules: at most 2 held trees (least recently used goes); a tree is discarded after 30 s, on
 * `saveData` or a 2g connection, on a device with ≤ 1 GB (`navigator.deviceMemory`) or critical
 * compute pressure, when its layout goes away, or when the navigation's data is not the data it was
 * built with. A held tree is not in the document: it receives no events, and its effects start at
 * the commit. The route's `load` runs once (the navigation adopts the prefetch's), but it runs on
 * intent, before any click: it must be idempotent. Not speculated: guarded routes, `prefetch:
 * false`, `defer`, routes rendered on the server (`mode`), lazy child tables.
 */
import { component, effect, getOwner, onCleanup, onMount, root, runWithOwner, untrack } from '@qatjs/core'
import { hold } from '@qatjs/core/schedule'
import type { Def, Router, Table } from './index'

type Owner = ReturnType<typeof getOwner>
interface Held {
  _d: Def
  /** the data it was built with */
  _v: unknown
  /** the owner it was built under */
  _o: Owner
  _n: unknown
  _commit: () => void
  _dispose: () => void
  _t: ReturnType<typeof setTimeout>
}

const nav: any = typeof navigator == 'object' ? navigator : {}
/** speculation would cost what the user asked to save, or what the device does not have */
const off = () => nav.connection?.saveData || /2g/.test(nav.connection?.effectiveType) || nav.deviceMemory <= 1
const idle = (f: () => void) => ((globalThis as any).requestIdleCallback ?? setTimeout)(f)
/** the document a URL names (the key of a held tree) */
const docOf = (u: string | URL) => ('' + u).split('#')[0]
const modOf = async (l: Def['_c']) => {
  const m: any = await l()
  return m.default ?? m
}

/**
 * The router of `table`, with speculative navigation for its `speculate: true` pages. The
 * compiler writes this call for a route table that has one; `router` is `@qatjs/router`'s.
 * @example export default speculate(router, { '/': page('./pages/home.qx'), '/p/:id': page('./pages/product.qx', { load, speculate: true }) })
 */
export function speculate(router: (table: Table, options?: any) => Router, table: Table, options?: any): Router {
  if (typeof document == 'undefined') return router(table, options)
  /** the held trees, by document URL, least recently used first */
  const held = new Map<string, Held>()
  /** documents being prefetched or built */
  const busy = new Set<string>()
  /** the instance of each mounted layout above a speculated page */
  const owners = new Map<Def, Owner>()
  /** a speculated page's layout (undefined: the router's own level) */
  const parents = new Map<Def, Def | undefined>()
  /** the speculated pages' paths (a link elsewhere is left to the router) */
  const paths: RegExp[] = []
  /** a speculated page's own loader */
  const loaders = new Map<Def, Def['_c']>()
  /** during a prefetch: the speculated page whose load it started, with what that load returned */
  let caught: [Def, unknown] | null | undefined
  let top: Owner

  const drop = (k: string) => {
    const h = held.get(k)
    if (h) held.delete(k), clearTimeout(h._t), h._dispose()
  }
  const clear = () => held.forEach((_, k) => drop(k))

  /** the component in place of `d`'s (its loader resolves to `make(the module's component)`) */
  const wrap = (d: Def, make: (c: (p: any) => unknown) => (p: any) => unknown) => {
    const l = d._c
    let w: any
    d._c = async () => (w ??= make(await modOf(l)))
    // (the router's dev HMR keys a level by its loader's source)
    if (import.meta.env?.DEV) d._c.toString = () => '' + l
  }
  const walk = (t: Table, prefix = '', parent?: Def) => {
    for (const p in t) {
      const d = t[p]
      const path = (prefix + p).replace(/\/+/g, '/').replace(/(.)\/$/, '$1')
      if (typeof d._k == 'object') walk(d._k, path, d)
      else if (d._o.speculate && !d._o.defer && (d._o.mode ?? 'client') == 'client' && p != '*') {
        parents.set(d, parent)
        paths.push(RegExp('^' + path.replace(/:\w+/g, '[^/]+') + '/?$'))
        // a layout above a speculated page: where its pages are built
        if (parent && !owners.has(parent)) {
          owners.set(parent, null)
          wrap(parent, (c) => (p) => {
            const o = getOwner()
            owners.set(parent, o)
            onCleanup(() => {
              owners.get(parent) == o && owners.set(parent, null)
              held.forEach((h, k) => h._o == o && drop(k))
            })
            return c(p)
          })
        }
        loaders.set(d, d._c)
        // (a page without a load gets one, so the prefetch names it)
        const load = d._o.load ?? (() => {})
        d._o.load = (a) => {
          const v = load(a)
          if (caught === null) caught = [d, v]
          return v
        }
        wrap(d, (c) => (props) => {
          const k = docOf(untrack(r.route).url)
          const h = held.get(k)
          // the held tree, when it was built for this page, under this layout, with this data
          if (h && h._d == d && h._o == (parent ? owners.get(parent) : top) && Object.is(props.data, h._v)) {
            held.delete(k)
            clearTimeout(h._t)
            onCleanup(h._dispose)
            onMount(h._commit)
            return h._n
          }
          drop(k)
          return c(props)
        })
      }
    }
  }
  walk(table)

  const r = router(table, options)
  const view = Object.assign(() => ((top = getOwner()), r()), r) as Router

  /** prefetch `href`, then build its page while the main thread is idle */
  const go = async (href: string) => {
    const url = new URL(href, location.href)
    const k = docOf(url)
    if (off() || busy.has(k) || k == docOf(location.href) || url.origin != location.origin || !paths.some((p) => p.test(url.pathname))) return
    const h = held.get(k)
    if (h) return held.delete(k), void held.set(k, h) // (now the most recently used)
    caught = null
    r.prefetch(url.href)
    const c = caught as [Def, unknown] | null
    caught = undefined
    if (!c) return // not a speculated page, or already prefetched
    busy.add(k)
    try {
      const [d, data] = c
      const [comp, v] = await Promise.all([modOf(loaders.get(d)!), data])
      await new Promise<void>(idle)
      const p = parents.get(d)
      const o = p ? owners.get(p) : top
      if (off() || !o || k == docOf(location.href)) return
      const x = { _d: d, _v: v, _o: o, _t: setTimeout(() => held.get(k) == x && drop(k), 3e4) } as Held
      runWithOwner(o, () =>
        root((dispose) => {
          x._dispose = dispose
          try {
            ;[x._n, x._commit] = hold(() => component(comp, { get data() { return v } }))
          } catch (e) {
            dispose()
            throw e
          }
        }),
      )
      held.set(k, x)
      if (held.size > 2) drop(held.keys().next().value!)
    } catch {
      // (a failed load or setup is the navigation's to report, if the user goes there)
    } finally {
      busy.delete(k)
    }
  }

  const link = (e: { target: EventTarget | null }) => {
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null
    a && !a.matches('[data-no-router],[download],[target]:not([target=_self])') && go(a.href)
  }
  // (on the document: before the router's own prefetch, on the window, so the load it starts is seen)
  document.addEventListener('mouseover', link)
  const io = self.IntersectionObserver && new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && link(e)))
  // the links in view after each navigation (the router's commit is done by then)
  root(() => {
    let last: unknown
    const scan = () => io && document.querySelectorAll('a[href]').forEach((a) => io.observe(a))
    const each = () => {
      const now = r.route()
      now != last && ((last = now), setTimeout(() => idle(scan)))
    }
    effect(each)
  })
  nav.connection?.addEventListener?.('change', () => off() && clear())
  try {
    new (globalThis as any).PressureObserver((rs: any[]) => rs.some((x) => x.state == 'critical') && clear()).observe('cpu').catch(() => {})
  } catch {
    // (no Compute Pressure API)
  }
  return view
}
