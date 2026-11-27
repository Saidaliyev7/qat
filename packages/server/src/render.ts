// SPDX-License-Identifier: MIT
/**
 * A server pass (DESIGN.md §2): one synchronous render of the app into `SNode`s inside a
 * per-request owner root, with its own load cache and route. `mount`, `effect` and `idle` never
 * run: the pass throws out of the outer `component()` before its mount scope flushes.
 */
import { type Content, component, insert, provide, root, setRenderer } from '@qatjs/core'
import { LoadCache, type LoadOptions, createCache, keyOf, resumeLoads } from '@qatjs/load'
import { type Resolution, serve } from '@qatjs/router/server'
import { type Context, type Instance, type LoadRecord, current, setCurrent } from './context'
import { ELEMENT, SNode, matches, serialize } from './dom'
import { container, string } from './renderer'
import { lifetime, lookup, revalidate, save } from './cache'

const STOP = {}

/** the cache key of a load: its `key`, or the page and its position */
function cacheKey(ctx: Context, o: LoadOptions, id: number) {
  let k = o.key
  while (typeof k === 'function') k = (k as () => unknown)()
  return k === undefined ? ctx.url.pathname + '#' + id : 'k' + keyOf(k)
}

// every load of a pass asks here how to start (positional ids: creation order)
resumeLoads((fn, o) => {
  const ctx = current()
  if (!ctx) return
  const id = ctx.n++
  const r: LoadRecord = (ctx.loads[id] ??= { options: o })
  if (o.cache === 'user' && ctx.mode === 'static') return (r.user = true), [2]
  if (r.done) return [0, r.done[0], r.done[1]]
  const life = lifetime(o.cache)
  const key = life === null ? '' : cacheKey(ctx, o, id)
  if (life !== null && !r.p) {
    const hit = lookup(key, life)
    if (hit) {
      // fresh, or stale: shown now, refreshed for the next request
      if (hit.stale) revalidate(key, () => fn({ signal: new AbortController().signal }))
      r.done = [hit.data]
      return [0, hit.data, undefined]
    }
  }
  return [
    1,
    (c) => {
      if (r.p) return r.p
      const p = (r.p = Promise.resolve(fn(c)))
      p.then(
        (v) => {
          r.done = [v]
          if (life !== null) save(key, v, life)
          ctx.settled?.(id)
        },
        (x) => {
          r.done = [undefined, x]
          ctx.settled?.(id)
        },
      )
      return p
    },
  ]
})

/**
 * Render `app` (a component function, a router, anything `render()` takes) into a server container,
 * with the same nodes as `render(app, container)` in the browser: a range holding the content.
 */
export function pass(ctx: Context, app: () => Content): SNode {
  setRenderer(string)
  const el = container()
  const prev = current()
  setCurrent(ctx)
  ctx.n = 0
  ctx.forms = []
  ctx.remotes = []
  ctx.head = []
  ctx.instances = []
  ctx.stack = []
  try {
    const run = () =>
      component(
        () =>
          root((dispose) => {
            ctx.dispose = dispose
            provide(LoadCache, createCache())
            // render()'s range: fragment, two comments, the content before the second
            const f = string.fragment()
            const s = string.comment()
            const e = string.comment()
            string.insert(f, s, null)
            string.insert(f, e, null)
            insert(f, app(), e)
            string.insert(el as any, f, null)
            throw STOP
          }),
        {},
      )
    ctx.route ? serve(ctx.route, run) : run()
  } catch (x) {
    if (x !== STOP) throw x
  } finally {
    setCurrent(prev)
  }
  return el
}

/**
 * Render `app` for `ctx`: a pass, and again once the `stream: 'critical'` loads have settled (the
 * other loads keep their first request). Returns the container.
 */
export async function renderApp(ctx: Context, app: () => Content): Promise<SNode> {
  let el = pass(ctx, app)
  const critical = ctx.loads.filter((r) => r.options.stream === 'critical' && r.p && !r.done)
  if (critical.length) {
    await Promise.allSettled(critical.map((r) => r.p))
    ctx.dispose?.()
    el = pass(ctx, app)
  }
  return el
}

// ---------------------------------------------------------------- deferred and static ranges

/** the nodes from `a` to `b` (siblings) */
function span(a: SNode, b: SNode) {
  const out: SNode[] = []
  for (let n: SNode | null = a; n; n = n.nextSibling) if ((out.push(n), n === b)) break
  return out
}
const within = (nodes: SNode[], el: SNode) => {
  for (let x: SNode | null = el; x; x = x.parentNode) if (nodes.includes(x)) return true
  return false
}
const each = (n: SNode, fn: (el: SNode) => void) => {
  if (n.nodeType === ELEMENT) fn(n)
  for (let c = n.firstChild; c; c = c.nextSibling) each(c, fn)
}

/** a component the compiler marked pure (no state, handlers, effects, loads or context), with plain props */
const pure = (i: Instance, nodes: SNode[]): boolean => {
  if (!i.comp?.qp || !i.first) return false
  for (const k in i.props) {
    const d = Object.getOwnPropertyDescriptor(i.props, k)!
    if (d.get || typeof d.value === 'function') return false
  }
  let ok = true
  for (const n of nodes) each(n, (el) => el.interactive && (ok = false))
  return ok && i.kids.every((k) => k.first && pure(k, span(k.first, k.last!)))
}

/**
 * Mark the ranges the browser does not resume at once (DESIGN.md §5): with `resume: [selectors]`,
 * components holding none of the listed elements (resumed later; their interactive elements get
 * `aria-busy`); in island mode, pure components (never resumed).
 */
export function markRanges(ctx: Context, root: SNode, o: { resume?: string[]; island?: boolean }) {
  const listed: SNode[] = []
  if (o.resume?.length) each(root, (el) => o.resume!.some((s) => matches(el, s)) && listed.push(el))
  const visit = (list: Instance[]) => {
    for (const i of list) {
      if (!i.first) {
        visit(i.kids)
        continue
      }
      const nodes = span(i.first, i.last!)
      if (o.island && pure(i, nodes)) {
        i.first._qs = [i.n0, i.n1, 's']
        i.last!._qe = true
        continue
      }
      if (o.resume?.length && !listed.some((el) => within(nodes, el))) {
        i.first._qs = [i.n0, i.n1]
        i.last!._qe = true
        for (const n of nodes) each(n, (el) => el.interactive && el.setAttribute('aria-busy', 'true'))
        continue
      }
      visit(i.kids)
    }
  }
  visit(ctx.instances)
}

// ---------------------------------------------------------------- state

/**
 * An error as the browser receives it: its name, its message, and its `status` when it has one —
 * what a catch page reads to say "not found" where it would say "did not load" (the server's page
 * said the first, and the page it resumed into the second: D351). Nothing else an error carries
 * leaves the server.
 */
export const errorOf = (x: any) => ({ name: x?.name ?? 'Error', message: x?.message ?? String(x), ...(typeof x?.status == 'number' ? { status: x.status } : {}) })
/** the mark of a value JSON has no place for (a private-use character): `@qatjs/resume` reads it back */
const X = '\uE000'

/**
 * JSON, with the values a load gives that JSON loses: a Date (it arrived a string, and
 * `data.when.getFullYear()` threw in the resumed page), a Map and a Set (an empty object each),
 * a BigInt (it threw: the page was a 500), NaN and the infinities (null), -0, and an `undefined`
 * in an array (D355). Each is a marked string — or, a Map or a Set, a marked array — which
 * `@qatjs/resume` makes the value of again. What stays lost is what JSON never carried and a
 * page never should: a class's methods, a function, the sameness of two references.
 */
export const encode = (v: unknown): string =>
  JSON.stringify(v ?? null, function (this: any, k, value) {
    const raw = this[k]
    if (raw instanceof Date) return X + 'd' + raw.getTime()
    if (typeof raw == 'bigint') return X + 'n' + raw
    if (typeof raw == 'number' && (raw !== raw || raw - raw !== 0 || Object.is(raw, -0))) return X + (raw !== raw ? 'N' : raw > 0 ? 'I' : raw < 0 ? 'i' : 'z')
    if (raw === undefined && Array.isArray(this)) return X + 'u'
    if (raw instanceof Map) return [X + 'm', ...raw]
    if (raw instanceof Set) return [X + 's', ...raw]
    // (a text that begins with the mark itself: marked as text)
    if (typeof raw == 'string' && raw[0] == X) return X + 't' + raw
    return value
  })

/** `encode`, safe inside <script> */
export const json = (v: unknown) => encode(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

/** can it be sent — or does it hold itself? (said once, with what it is: the page is sent without it, and the browser loads it) */
export const sendable = (v: unknown, what: string): boolean => {
  try {
    encode(v)
    return true
  } catch (e) {
    console.error(`@qatjs/server: ${what} cannot be sent to the browser (${(e as Error).message.split('\n')[0]}): the page is sent without it, and the browser loads it itself`)
    return false
  }
}
export const settledOf = (r: LoadRecord) => (r.done![1] !== undefined ? [null, errorOf(r.done![1])] : [r.done![0]])

/**
 * What the browser resumes with (DESIGN.md §5): `l` the settled loads by id, `p` the pending ones
 * (their data is streamed), `d` the route data by level loader, `m` the chain's modules, `s` a
 * page rendered as `'static'`.
 */
export function stateOf(ctx: Context, modules: [number | string, string][], res: Resolution | null) {
  const l: Record<number, unknown> = {}
  const p: number[] = []
  ctx.loads.forEach((r, id) => {
    if (r.user) return
    if (r.done) sendable(r.done[0], `the value of load #${id}`) && (l[id] = settledOf(r))
    else if (r.p) p.push(id), (r.late = true)
  })
  const d: Record<number | string, unknown> = {}
  const late: (number | string)[] = []
  res?.info.forEach((def, i) => {
    const n = def.n
    const r = res.settled[i]
    if (n === undefined || !def.load) return
    if (def.defer || !r) late.push(n)
    else if (r.length > 1) d[n] = [null, errorOf(r[1])]
    else if (sendable(r[0], `the data of route level ${n}`)) d[n] = [r[0]]
  })
  // (`s`: a page rendered once for its path, whatever query it is opened with — its loads start
  // with these values and then load for what the URL says, D351)
  return { l, p, d, dp: late, m: modules, ...(ctx.mode === 'static' ? { s: 1 } : {}) }
}

/** the markup of the app container's content, with the ranges' comments */
export function appHTML(el: SNode) {
  return serialize(el).replace(/^<div>|<\/div>$/g, '')
}
