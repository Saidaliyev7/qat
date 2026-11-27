// SPDX-License-Identifier: MIT
/**
 * The claim renderer and the boot of `@qatjs/resume` (see index.ts and packages/server/DESIGN.md §5).
 * `later.ts` (prioritized resume, island) and `element.ts` (Declarative Shadow DOM) build on what
 * this module exports; they are separate entries, loaded only by the builds that use them.
 */
import { type Renderer, dom, setRenderer } from '@qatjs/core'
import { Portal as corePortal } from '@qatjs/core/portal'
import { resumeLoads } from '@qatjs/load'

type N = any
/** a run of server siblings still to claim: from `n` up to `e` (exclusive; null: the parent's end) */
type Run = { n: N; e: N }
/** what a claimed template or range opened: its runs, and the node whose insertion closes it */
type Frame = { r: Run[]; i: number; o: N }

const D = document
const W: any = self
const st = D.getElementById('qat-state')
/** the mark of a value JSON has no place for (`encode`, @qatjs/server) */
const X = '\uE000'
/**
 * What the server sent, with the values JSON loses made again: a Date, a Map, a Set, a BigInt,
 * NaN, the infinities, -0, an `undefined` in an array (D355 — a Date arrived a string, and the
 * resumed page threw where the server's had shown a year). A text without the mark is plain JSON.
 */
export const parse = (text: string): any =>
  text.includes(X)
    ? JSON.parse(text, (_, v) => {
        if (typeof v == 'string' && v[0] == X) {
          const rest = v.slice(2)
          // (`m` and `s` head a Map's and a Set's array, read below; `u` is undefined: not in the list)
          return { d: new Date(+rest), n: v[1] == 'n' && BigInt(rest), N: NaN, I: 1 / 0, i: -1 / 0, z: -0, t: rest, m: v, s: v }[v[1]]
        }
        return v?.[0]?.[0] == X && typeof v != 'string' ? (v[0][1] == 'm' ? new Map(v.slice(1)) : new Set(v.slice(1))) : v
      })
    : JSON.parse(text)
/** the server state: l settled loads, p pending ones, d route data, dp deferred route data, m modules, r root id */
const S: any = st && parse(st.textContent!)

let F: Frame[] = []
let claiming = false
/** load counter (positional ids) */
let ln = 0
/** the renderer call before this one: 'f' a fragment, 's' a claimed range start, 'x' an unclaimed one */
let lastOp: N = 0
let start: N = null
let lastFrag: N = null
/** list row markers passed, in order (each row takes the oldest) */
const rows: N[] = []
let mine = new WeakSet<N>()
/**
 * What a block removed while claiming: gone at the end of the pass, unless inserted again (a block
 * clears its range, then puts its new content in: the same claimed nodes) or, for a server node
 * nobody claimed yet, claimed meanwhile
 */
let doomed = new Set<N>()
/** protocol comments to drop at the end of the pass */
let trash: N[] = []
let ov: [N, string][] = []
/** what later.ts plugs in: whether an event's target is not resumed yet, and what runs after the first pass */
export const H: { b: (t: N) => boolean; e: () => void } = { b: () => false, e: () => {} }
/** the route modules the first navigation is importing: the first pass waits for them */
const waiting: Promise<unknown>[] = []
const waits = new Map<string, (v: unknown) => void>()
const used = new Set<number>()

export const isC = (n: N, d?: string) => n?.nodeType == 8 && (d == null || n.data == d)
// (what the server sent of it: its name, and its status when it had one — errorOf, @qatjs/server)
const err = (e: any) => Object.assign(Error(e.message), e)
/** one-shot getters: the compiled walk sees the template's shape (gone at the next renderer call) */
const flush = () => {
  for (const [n, k] of ov) delete n[k]
  ov = []
}
const shape = (n: N, k: string, to: N) => {
  Object.defineProperty(n, k, { configurable: true, get: () => (delete n[k], to) })
  ov.push([n, k])
}

/** the next node to claim (exhausted runs and frames are left behind), or null */
export function peek(): N {
  for (;;) {
    let f = F.at(-1)
    // nothing open: content created after an await (the router's first commit) claims what its
    // block removed while it was empty — the first run of server nodes still doomed
    if (!f) {
      let d: N
      for (const n of doomed) if (!mine.has(n) && !n.t && n.isConnected) (d ??= n)
      if (!d) return null
      let e = d
      // (each doomed node is offered once: `t`, tried)
      while (e && doomed.has(e)) (e.t = 1), (e = e.nextSibling)
      F.push((f = { r: [{ n: d, e }], i: 0, o: 0 }))
    }
    const r = f.r[f.i]
    if (!r) {
      // (a row marker still waiting belongs to this frame: the list's last row asks for it next,
      // not for what follows the list)
      if (rows[0]?.f == f) return null
      F.pop()
      continue
    }
    // (a list row's start marker: its row's nodes are made before it is, so it waits aside)
    for (; r.n && r.n != r.e && (mine.has(r.n) || isC(r.n, '|')); r.n = r.n.nextSibling) !mine.has(r.n) && !rows.includes(r.n) && rows.push(r.n) && (r.n.f = f)
    if (r.n && r.n != r.e) return r.n
    f.i++
  }
}
export const run = (): Run => {
  const f = F.at(-1)!
  return f.r[f.i]
}
export const take = (n: N) => (mine.add(n), (run().n = n.nextSibling), n)
/** close the frames up to the one `n` opened (delta.ts swaps in one that also sweeps what they left) */
let close = (n: N) => {
  const i = F.findIndex((f) => f.o == n)
  if (i >= 0) F.length = i
}
/** the end of the range starting at `s` */
const end = (s: N) => {
  for (let n = s.nextSibling, d = 0; n; n = n.nextSibling)
    if (isC(n, '[')) d++
    else if (isC(n, ']') && !d--) return n
}

/**
 * `ref` (the template) against the server's `srv`: same tags, static attributes and text; the hole
 * contents (before a marker, or the children of an element empty in the template) become runs.
 */
function match(ref: N, srv: N, runs: Run[]): boolean {
  for (const a of ref.attributes) if (a.name != 'class' && srv.getAttribute(a.name) != a.value) return false
  // dynamic classes come back from their bindings
  const c = ref.getAttribute('class')
  c != srv.getAttribute('class') && (c == null ? srv.removeAttribute('class') : srv.setAttribute('class', c))
  let s = srv.firstChild
  let prev: N = null
  // (a defined custom element's children are its own — a federation remote's widget renders them —
  // and are never claimed: left as a run, they would hold up the runs after them)
  if (!ref.firstChild) return s && !customElements.get(srv.localName) && runs.push({ n: s, e: null }), true
  for (let r = ref.firstChild; r; r = r.nextSibling) {
    if (isC(r)) {
      const from = s
      for (let d = 0; s && !(isC(s, '') && !d); s = s.nextSibling) isC(s, '[') ? d++ : isC(s, ']') && d--
      if (!s) return false
      if (from != s) runs.push({ n: from, e: s }), shape(prev || srv, prev ? 'nextSibling' : 'firstChild', s)
    } else if (!s || s.nodeType != r.nodeType || (r.nodeType == 3 ? s.data != r.data : s.localName != r.localName || !match(r, s, runs))) return false
    prev = s
    s = s.nextSibling
  }
  return !s
}

/**
 * A fragment while claiming: it records what is put in it — claimed nodes stay where they are,
 * fresh ones go into it as usual — and inserting it places each where it belongs.
 */
export const frag = (k: N[] = []): N => {
  const f: N = dom.fragment()
  f.k = k
  Object.defineProperty(f, 'lastChild', { get: () => k.at(-1) ?? null })
  return f
}

/**
 * A claimed node is put under `p`. It stays where it is — when that is where it is put. Under
 * another parent — an element the browser made, in a branch that is not the server's: a component
 * in it took the server's node of the other arm, the same tag — it is moved there (it stayed
 * outside, beside its parent), and what its frames left unclaimed goes: the other arm's content,
 * which nothing here will make. (True for a fragment that records: the caller's to note.)
 */
export const placed = (p: N, n: N, b: N) => {
  doomed.delete(n)
  const i = F.findIndex((f) => f.o == n)
  if (i >= 0) {
    n.l = []
    for (const f of F.slice(i)) for (const r of f.r.slice(f.i)) for (let x = r.n; x && x != r.e; x = x.nextSibling) mine.has(x) || x.q || n.l.push(x)
  }
  close(n)
  if (p.k) return 1
  if (n.parentNode != p) n.l?.forEach((x: N) => doomed.add(x)), dom.insert(p, n, b)
}

let put = (p: N, n: N, b: N): unknown => {
  if (mine.has(n)) return placed(p, n, b) && p.k.push(n)
  if (n.k) {
    close(n)
    // a claimed range comes back whole: what lies between its markers too — the server's nodes it
    // claimed, and the ones made for it (`q`): a branch that is not the server's makes its own
    // content between the markers it claimed, and an element that clears itself before taking its
    // one child — a component's `{props.children}` — had doomed that content with the rest
    const a = n.k[0]
    const z = n.k.at(-1)
    if (mine.has(a) && mine.has(z)) for (let x = a; x && x != z; x = x.nextSibling) (mine.has(x) || x.q) && doomed.delete(x)
    if (p.k) return n.k.forEach((x: N) => put(p, x, null))
    // a fresh node goes before the next claimed one (that is here already), else before `b`
    return n.k.forEach((x: N, i: number) => put(p, x, n.k.slice(i + 1).find((y: N) => mine.has(y) && y.parentNode == p) ?? b))
  }
  if (p.k) p.k.push(n)
  n.q = 1
  dom.insert(p, n, b)
}

/** (delta.ts) its own `put` (a fragment's record in DOM order, which fresh content needs) */
export const setPut = (f: typeof put) => (put = f)

/**
 * The claim renderer: claims while a pass runs, the DOM renderer otherwise. (The one-shot getters a
 * template claim leaves are read by the compiled walk right after it — a forward walk reads each —
 * and dropped at the next claim and at the end of the pass.)
 */
const claim: Renderer = {
  ...dom,
  template(html, svg) {
    const clone = dom.template(html, svg)
    let ref: N
    return () => {
      lastOp = 0
      if (claiming) {
        flush()
        ref ??= clone()
        const n = peek()
        const runs: Run[] = []
        if (ref.nodeType == 1 && n?.localName == ref.localName && !/^(title|meta|base)$/.test(n.localName) && match(ref, n, runs)) return take(n), F.push({ r: runs, i: 0, o: n }), n
        flush()
      }
      return clone()
    }
  },
  text(v) {
    lastOp = 0
    const n = claiming && peek()
    if (!isC(n, ',')) return dom.text(v)
    take(n)
    let t = n.nextSibling
    // (an empty text cannot be written in HTML: it is made here)
    if (t?.nodeType != 3 || t == run().e) n.after((t = D.createTextNode('')))
    n.remove()
    take(t).data = '' + v
    return t
  },
  comment() {
    let c: N
    let op: N = 0
    if (claiming && lastOp == 'f') {
      // after a fragment: a range's start, or a list row's. A row asks for its marker once its nodes
      // are made — the next row's marker passed by then: two waiting, it is the row's, even when the
      // next server node is a range's start (the next row's branch: 14 C, the sidebar re-made its rows)
      const n = peek()
      if (!rows[1] && isC(n, '[')) (start = c = take(n)), (op = 's')
      else if ((c = rows.shift())) mine.add(c)
      else op = 'x'
    } else if (claiming && lastOp == 's' && (c = end(start))) {
      // a range's end: its interior is a frame of its own, closed when the range's fragment is inserted
      mine.add(c)
      run().n = c.nextSibling
      F.push({ r: [{ n: start.nextSibling, e: c }], i: 0, o: lastFrag })
    }
    lastOp = op
    return c ?? dom.comment()
  },
  fragment() {
    lastOp = 'f'
    return claiming ? (lastFrag = frag()) : dom.fragment()
  },
  insert: (p, n: N, b) => (claiming || n.k ? put(p, n, b) : dom.insert(p, n, b)),
  remove: (n: N) => (claiming && n.isConnected ? doomed.add(n) : dom.remove(n)),
  setProperty(e: N, k, v) {
    if (claiming) {
      // the element's server content is what it shows: its run is done
      if (k == 'textContent' || k == 'innerHTML') for (const f of F) for (const r of f.r) if (r.n?.parentNode == e && r.e == null) r.n = null
      // a list clearing its parent: the server's rows stay until they are claimed (or the pass ends)
      if (k == 'textContent' && v === '') return void e.childNodes.forEach((c: N) => doomed.add(c))
      // a field the user already changed keeps their value
      if ((k == 'value' && e.value != e.defaultValue) || (k == 'checked' && e.checked != e.defaultChecked)) return
    }
    e[k] !== v && dom.setProperty(e, k, v)
  },
}

/** what a pass leaves behind: removed server leftovers, closed frames */
function finish() {
  flush()
  for (const n of doomed) n.remove()
  for (const n of trash) n?.remove()
  doomed = new Set()
  trash = []
  F = []
  claiming = false
}

/** a claim pass over `nodes` (a deferred component, a shadow root), its loads counted from `a` */
export function pass(nodes: N[], a: number, fn: () => unknown) {
  const saved = [F, claiming, ln, doomed, trash] as const
  for (const x of nodes) mine.delete(x)
  F = [{ r: [{ n: nodes[0], e: nodes.at(-1)?.nextSibling ?? null }], i: 0, o: 0 }]
  claiming = true
  ln = a
  doomed = new Set()
  trash = []
  try {
    fn()
  } finally {
    finish()
    ;[F, claiming, ln, doomed, trash] = saved as any
  }
}

// ---------------------------------------------------------------- events

/** replay the queued events whose target has resumed (the inline bootstrap queued them) */
function replay() {
  const q: Event[] = W.__qatq ?? []
  for (const e of [...q])
    if (!H.b(e.target)) {
      q.splice(q.indexOf(e), 1)
      const t = e.target as N
      e.type == 'submit' ? t.requestSubmit?.((e as any).submitter) : t.dispatchEvent(new (e.constructor as any)(e.type, e))
    }
}

// ---------------------------------------------------------------- boot

const sched = Object.getOwnPropertyDescriptor(W, 'scheduler')

/**
 * The first pass ends once the router has committed — the task after the chain's modules arrive —
 * then leftovers go, events replay, and the later components resume in idle slices (≤ 8 ms, B8).
 */
const settle = (n = waiting.length): Promise<unknown> =>
  Promise.allSettled(waiting).then(() => new Promise((r) => setTimeout(r))).then(() => waiting.length > n && settle())
const endMain = () =>
  settle().then(() => {
    finish()
    sched ? Object.defineProperty(W, 'scheduler', sched) : delete W.scheduler
    delete (D as N).startViewTransition
    W.__qatr = H.b
    ended()
    replay()
    H.e()
  })

/**
 * A data chunk (`<script type="qat/data" id="qat-d…">`): `[data]` or `[null, error]`; undefined
 * when the page ended without it. Applied once the first pass is over (no block switches while it
 * claims); looked up by id, so a long page costs nothing to search.
 */
let ended: () => void
const over = new Promise<void>((r) => (ended = r))
const chunk = (id: string) => over.then(() => new Promise<any>((r) => (waits.set(id, r), scan())))
const value = (v: any, fallback: () => unknown) => (v ? (v[1] ? Promise.reject(err(v[1])) : v[0]) : fallback())
function scan() {
  for (const [id, r] of waits) {
    const s = D.getElementById('qat-d' + id)
    if (s || D.readyState != 'loading') waits.delete(id), r(s && parse(s.textContent!))
  }
}

if (S) {
  // (the chain's modules start loading now; the router asks for them too)
  for (const [, u] of S.m) import(/* @vite-ignore */ u).catch(() => {})
  new MutationObserver(scan).observe(D.body, { childList: true })
  D.addEventListener('DOMContentLoaded', scan)
  resumeLoads((fn, o) => {
    if (!claiming) return
    const id = ln++
    const l = S.l[id]
    // (a static page opened with a query: rendered once for its path, its loads' values are the
    // path's — shown first, as `then: 'user'` is, then loaded for what the URL says. /catalog?q=lamp
    // on a static host listed everything, D351)
    if (l) return o.then || (S.s && location.search) ? [3, l[0]] : [0, l[0], l[1] && err(l[1])]
    if (S.p.includes(id)) return [1, (c) => chunk('' + id).then((v) => value(v, () => fn(c)))]
    // (a 'user' load the server left out: a static page)
    if (o.cache == 'user') return [2]
  })
  // <Head> takes the server's head elements over
  for (const h of D.head.querySelectorAll('[data-qat-head]')) h.remove()
  // the router's first navigation commits at once: no background task, no view transition
  Object.defineProperty(W, 'scheduler', { configurable: true, writable: true, value: { postTask: (f: () => void) => Promise.resolve(f()) } })
  // (an own property, the prototype's hidden: its value undefined)
  Object.defineProperty(D, 'startViewTransition', { configurable: true })
  const root = D.getElementById(S.r)!
  F = [{ r: [{ n: root.firstChild, e: null }], i: 0, o: 0 }]
  claiming = true
  setRenderer(claim)
  // (the app's root range, inserted into the container, ends the first pass)
  const ins = claim.insert
  claim.insert = (p, n, b) => (ins(p, n, b), p == root && ((claim.insert = ins), endMain()))
}

/**
 * (delta.ts) a claim pass over the DOM already on the page: nothing claimed yet, `nodes` first in
 * line (doomed: claimed by what the pass renders, else removed at its end), `c` closing frames
 */
export function begin(nodes: N[], c: typeof close) {
  mine = new WeakSet()
  // (a node tried in an earlier pass is offered again: `t` is cleared)
  for (const n of nodes) n.t = 0
  doomed = new Set(nodes)
  F = []
  trash = []
  rows.length = ln = lastOp = 0
  claiming = true
  close = c
}

/** (later.ts) the load counter, and a protocol comment to drop at the end of the pass */
export const setLoads = (n: number) => (ln = n)
export const drop = (...n: N[]) => trash.push(...n)
export const claimingNow = () => claiming

/**
 * `<Portal>` in a build that resumes (the compiler imports it from here). The server renders
 * nothing for a Portal — its content is the browser's — so nothing is claimed while it is made:
 * its markers and elements took the next server nodes there were, the neighbours', and its content
 * stayed where those were instead of going to its target (D334).
 */
export const Portal: typeof corePortal = (props) => {
  const was = claiming
  claiming = false
  try {
    return corePortal(props)
  } finally {
    claiming = was
  }
}
export { S, replay, mine, claim, finish, F, doomed, close }

/** a route's module loader (numbered for the server); the first pass waits for what it loads */
export const route =
  <T extends () => unknown>(_n: number, loader: T): T =>
  (() => {
    const m = loader()
    claiming && waiting.push(m as Promise<unknown>)
    return m
  }) as T

/** a route's load: the server's data on the first navigation, a streamed chunk for a deferred one */
export const routeLoad =
  <A, T>(n: number, load: (args: A) => T) =>
  (args: A): unknown => {
    if (!S || used.has(n)) return load(args)
    used.add(n)
    if (n in S.d) return value(S.d[n], () => load(args))
    return S.dp.includes(n) ? chunk('r' + n).then((v) => value(v, () => load(args))) : load(args)
  }
