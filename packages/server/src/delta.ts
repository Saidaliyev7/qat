// SPDX-License-Identifier: MIT
/**
 * Delta navigation (DESIGN.md §7): a client-side navigation between server-rendered routes asks
 * with `Accept: application/qat-delta` and gets one JSON object instead of making its own data
 * requests and rendering from scratch:
 *
 *   { v: 1, k?, r?, h?, d: { [loader]: [data] | [null, error] }, l: { [id]: [data] | [null, error] } }
 *
 * - `d`: the route data of the chain's levels, by loader number, *except* those the client already
 *   has (`x-qat-have: n:hash,…`, the hash of the value's JSON): only changed values travel;
 * - `k`: the first level that renders anew (absent: none does, only route data changed);
 * - `r: 1`: that level has the same definition (`/users/1` → `/users/2`): the client claims its
 *   current DOM again, so only the nodes bound to changed values are touched;
 * - `h`: else the HTML of that level's new subtree (the server's protocol markup), claimed as on a
 *   first resume. Left out when it would cost more than rendering it in the browser (`HTML_MAX`);
 * - `l`: the loads of the new subtree by position, counted from the start of level `k`.
 *
 * A 204 means no delta (a client route, a redirect, an error, a guard, `speculate`/`keep`, a page
 * of another build than the server's — `x-qat-build`): the
 * browser renders as it always does. A value that is not shared (`cache: 'user'`, no policy, the
 * route data) makes the response `private, no-store`; the per-signal cache is applied as on a full
 * render, so a `user` value never comes from a shared cache.
 */
import { type Router, levelOf, peek, resolve } from '@qatjs/router/server'
import { context } from './context'
import { skewed } from './document'
import { COMMENT, ELEMENT, type SNode, serialize } from './dom'
import { encode, errorOf, pass, renderApp, sendable, settledOf } from './render'
import { lifetime } from './cache'

/** above this many characters, the new subtree's HTML is left out: the browser renders it from `l` */
export const HTML_MAX = 24_000
/** how long a delta waits for the loads of its pass (ms; capped by the handler's `timeout`) */
export const DELTA_WAIT = 2_000

/** the hash both sides compute over a value's JSON (32-bit, base 36) */
export function hashOf(json: string): string {
  let h = 0
  for (let i = 0; i < json.length; i++) h = (h * 31 + json.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

const VARY = 'accept, x-qat-from, x-qat-have, x-qat-build'
const none = () => new Response(null, { status: 204, headers: { vary: VARY } })
const isC = (n: SNode | null, d: string) => n?.nodeType === COMMENT && n._k === d

/** the first element named `tag` under `n` (document order) */
function find(n: SNode, tag: string): SNode | null {
  for (let c = n.firstChild; c; c = c.nextSibling) {
    if (c.nodeType !== ELEMENT) continue
    if (c.localName === tag) return c
    const f = find(c, tag)
    if (f) return f
  }
  return null
}

/**
 * The nodes level `k` rendered: the router's range in the app container for level 0, else the
 * children of the k-th nested `<qat-outlet>` (the same walk @qatjs/resume/delta does in the browser).
 */
export function levelNodes(root: SNode, k: number): SNode[] | null {
  let c: SNode | null = root
  for (let i = 0; i < k && c; i++) c = find(c, 'qat-outlet')
  if (!c) return null
  const out: SNode[] = []
  let n = k ? c.firstChild : c.firstChild?.nextSibling?.nextSibling ?? null
  for (let d = 0; n; n = n.nextSibling) {
    if (!k && isC(n, ']') && !d--) break
    if (!k && isC(n, '[')) d++
    out.push(n)
  }
  return out
}

interface Options {
  app: Router | ((props: any) => unknown)
  mode?: string
  timeout?: number
  /** the build this server's code is of, and the shell it renders into (`createHandler`'s options) */
  build?: string
  template?: string
}

/**
 * Is the page that asks of another build than this server? A delta is this build's markup and its
 * loads' values by position, claimed by the page's JavaScript: a tab opened before a deploy asks
 * the server of the next one (it says which build it runs, `x-qat-build`: its page's
 * `<meta name="qat-version">`), and a server beside another build's files answers pages of that
 * build. Neither gets a delta — a 204, and the browser renders the route as it does without one.
 * A page that names no build, or a server that knows none (`build`), is answered as before.
 */
const stale = (o: Options, request: Request) => {
  const page = request.headers.get('x-qat-build')
  return !!o.build && (!!skewed(o) || (!!page && page !== o.build))
}

/** answer a delta request for `url` (see the header) */
export async function deltaResponse(o: Options, request: Request, url: URL): Promise<Response> {
  const app = o.app as Router
  if (typeof app !== 'function' || !('navigate' in app)) return none()
  const opts: any = peek(app, url)
  const mode = opts?.mode ?? o.mode ?? 'client'
  if (mode === 'client' || opts?.speculate || opts?.keep) return none()
  const res = await resolve(app, url, request.signal, false, request)
  if (res.status !== 200 || res.location) return none()
  await Promise.allSettled(res.data)
  const from = request.headers.get('x-qat-from')
  const at = from === null ? null : levelOf(app, new URL(from, url), res)

  const ctx = context(url, request)
  ctx.route = res
  ctx.mode = mode
  const starts: number[] = []
  res.on = (i) => (starts[i] = ctx.n)
  const view = app as unknown as () => any
  let el = await renderApp(ctx, view)
  // the loads still open are waited for (bounded) and the pass run again with their values (a load
  // another's data reveals comes in the next pass)
  const until = Date.now() + Math.min(o.timeout ?? 1e4, DELTA_WAIT)
  for (let i = 0; i < 4; i++) {
    const open = ctx.loads.filter((r) => r.p && !r.done)
    const left = until - Date.now()
    if (!open.length || left <= 0) break
    let t: any
    await Promise.race([Promise.allSettled(open.map((r) => r.p)), new Promise((r) => (t = setTimeout(r, left)))])
    clearTimeout(t)
    ctx.dispose?.()
    el = pass(ctx, view)
  }

  const body: Record<string, unknown> = { v: 1 }
  // route data, but what the client already has
  const have = new Map((request.headers.get('x-qat-have') ?? '').split(',').map((x) => x.split(':') as [string, string]))
  const d: Record<string, unknown> = {}
  let shared = true
  let lost = false
  res.levels.forEach((L, i) => {
    const s = res.settled[i]
    if (L.n === undefined || !s) return
    if (res.info[i]?.load) shared = false
    if (s.length > 1) return void (d[L.n] = [null, errorOf(s[1])])
    // (a value that cannot be sent: no delta — the browser, asked again, loads the route itself)
    if (!sendable(s[0], `the data of route level ${L.n}`)) return (lost = true)
    if (have.get('' + L.n) !== hashOf(encode(s[0]))) d[L.n] = [s[0]]
  })
  body.d = d
  // the new subtree: its loads by position from its start, and its HTML when the definition changed
  const l: Record<number, unknown> = {}
  if (at) {
    const base = starts[at.k] ?? ctx.n
    body.k = at.k
    ctx.loads.forEach((r, id) => {
      if (id < base || !r.done || r.user) return
      l[id - base] = settledOf(r)
      if (r.options.cache === 'user' || lifetime(r.options.cache) === null) shared = false
    })
    if (at.same) body.r = 1
    else {
      const nodes = levelNodes(el, at.k)
      const h = nodes?.map((n) => serialize(n)).join('')
      if (h !== undefined && h.length <= HTML_MAX) body.h = h
    }
  }
  body.l = l
  ctx.dispose?.()
  for (const k in l) sendable((l as any)[k]?.[0], `the value of load #${k}`) || delete (l as any)[k]
  if (lost) return new Response(null, { status: 204 })
  return new Response(encode(body), {
    headers: {
      'content-type': 'application/qat-delta+json',
      vary: VARY,
      // per request unless every value in it is shared (a static route of shared loads)
      'cache-control': shared && mode === 'static' ? 'public, max-age=0, must-revalidate' : 'private, no-store',
    },
  })
}

/**
 * `handler` answering delta requests too (`qatjs compress`'s server entry wraps its handler with it;
 * `@qatjs/server`'s own entry stays as it is).
 * @example export const handler = withDelta(createHandler(options), options)
 */
export const withDelta =
  (handler: (request: Request) => Promise<Response>, o: Options) =>
  (request: Request): Promise<Response> =>
    !request.headers.get('accept')?.includes('application/qat-delta') ? handler(request) : stale(o, request) ? Promise.resolve(none()) : deltaResponse(o, request, new URL(request.url)).catch((e) => (console.error(e), none()))
