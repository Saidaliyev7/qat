// SPDX-License-Identifier: MIT
/**
 * `@qatjs/resume/delta`: delta navigation (packages/server/DESIGN.md §7). A build with server-rendered
 * routes imports its route table's wrappers from here. On a client-side navigation to a
 * server-rendered page, the route loads of the chain ask the server once, with
 * `Accept: application/qat-delta`, for what changed: the route data the client does not have yet,
 * the new subtree's loads, and its HTML when its definition changed. The commit then runs as a
 * claim pass — the new instances claim the DOM already on the page (`/users/1` → `/users/2`: only
 * the nodes bound to changed values are touched) or the server's HTML of the new subtree (a
 * layout change) — inside the router's own transition, so a view transition still runs.
 *
 * Without a delta (no server state, a 204, an error, a page that is `keep` or `speculate`, a
 * navigation that is not the one the delta was for) the route loads run as they always do.
 */
import { dom, onCleanup, untrack } from '@qatjs/core'
import { F, H, S, begin, claim, claimingNow, close as shut, doomed, finish, isC, mine, parse, peek, placed, routeLoad as first, setPut, take } from './claim'

export { route } from './claim'

type N = any
type Delta = { u: string; f: string; t: number; k?: number; r?: 1; h?: string; d: Record<number, any>; l: Record<number, any>; n: number[] }
const W: any = self
const D = document
const noop = () => {}

/** the app's router: what is on the page (`untrack(router.route).url`) */
let router: any
/** routes.js: `export default __qat_app(router({ … }))` */
export const app = <T>(r: T): T => (router = r)

// ---------------------------------------------------------------- the claim renderer, for any DOM
//
// What the browser renders must be claimable by a later delta, as the server's markup is: comments
// carry the protocol's tags (`[` `]` a range, `|` a row start), a text node is claimed as it is (the
// server's `,` marker is gone once claimed), an attribute is written only when it changes, and a
// direct listener goes with its owner (a claimed node outlives the instance that made it).

let last: N
let prev: N
/** a delta's claim pass is running */
let delta = 0
/** what a delta's pass made fresh: never swept */
let born = new WeakSet<N>()
const made = (n: N): N => (delta && (n.nodeType == 11 ? n.childNodes.forEach((c: N) => born.add(c)) : born.add(n)), (prev = last), (last = n))
const R = { ...claim }
/**
 * (a delta's pass) what a claimed template or range opened: its last run is a stop, so content made
 * in it never claims what lies past it — a different structure renders fresh. A text that is all
 * of a range or of an element is the core's to update in place (it never claims it): it is kept.
 */
const opened = (f: N, one: N, stop?: N) => {
  if (!delta || !f) return
  for (const r of f.r) r.n?.nodeType == 3 && r.n.nextSibling == r.e && one(r) && mine.add(r.n)
  stop && f.r.push({ n: D.createComment(''), e: null })
}
claim.template = (h, s) => {
  const t = R.template(h, s)
  return () => {
    const n = made(t())
    F.at(-1)?.o == n && opened(F.at(-1), (r: N) => r.e == null)
    return n
  }
}
claim.fragment = () => made(R.fragment())
claim.comment = () => {
  const c: N = R.comment()
  // the second of two fresh comments right after a fragment: a range; any other, a row start
  if (!c.data) isC(last, '|') && !last.parentNode && prev?.nodeType == 11 ? ((last.data = '['), (c.data = ']')) : (c.data = '|')
  else F.at(-1)?.r[0]?.e == c && opened(F.at(-1), () => 1, 1)
  return made(c)
}
claim.text = (v) => {
  const n = delta && peek()
  if (n?.nodeType != 3) return made(R.text(v))
  take(n).data != v && (n.data = '' + v)
  return made(n)
}
claim.setAttribute = (e, k, v) => (v == null ? e.hasAttribute(k) : e.getAttribute(k) !== '' + v) && R.setAttribute(e, k, v)
claim.setProperty = (e: N, k, v) => (delta && (k == 'value' || k == 'checked') ? e[k] !== v && (e[k] = v) : R.setProperty(e, k, v))
claim.listen = (e, k, f, o) => (R.listen(e, k, f, o), onCleanup(() => e.removeEventListener(k, f, o)))

/**
 * Inserting while claiming. What a fragment records keeps the DOM's order (before `b`, else last):
 * fresh content in a fresh range — common once the DOM is the old page's — stays inside it.
 */
const put = (p: N, n: N, b: N): unknown => {
  const k = p.k
  const at = () => k?.splice(k.includes(b) ? k.indexOf(b) : k.length, 0, n)
  if (mine.has(n)) return placed(p, n, b) && at()
  if (n.k) {
    shut(n)
    // a claimed range comes back whole: what lies between its markers too — claimed, or made for it (claim.ts' put: `q`)
    const a = n.k[0]
    const z = n.k.at(-1)
    if (mine.has(a) && mine.has(z)) for (let x = a; x && x != z; x = x.nextSibling) (mine.has(x) || x.q) && doomed.delete(x)
    if (k) return n.k.forEach((x: N) => put(p, x, b))
    // a fresh node goes before the next claimed one, else before `b`
    return n.k.forEach((x: N, i: number) => put(p, x, n.k.slice(i + 1).find((y: N) => mine.has(y) && y.parentNode == p) ?? b))
  }
  at()
  n.q = 1
  dom.insert(p, n, b)
}
setPut(put)

/** closing a frame sweeps what it left unclaimed: a delta's DOM is the old page's, not the new one's */
const sweep = (f: N) => {
  for (const r of f.r.slice(f.i)) for (let x = r.n; x && x != r.e; x = x.nextSibling) mine.has(x) || born.has(x) || doomed.add(x)
}
const close = (n: N) => {
  const i = F.findIndex((f) => f.o == n)
  i < 0 || F.splice(i).forEach(delta ? sweep : noop)
}

/** level k's content: the router's range in the container for level 0, else the k-th nested outlet's children */
function level(k: number): [N, N, N[]] | undefined {
  let c: N = D.getElementById(S.r)
  for (let i = 0; i < k && c; i++) c = c.querySelector('qat-outlet')
  if (!c) return
  const out: N[] = []
  let n = k ? c.firstChild : c.firstChild?.nextSibling?.nextSibling
  for (let d = 0; n; n = n.nextSibling) {
    if (!k && isC(n, ']') && !d--) break
    if (!k && isC(n, '[')) d++
    out.push(n)
  }
  return [c, n, out]
}

// ---------------------------------------------------------------- the commit

/** deltas by the URL they are for (one navigation each) */
const ready = new Map<string, Delta>()
const here = (): URL => untrack<any>(router.route).url
const path = (u: URL | Location) => u.pathname + u.search

/** the router's commit for a delta: the transition's task, run as a claim pass */
function commit(d: Delta, f: () => unknown) {
  const at = d.k == null ? 0 : level(d.k)
  if (!at || at[2].some((n) => H.b(n))) return f()
  const [c, end, old] = at
  let nodes: N[] = d.r ? old : []
  if (d.h != null) {
    const t = D.createElement('template')
    t.innerHTML = d.h
    nodes = [...t.content.childNodes]
    for (const n of nodes) c.insertBefore(n, old[0] ?? end)
  }
  // (the first page's state stays for what resumes later: @qatjs/resume/later)
  const { l, p } = S
  S.l = d.l
  S.p = []
  begin(nodes, close)
  born = new WeakSet()
  // (a different definition's DOM is not reused: it leaves now, so what mounts in the pass — a
  // <Head> choosing its winners — no longer sees it)
  d.r || old.forEach((n) => n.remove())
  delta = 1
  try {
    return f()
  } finally {
    F.forEach(sweep)
    delta = 0
    finish()
    S.l = l
    S.p = p
  }
}

/** a task that is the commit of the navigation a delta was fetched for: run now, claiming */
const own = (f: () => unknown) => {
  const d = ready.get(location.href.split('#')[0])
  if (!d || d.f != path(here()) || Date.now() - d.t > 3e4) return
  ready.clear()
  return Promise.resolve(commit(d, f))
}
let shadowed = 0
function shadow() {
  if (shadowed++) return
  const s = W.scheduler
  const post = s?.postTask
  if (post) s.postTask = (f: () => void, o: unknown) => own(f) ?? post.call(s, f, o)
  else W.scheduler = { postTask: (f: () => void) => own(f) ?? new Promise((r) => (W.requestIdleCallback ?? setTimeout)(() => r(f()))) }
}

// ---------------------------------------------------------------- the request

/** the hash @qatjs/server computes over a value's JSON */
const hash = (s: string) => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}
/** the route data each level got last (by loader number) */
const had = new Map<number, unknown>()
const keep = (n: number, v: unknown) => (Promise.resolve(v).then((x) => had.set(n, x), noop), v)
/** a navigation's (or a prefetch's) route loads: one request for all of them */
const groups = new WeakMap<AbortSignal, { c: [number, string | 0 | undefined][]; p: Promise<Delta | null> }>()

/** a value as the text both sides hash; one that has no JSON (a BigInt) is no hash, and is sent again */
const text = (v: unknown) => {
  try {
    return JSON.stringify(v ?? null)
  } catch {
    return ''
  }
}

async function ask(c: [number, string | 0 | undefined][], a: any): Promise<Delta | null> {
  const to = c.at(-1)![1]
  if (!to || !router) return null
  const u = new URL(to.replace(/:(\w+)/g, (_, k) => encodeURIComponent(a.params[k])), location.href)
  u.search = '' + a.query
  // (the page's own URL too: a link to it prefetched on hover gets its route data from the server)
  const from = path(here())
  ready.delete(u.href)
  const n = c.filter(([n]) => had.has(n)).map(([n]) => n)
  try {
    // (the build this page runs, when its shell names one: the server of another build — a deploy
    // since the page was opened — sends no delta, whose markup and load values, by position, are
    // its own build's, and the browser renders the route itself)
    const r = await fetch(u, { headers: { accept: 'application/qat-delta', 'x-qat-from': from, 'x-qat-have': n.map((n) => n + ':' + hash(text(had.get(n)))).join(), 'x-qat-build': (D.querySelector('meta[name=qat-version]') as N)?.content ?? '' }, signal: a.signal })
    if (!r.headers.get('content-type')?.includes('qat-delta')) return null
    const d: Delta = { ...parse(await r.text()), u: u.href, f: from, t: Date.now(), n }
    shadow()
    ready.set(u.href, d)
    return d
  } catch {
    return null
  }
}

/**
 * A route level's load (`__qat_load(n, load, path)`): `path` is the page's pattern when the page
 * may navigate by delta (server-rendered, not `keep`, not `speculate`), `0` when it may not.
 */
export const routeLoad = <A, T>(n: number, load?: (args: A) => T, to?: string | 0) => {
  const one = load && first(n, load)
  return (a: any): unknown => {
    // the first navigation: the server's own state
    if (claimingNow() || !S) return keep(n, one?.(a))
    let g = groups.get(a.signal)
    if (!g) {
      const c: [number, string | 0 | undefined][] = []
      groups.set(a.signal, (g = { c, p: Promise.resolve().then(() => ask(c, a)) }))
    }
    g.c.push([n, to])
    return g.p.then((d) => keep(n, !d ? load?.(a) : n in d.d ? (d.d[n][1] ? Promise.reject(Object.assign(Error(d.d[n][1].message), d.d[n][1])) : d.d[n][0]) : d.n.includes(n) ? had.get(n) : load?.(a)))
  }
}
