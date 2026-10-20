// SPDX-License-Identifier: MIT
/**
 * `@qat/resume` (Phase 7a): the browser side of server rendering. Resume, never hydrate: setup runs
 * again, but every node the server wrote is **claimed** instead of cloned (see
 * packages/server/DESIGN.md §5). Only signal values cross the wire: the loads' results, the route
 * data, the chain's modules. A resumable build imports this module first (compiled components
 * import `component` from it); without server state on the page it does nothing.
 */
import { type Renderer, component as create, dom, getOwner, runWithOwner, setRenderer } from 'qat'
import { resumeLoads } from '@qat/load'

type N = any
/** a run of server siblings still to claim: from `n` up to `e` (exclusive; null: the parent's end) */
type Run = { n: N; e: N }
/** what a claimed template or range opened: its runs, and the node whose insertion closes it */
type Frame = { r: Run[]; i: number; o: N }
/** a component left for later: its nodes, owner, and the load counter at its start */
type Later = { c: any; p: any; o: any; k: N[]; a: number }

const D = document
const W: any = self
const st = D.getElementById('qat-state')
/** the server state: l settled loads, p pending ones, d route data, dp deferred route data, m modules, r root id */
const S: any = st && JSON.parse(st.textContent!)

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
const tried = new WeakSet<N>()
const mine = new WeakSet<N>()
/**
 * What a block removed while claiming: gone at the end of the pass, unless inserted again (a block
 * clears its range, then puts its new content in: the same claimed nodes) or, for a server node
 * nobody claimed yet, claimed meanwhile
 */
let doomed = new Set<N>()
/** protocol comments to drop at the end of the pass */
let trash: N[] = []
let ov: [N, string][] = []
const later: Later[] = []
/** the route modules the first navigation is importing: the first pass waits for them */
const waiting: Promise<unknown>[] = []
const got = new Map<string, unknown>()
const waits = new Map<string, (v: unknown) => void>()
const used = new Set<number>()

const isC = (n: N, d?: string) => n?.nodeType == 8 && (d == null || n.data == d)
const err = (e: any) => Object.assign(Error(e.message), { name: e.name })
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
function peek(): N {
  for (;;) {
    let f = F[F.length - 1]
    // nothing open: content created after an await (the router's first commit) claims what its
    // block removed while it was empty — the first run of server nodes still doomed
    if (!f) {
      let d: N
      for (const n of doomed) if (!mine.has(n) && !tried.has(n) && n.isConnected) (d ??= n)
      if (!d) return null
      let e = d
      // (each doomed node is offered once)
      while (e && doomed.has(e)) tried.add(e), (e = e.nextSibling)
      F.push((f = { r: [{ n: d, e }], i: 0, o: 0 }))
    }
    const r = f.r[f.i]
    if (!r) {
      F.pop()
      continue
    }
    // (a list row's start marker: its row's nodes are made before it is, so it waits aside)
    for (; r.n && r.n != r.e && (mine.has(r.n) || isC(r.n, '|')); r.n = r.n.nextSibling) isC(r.n, '|') && !mine.has(r.n) && !rows.includes(r.n) && rows.push(r.n)
    if (r.n && r.n != r.e) return r.n
    f.i++
  }
}
const run = (): Run => {
  const f = F[F.length - 1]
  return f.r[f.i]
}
const take = (n: N) => (mine.add(n), (run().n = n.nextSibling), n)
/** close the frames up to the one `n` opened */
const close = (n: N) => {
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
  if (!ref.firstChild) return s && runs.push({ n: s, e: null }), true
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
const frag = (k: N[] = []): N => {
  const f: N = dom.fragment()
  f.k = k
  Object.defineProperty(f, 'lastChild', { get: () => k[k.length - 1] ?? null })
  return f
}

function put(p: N, n: N, b: N) {
  if (mine.has(n)) return doomed.delete(n), close(n), p.k?.push(n)
  if (n.k) {
    close(n)
    // a claimed range comes back whole: what lies between its markers too
    const a = n.k[0]
    const z = n.k[n.k.length - 1]
    if (mine.has(a) && mine.has(z)) for (let x = a; x && x != z; x = x.nextSibling) mine.has(x) && doomed.delete(x)
    if (p.k) return n.k.forEach((x: N) => put(p, x, null))
    // a fresh node goes before the next claimed one, else before `b`
    return n.k.forEach((x: N, i: number) => put(p, x, n.k.slice(i + 1).find((y: N) => mine.has(y)) ?? b))
  }
  if (p.k) p.k.push(n)
  dom.insert(p, n, b)
}

/** the claim renderer: claims while a pass runs, the DOM renderer otherwise */
const claim: Renderer = {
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
        if (ref.nodeType == 1 && n?.localName == ref.localName && !/^(title|meta|base)$/.test(n.localName) && match(ref, n, runs)) {
          take(n)
          F.push({ r: runs, i: 0, o: n })
          return n
        }
        flush()
      }
      return clone()
    }
  },
  text(v) {
    flush()
    lastOp = 0
    const n = claiming && peek()
    if (!isC(n, ',')) return dom.text(v)
    take(n)
    let t = n.nextSibling
    // (an empty text cannot be written in HTML: it is made here)
    if (t?.nodeType != 3 || t == run().e) n.after((t = D.createTextNode('')))
    n.remove()
    take(t)
    t.data != v && (t.data = '' + v)
    return t
  },
  comment() {
    flush()
    let c: N
    let op: N = 0
    if (claiming && lastOp == 'f') {
      // after a fragment: a range's start, or a list row's
      const n = peek()
      if (isC(n, '[')) (start = c = take(n)), (op = 's')
      else if (rows.length) mine.add((c = rows.shift()))
      else op = 'x'
    } else if (claiming && lastOp == 's') {
      // a range's end: its interior is a frame of its own, closed when the range's fragment is inserted
      c = end(start)
      if (c) {
        mine.add(c)
        run().n = c.nextSibling
        F.push({ r: [{ n: start.nextSibling, e: c }], i: 0, o: lastFrag })
      }
    }
    lastOp = op
    return c ?? dom.comment()
  },
  fragment() {
    flush()
    lastOp = 'f'
    return claiming ? (lastFrag = frag()) : dom.fragment()
  },
  insert(p, n: N, b) {
    flush()
    claiming || n.k ? put(p, n, b) : dom.insert(p, n, b)
  },
  remove(n: N) {
    flush()
    claiming && n.isConnected ? doomed.add(n) : dom.remove(n)
  },
  setText(n: N, v) {
    flush()
    n.data != v && dom.setText(n, v)
  },
  setAttribute(e, k, v) {
    flush()
    e.getAttribute(k) != v && dom.setAttribute(e, k, v)
  },
  setProperty(e: N, k, v) {
    flush()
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
  setClass: (e, k, on) => (flush(), dom.setClass(e, k, on)),
  setStyle: (e, k, v) => (flush(), dom.setStyle(e, k, v)),
  listen: (e, k, fn, o) => dom.listen(e, k, fn, o),
  delegate: (k) => dom.delegate(k),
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
function pass(nodes: N[], a: number, fn: () => unknown) {
  const saved = [F, claiming, ln, doomed, trash] as const
  for (const x of nodes) mine.delete(x)
  F = [{ r: [{ n: nodes[0], e: nodes[nodes.length - 1]?.nextSibling ?? null }], i: 0, o: 0 }]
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

/** not resumed yet: inside a component left for later */
const busy = (t: N) => later.some((l) => l.k.some((n) => n.contains(t)))
/** replay the queued events whose target has resumed (the inline bootstrap queued them) */
function replay() {
  const q: Event[] = W.__qatq ?? []
  for (const e of [...q])
    if (!busy(e.target)) {
      q.splice(q.indexOf(e), 1)
      const t = e.target as N
      e.type == 'submit' ? t.requestSubmit?.((e as any).submitter) : t.dispatchEvent(new (e.constructor as any)(e.type, e))
    }
}

// ---------------------------------------------------------------- boot

const sched = Object.getOwnPropertyDescriptor(W, 'scheduler')
const task = (f: () => void) => (W.scheduler?.postTask ? W.scheduler.postTask(f, { priority: 'background' }) : (W.requestIdleCallback ?? setTimeout)(f))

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
    W.__qatr = busy
    ended()
    replay()
    const slice = () => {
      for (const t = performance.now() + 8; later.length && performance.now() < t; replay()) {
        const l = later[0]
        if (l.k[0].isConnected) {
          for (const n of l.k) for (const b of n.querySelectorAll ? [n, ...n.querySelectorAll('[aria-busy]')] : []) b.removeAttribute('aria-busy')
          runWithOwner(l.o, () => pass(l.k, l.a, () => create(l.c, l.p)))
        }
        later.shift()
      }
      later.length && task(slice)
    }
    later.length && task(slice)
  })

/** a data chunk: `[data]` or `[null, error]` (undefined: the page ended without it) */
/** (data chunks are applied once the first pass is over: no block switches while it claims) */
let ended: () => void
const over = new Promise<void>((r) => (ended = r))
const chunk = (id: string) => over.then(() => new Promise<any>((r) => (got.has(id) ? r(got.get(id)) : waits.set(id, r))))
const value = (v: any, fallback: () => unknown) => (v ? (v[1] ? Promise.reject(err(v[1])) : v[0]) : fallback())
function scan() {
  for (const s of D.querySelectorAll('script[type="qat/data"]') as any)
    if (!s.q) {
      s.q = 1
      const id = s.getAttribute('for')
      got.set(id, JSON.parse(s.textContent))
      waits.get(id)?.(got.get(id))
    }
  if (D.readyState != 'loading') for (const [id, r] of waits) got.has(id) || r(undefined)
}

if (S) {
  // (the chain's modules start loading now; the router asks for them too)
  for (const [, u] of S.m) import(/* @vite-ignore */ u).catch(() => {})
  new MutationObserver(scan).observe(D.body, { childList: true })
  D.addEventListener('DOMContentLoaded', scan)
  scan()
  resumeLoads((fn, o) => {
    if (!claiming) return
    const id = ln++
    const l = S.l[id]
    if (l) return o.then ? [3, l[0]] : [0, l[0], l[1] && err(l[1])]
    if (S.p.includes(id)) return [1, (c) => chunk('' + id).then((v) => value(v, () => fn(c)))]
    // (a 'user' load the server left out: a static page)
    if (o.cache == 'user') return [2]
  })
  // <Head> takes the server's head elements over
  for (const h of D.head.querySelectorAll('[data-qat-head]')) h.remove()
  // the router's first navigation commits at once: no background task, no view transition
  Object.defineProperty(W, 'scheduler', { configurable: true, writable: true, value: { postTask: (f: () => void) => Promise.resolve(f()) } })
  Object.defineProperty(D, 'startViewTransition', { configurable: true, value: undefined })
  // a custom element with a declarative shadow root claims it when it upgrades
  const define = customElements.define.bind(customElements)
  customElements.define = (tag, C, o) => {
    const cb = C.prototype.connectedCallback
    if (cb)
      C.prototype.connectedCallback = function (this: N) {
        const sr = this.shadowRoot
        if (!sr?.firstChild || sr.q) return cb.call(this)
        sr.q = 1
        pass([...sr.childNodes], 1e9, () => cb.call(this))
      }
    return define(tag, C, o)
  }
  const root = D.getElementById(S.r)!
  F = [{ r: [{ n: root.firstChild, e: null }], i: 0, o: 0 }]
  claiming = true
  setRenderer(claim)
  // (the app's root range, inserted into the container, ends the first pass)
  const ins = claim.insert
  claim.insert = (p, n, b) => (ins(p, n, b), p == root && ((claim.insert = ins), endMain()))
}

/**
 * Compiled from `<Comp … />` in a resumable build: a component the server left for later
 * (`<!--q:a:b-->`) is claimed without running its setup now and resumes in an idle slice, in
 * document order, under the same owner; a static one (`q:a:b:s`, island mode) never runs.
 */
export function component<P, R>(Comp: (props: P) => R, props: P): R {
  const n = claiming && peek()
  if (!isC(n) || !n.data.startsWith('q:')) return create(Comp, props)
  const [, a, b, s] = n.data.split(':')
  const k: N[] = []
  let e = n.nextSibling
  for (; e && !isC(e, '/q'); e = e.nextSibling) k.push(e)
  take(n)
  run().n = e?.nextSibling
  trash.push(n, e)
  ln = +b
  if (!s) later.push({ c: Comp, p: props, o: getOwner(), k, a: +a })
  for (const x of k) mine.add(x)
  if (k.length == 1) return k[0]
  return frag(k)
}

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
