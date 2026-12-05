// The qatjs dev client (served at /@qatjs/hmr.js, never part of dist/): the error overlay and HMR
// (additions §2, fix prompt B10/B11). The compiler's dev output calls `hot.*`; the server decides
// the update kind and sends it over the WebSocket.
//
// Federation (Phase 4 addition): one client per page. A remote's modules import its own server's
// /@qatjs/hmr.js; that instance hands everything to the first one loaded (the shell's), so there is
// one registry and one swap mechanism over the one shared runtime. The client connects to its own
// server and to every remote whose manifest is in dev form (`hmr`); keys of a remote's files are
// prefixed with its name (B10), so two remotes' `button.qx` never collide.
import { SIG, batch, component, computed, dom, dynamic, effect, getOwner, onCleanup, root, runWithOwner, setRenderer, signal, untrack } from '@qatjs/core'

/** the page's globals this client shares with other instances and packages */
const G = /** @type {any} */ (globalThis)
const primary = G.__qat_hmr_client
// @ts-expect-error: the dev server writes the HMR flag in place of this name when it serves the file
const HMR = primary ? primary.HMR : __QAT_HMR__
/** a host (the router's layouts) that post-processes each render, e.g. to fill `<qat-outlet>` */
const AFTER = Symbol.for('qat.hot')
const ROUTE = Symbol.for('qat.route')
// packages with dev-only hooks (the router's table swap) look for this
G.__qat_dev = true
// invariant() rules (9c B6): asserted after each change, once the change's handler has returned
// (not between two writes of one handler): a broken rule is a QX-INVARIANT error in the overlay and
// the console
// a collection chain in delta mode (10b B6): each result checked against the chain as written; a
// mismatch is a QX-INCREMENTAL-MISMATCH error in the overlay and the console (the chain's result is shown)
G.__qat_shadow ??= (/** @type {any} */ got, /** @type {any} */ want, /** @type {{ where?: string, element?: number, stage: string }} */ at) => {
  /** @returns {boolean} */
  const same = (/** @type {any} */ a, /** @type {any} */ b) =>
    typeof a === 'number' && typeof b === 'number'
      ? Object.is(a, b) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
      : a && b && typeof a === 'object' && typeof b === 'object'
        ? Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k, i) => k === Object.keys(b)[i] && same(a[k], b[k]))
        : Object.is(a, b)
  if (same(got, want)) return true
  const where = at.where ?? ''
  const [, file = where, line = ''] = /^(.*?):(\d+)/.exec(where) ?? []
  const message = `\`${where.replace(/^.*?:\d+ ?/, '')}\`: delta mode gave another result than the chain as written, at ${at.stage}, element ${at.element}`
  console.error(`QX-INCREMENTAL-MISMATCH ${where}: ${message}`)
  overlay({ file, diagnostics: [{ code: 'QX-INCREMENTAL-MISMATCH', message, line, col: 1 }] })
  return false
}
G.__qat_invariant ??= (/** @type {() => unknown} */ rule, /** @type {string} */ message, /** @type {string} */ where) => {
  let queued = false
  const holds = () => {
    try {
      return !!rule()
    } catch {
      return false
    }
  }
  effect(() => {
    if (holds() || queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (untrack(holds)) return
      const [, file = where, line = ''] = /^(.*?):(\d+)/.exec(where) ?? []
      console.error(`QX-INVARIANT ${where}: ${message}`)
      overlay({ file, diagnostics: [{ code: 'QX-INVARIANT', message: `${message} (${where.replace(/^.*?:\d+ ?/, '') || 'module'}): the rule does not hold`, line, col: 1 }] })
    })
  })
}
/**
 * @qatjs/devtools (Phase 8 §6.3): every state, store, load, form, handler and bound node, named by
 * its graph id, is told to `globalThis.__qat_dev_reg` — queued until @qatjs/devtools takes it over
 * (`qatjs dev` loads it before the app when the app has it).
 *
 * The queue is kept only while something can still take it over (D216): at most `QUEUE` entries,
 * until the first tick after the page's load (every module script of the page has run by then, so
 * @qatjs/devtools has, if the app has it). Then, with nothing attached, it is dropped and the
 * registrations stop (`__qat_dev_reg` is `false`); @qatjs/devtools attached later takes only those
 * made after it.
 */
const QUEUE = 10_000
let closing = false
const tell = (/** @type {string} */ method, /** @type {any[]} */ ...args) => {
  const r = G.__qat_dev_reg
  if (r && !Array.isArray(r)) return r[method](...args)
  if (r === false) return
  if (!r) G.__qat_dev_reg = [[method, ...args]]
  else if (r.length < QUEUE) r.push([method, ...args])
  else G.__qat_dev_reg = false
  if (!closing) {
    closing = true
    const close = () => setTimeout(() => Array.isArray(G.__qat_dev_reg) && (G.__qat_dev_reg = false))
    typeof document === 'undefined' || document.readyState === 'complete' ? close() : addEventListener('load', close, { once: true })
  }
}
/** the dev client's instance as @qatjs/devtools names it: its graph id and the URL it was created at */
const instRef = (/** @type {any} */ inst) => inst && { ref: inst, id: graphId(`${inst.rec.file}#${inst.rec.name}`), at: inst.at }
/** a file's key: `<remote>:` (a federation remote's file, by its origin) + its path */
const base = (/** @type {string} */ url) => bases.get(url) ?? fileKey(url)
/** this origin's files' keys, by URL: taken once (every registration of a file asks for it) */
const bases = new Map()
const fileKey = (/** @type {string} */ url) => {
  const u = new URL(url, location.href)
  // (a remote's key waits for its federation entry, so it is not kept)
  if (u.origin === location.origin) return bases.set(url, u.pathname).get(url)
  const remote = Object.values(G.__qat_federation ?? {}).find((/** @type {any} */ r) => new URL(r.url).origin === u.origin && u.origin !== location.origin)
  return (remote ? remote.name + ':' : '') + u.pathname
}

// ---------------------------------------------------------------- components

/** each text t() returned in this page → its calls (`file:line:col` → key): the key overlay's index */
/** @type {Map<string, Map<string, string>>} */ const words = new Map()
/** file#name → { impl, sig, wrapper, instances } */
const registry = new Map()
/** the instance whose setup is running (state calls attach to it) */
/** @type {any} */ let current = null
/** swaps collected while an updated module executes, applied together */
/** @type {any} */ let queued = []

function run(/** @type {any} */ inst, /** @type {any} */ props) {
  /** @type {any} */ const outer = current
  current = inst
  inst.prev = inst.states
  inst.states = new Map()
  inst.reset = []
  try {
    return inst.rec.impl(props)
  } finally {
    current = outer
    // (a state that is only new is not a reset: one is named when its kind changed, or when a name
    // of the last version is gone — a rename is a name gone and a name new)
    const gone = [...(inst.prev?.keys() ?? [])].some((k) => !inst.states.has(k))
    const own = inst.reset.filter((/** @type {any} */ r) => r.changed || gone).map((/** @type {any} */ r) => r.name)
    // (and the components below it that were made again with it, whose state started over: `rerender`)
    const below = inst.lost ?? []
    inst.lost = null
    const said = [own.length ? `state reset: ${own.join(', ')}` : '', below.length ? `state below ${inst.rec.name} reset: ${below.join(', ')}` : ''].filter(Boolean)
    if (said.length) toast(said.join('; '))
  }
}

const own = {
  /** a component behind a wrapper whose implementation can be swapped */
  c(/** @type {string} */ url, /** @type {any} */ name, /** @type {any} */ impl, /** @type {any} */ sig, /** @type {number} */ line = 0) {
    const key = base(url) + '#' + name
    let rec = registry.get(key)
    if (rec) Object.assign(rec, { line })
    if (rec) {
      const changed = rec.sig !== sig
      rec.impl = impl
      rec.sig = sig
      Object.assign(rec.wrapper, impl)
      queued.push(() => {
        if (!changed) return rerender([...rec.instances])
        // a new signature: the nearest parent re-renders; an instance without one (a route page)
        // re-renders in place at the outlet, its own state reset
        const parents = new Set()
        const own = []
        for (const i of rec.instances) i.parent ? parents.add(i.parent) : own.push(i)
        rerender([...parents])
        if (own.length) rerender(own, { reset: true }), toast(`${name}: signature changed, re-created`)
      })
      return rec.wrapper
    }
    rec = { impl, sig, instances: new Set(), name, file: base(url), line }
    const wrapper = function (/** @type {any} */ props) {
      // the instance's content sits between two stable markers; a swap replaces what is between them
      // (a route page has no parent instance: the router renders it, into its layout's outlet)
      /** @type {any} */ const inst = { rec, props, states: new Map(), parent: props?.[ROUTE] ? null : current, start: document.createComment(''), end: document.createComment(''), dispose: null, at: location.pathname + location.search }
      const after = props?.[AFTER]
      const outer = getOwner()
      inst.render = (/** @type {any} */ place) =>
        runWithOwner(outer, () =>
          root((dispose) => {
            inst.dispose = dispose
            // the host's post-processing runs in the instance's owner (pages inject what a layout provides)
            return component((p) => {
              // (the devtools join resources and DOM writes to the instance through its owner)
              inst.owner = getOwner()
              owners.set(inst.owner, inst)
              const r = run(inst, p)
              const nodes = nodesOf(after ? after(r) : r)
              inst.nodes = nodes
              place?.(nodes) // in the document before this render's mount hooks run
              return nodes
            }, props)
          }),
        )
      rec.instances.add(inst)
      onCleanup(() => (rec.instances.delete(inst), inst.dispose(), G.__qat_devtools_agent?.disposed?.(inst)))
      return [inst.start, ...inst.render(), inst.end]
    }
    wrapper.hot = true
    Object.assign(wrapper, impl)
    rec.wrapper = wrapper
    registry.set(key, rec)
    return wrapper
  },
  /** component state, kept across swaps by name while its initializer kind is unchanged (B10) */
  s(/** @type {any} */ name, /** @type {string} */ tag, /** @type {any} */ make) {
    /** @type {any} */ const inst = current
    if (!inst) return make()
    const old = inst.prev?.get(name)
    const keep = old && old.tag === tag
    const entry = keep ? old : { tag, value: make(), history: [] }
    if (!keep && inst.prev?.size) inst.reset.push({ name, changed: !!old })
    inst.states.set(name, entry)
    tell('add', 'state', `${graphId(`${inst.rec.file}#${inst.rec.name}`)}.${name}`, entry.value, instRef(inst))
    if (!keep) G.__qat_devtools_agent?.state?.(inst, name, entry)
    // (`__qat.explain(el)`: the last updates of each signal, kept while the instance lives)
    if (typeof entry.value === 'function' && entry.value.set) {
      let first = true
      const history = () => {
        const v = entry.value()
        if (!first) entry.history.push({ t: Math.round(performance.now()), value: summary(v) }), entry.history.length > 5 && entry.history.shift()
        first = false
      }
      // (the devtools leave this reader out of subscriber counts: it is the client's, not the app's)
      history.qatDev = true
      effect(history)
    }
    return entry.value
  },
  /** module-scope state: by file and name */
  m(/** @type {string} */ url, /** @type {any} */ name, /** @type {string} */ tag, /** @type {any} */ make) {
    const v = keyed(base(url) + '#' + name, tag, make)
    tell('add', 'signal', graphId(base(url) + '#' + name), v)
    return v
  },
  /** a module-scope signal in a plain module: `export const x = signal(…)` */
  signal(/** @type {string} */ url, /** @type {any} */ name, /** @type {any} */ signalFn, /** @type {any} */ ...args) {
    const v = keyed(base(url) + '#' + name, 'signal', () => signalFn(...args))
    tell('add', 'signal', graphId(base(url) + '#' + name), v)
    return v
  },
  /** `store.scoped({ … })` in `name` (a plain module's function): one store per calling component */
  scoped(/** @type {string} */ url, /** @type {any} */ name, /** @type {any} */ storeFn, /** @type {any} */ def) {
    const s = storeFn(def)
    tell('add', 'store', graphId(base(url) + '#' + name), s, instRef(current), def)
    return s
  },
  /** a component's load, by name (@qatjs/devtools: the load cache by graph id) */
  l(/** @type {string} */ name, /** @type {any} */ create, /** @type {any} */ fn, /** @type {any} */ options) {
    // (@qatjs/devtools wraps its function: a restore answers it, a response is attributed to its event)
    const r = G.__qat_dev_reg
    const w = r && !Array.isArray(r) && r.lf && typeof fn === 'function' ? r.lf(fn) : null
    const l = create(w ? w.fn : fn, options)
    w?.own(l)
    if (current) tell('add', 'load', `${graphId(`${current.rec.file}#${current.rec.name}`)}.${name}`, l, instRef(current), options ?? {})
    return l
  },
  /** a component's form, by name */
  n(/** @type {string} */ name, /** @type {string} */ kind, /** @type {any} */ v) {
    if (current) tell('add', kind, `${graphId(`${current.rec.file}#${current.rec.name}`)}.${name}`, v, instRef(current))
    return v
  },
  /** a handler, by its graph id (@qatjs/devtools: which handler wrote a signal) */
  h(/** @type {string} */ url, /** @type {string} */ id, /** @type {any} */ fn) {
    const r = G.__qat_dev_reg
    return r && !Array.isArray(r) ? r.h(graphId(base(url)) + '#' + id, fn) : fn
  },
  /** a route's load in routes.js, by the route's graph id (@qatjs/devtools: snapshot and restore) */
  rl(/** @type {string} */ url, /** @type {string} */ id, /** @type {any} */ fn) {
    const r = G.__qat_dev_reg
    return r && !Array.isArray(r) && r.rl ? r.rl(graphId(base(url)) + '#' + id, fn) : fn
  },
  /** before an `await`: the event it carries (`await x` is `hot.w(hot.k(), await x)`) */
  k() {
    const r = G.__qat_dev_reg
    return r && !Array.isArray(r) && r.k ? r.k() : undefined
  },
  /** after an `await`: its continuation runs in the event it carried */
  w(/** @type {any} */ a, /** @type {any} */ v) {
    const r = G.__qat_dev_reg
    return r && !Array.isArray(r) && r.w ? r.w(a, v) : v
  },
  /** a t() call's text with its key and place (@qatjs/core/i18n): what the devtools' key overlay shows */
  tk(/** @type {string} */ at, /** @type {string | null} */ key, /** @type {string} */ value) {
    if (key) {
      const by = words.get(value) ?? new Map()
      by.set(at, key)
      words.set(value, by)
    }
    return value
  },
  /** a bound node, by its graph id */
  d(/** @type {string} */ url, /** @type {string} */ id, /** @type {Element} */ el) {
    const r = G.__qat_dev_reg
    if (r && !Array.isArray(r)) r.d(graphId(base(url)) + '#' + id, el)
    G.__qat_count?.dom(graphId(base(url)) + '#' + id, el)
  },
  /** the app's router (routes.js) */
  r(/** @type {string} */ url, /** @type {any} */ router) {
    tell('r', graphId(base(url)), router)
    G.__qat_count?.router(router)
    return router
  },
  /**
   * a module-scope store: keeps its state; `actions` and `derived` are swapped (they read the live
   * definition, and derived values recompute); `persist` is not re-hydrated
   */
  store(/** @type {string} */ url, /** @type {any} */ name, /** @type {any} */ storeFn, /** @type {any} */ def) {
    const key = base(url) + '#' + name
    const old = modules.get(key)
    if (old?.tag !== 'store') {
      const live = { def, version: signal(0) }
      const from = (/** @type {any} */ group, /** @type {any} */ f) => def[group] && Object.fromEntries(Object.keys(def[group]).map((k) => [k, f(k)]))
      const value = storeFn({
        ...def,
        derived: from('derived', (/** @type {any} */ k) => (/** @type {any} */ s) => (live.version(), live.def.derived?.[k]?.(s))),
        actions: from('actions', (/** @type {any} */ k) => (/** @type {any} */ s, /** @type {any} */ ...a) => live.def.actions?.[k]?.(s, ...a)),
      })
      modules.set(key, { tag: 'store', value, live })
      tell('add', 'store', graphId(key), value, null, def)
      G.__qat_devtools_agent?.store?.(key, value)
      return value
    }
    const { value: s, live } = old
    // a state field added or removed, or a derived value removed: the store was made from the
    // definition it had (its fields, what it persists and what a snapshot holds are that one's), so
    // the page is loaded again and says why — a field put on it here would be one nothing follows
    const names = (/** @type {any} */ d, /** @type {string} */ group) => Object.keys(d[group] ?? {})
    const added = names(def, 'state').filter((k) => !names(live.def, 'state').includes(k))
    const removed = [...names(live.def, 'state').filter((k) => !names(def, 'state').includes(k)), ...names(live.def, 'derived').filter((k) => !names(def, 'derived').includes(k))]
    if (added.length || removed.length) {
      reload(`${key.replace(/^.*\//, '')}: the store’s fields changed (${[added.length ? `added ${added.join(', ')}` : '', removed.length ? `removed ${removed.join(', ')}` : ''].filter(Boolean).join('; ')}) — a store’s state is made once, from its definition`)
      return s
    }
    // (an action that is gone is gone from the store: it is not left to be called and do nothing)
    const view = untrack(s)
    for (const k of names(live.def, 'actions')) if (!(k in (def.actions ?? {}))) delete s[k], delete view[k]
    live.def = def
    // added entries
    for (const k in def.actions ?? {})
      if (!(k in s)) {
        const act = (/** @type {any} */ ...a) => {
          let r
          batch(() => (r = live.def.actions[k](view, ...a)))
          return r
        }
        s[k] = view[k] = act
      }
    for (const k in def.derived ?? {})
      if (!(k in s)) Object.defineProperty(view, k, { get: (s[k] = computed(() => (live.version(), live.def.derived[k](view)))), enumerable: true })
    live.version.set(untrack(live.version) + 1)
    return s
  },
  /** scoped CSS: one sheet per component, replaced in place on edit */
  css(/** @type {string} */ id, /** @type {string} */ text) {
    let sheet = sheets.get(id)
    if (!sheet) sheets.set(id, (sheet = new CSSStyleSheet())), (document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet])
    sheet.replaceSync(text)
  },
  /**
   * a mounted `|key:` combination (9b B3): a second one in view is a conflict, named by both
   * components; returns the unregistration, which the compiled code runs on unmount
   */
  shortcut(/** @type {string} */ combo, /** @type {string} */ by) {
    const other = shortcuts.get(combo)
    if (other) {
      console.warn(`[qat] |key:${combo} is handled twice in view: <${other}> and <${by}>; one of them will also run for the other's shortcut`)
      return () => {}
    }
    shortcuts.set(combo, by)
    return () => shortcuts.get(combo) === by && shortcuts.delete(combo)
  },
}
/** the mounted `|key:` combinations → the component that handles each */
const shortcuts = new Map()
/** each instance's component owner → the instance (the devtools: an owner's nearest instance) */
const owners = new WeakMap()
/** the page's one client (this instance, or the one loaded first) */
/** @type {any} */ export const hot = primary ? primary.hot : own
const modules = new Map()
const sheets = new Map()
function keyed(/** @type {any} */ key, /** @type {string} */ tag, /** @type {any} */ make) {
  const old = modules.get(key)
  if (old && old.tag === tag) return old.value
  const entry = { tag, value: make() }
  modules.set(key, entry)
  return entry.value
}

// ---------------------------------------------------------------- __qat.explain (dev only)

/** a secret (@qatjs/core/secret): a wrapper that serializes as `[secret]` */
const isSecret = (/** @type {any} */ v) => {
  try {
    return typeof v === 'object' && typeof v.toJSON === 'function' && v.toJSON() === '[secret]'
  } catch {
    return false
  }
}

/**
 * a value as JSON can carry it: short strings, numbers, booleans, shapes of the rest
 * @returns {any}
 */
function summary(/** @type {any} */ v, depth = 0) {
  if (v == null || typeof v === 'boolean' || typeof v === 'number') return v
  // (a secret, @qatjs/core/secret: shown locked, never its value — 13.1)
  if (isSecret(v)) return '🔒 secret'
  if (typeof v === 'string') return v.length > 80 ? v.slice(0, 77) + '…' : v
  if (typeof v === 'function') return v.set ? summary(untrack(v), depth) : '[function]'
  if (v instanceof Node) return `<${v.nodeName.toLowerCase()}>`
  if (Array.isArray(v)) return depth > 1 ? `[${v.length} items]` : v.slice(0, 5).map((x) => summary(x, depth + 1)).concat(v.length > 5 ? [`… ${v.length - 5} more`] : [])
  if (depth > 1) return '{…}'
  return Object.fromEntries(Object.keys(v).slice(0, 10).map((k) => [k, summary(v[k], depth + 1)]))
}

/**
 * A runtime key as the program graph's id (additions §6.3): `/src/cart.qx#Cart` → `src/cart.qx#Cart`
 * (a federation remote's `payments:/src/…` → `payments:src/…`, as @qatjs/graph's merge() names it).
 * So `__qat.explain()` and .qat/graph.json (`@qatjs/graph`, `qatjs graph`) join by id.
 */
const graphId = (/** @type {string} */ key) => key.replace(/^((?:[\w-]+:)?)\//, '$1')

/** the live instances (every component under the dev wrapper) */
const instances = () => [...registry.values()].flatMap((/** @type {any} */ r) => [...r.instances])
const domDepth = (/** @type {Node | null} */ n) => {
  let d = 0
  for (; n; n = n.parentNode) d++
  return d
}
/** the innermost instance whose content holds `el`: the one whose node holding it is deepest in the page */
function instanceOf(/** @type {Element} */ el) {
  let best = null
  let depth = -1
  for (const i of instances()) {
    const n = i.nodes?.find((/** @type {any} */ x) => x === el || x.contains?.(el))
    if (n && n.isConnected && domDepth(n) > depth) (best = i), (depth = domDepth(n))
  }
  return best
}

/**
 * `__qat.explain(element)`: the component that rendered it, where it is, its state (with the last
 * updates) and props, and the chain of components around it. `__qat.explain()`: the route, the
 * module stores and signals, and the load cache. For agents in the browser (Claude in Chrome…)
 * and people at the console; dev only — nothing of it is in a build.
 */
function explain(/** @type {Element | undefined} */ el) {
  if (el === undefined) {
    const router = G.__qat_dev_router
    const route = router?.route?.()
    /** @type {Record<string, any>} */ const state = {}
    // (a store is read by calling it: its state)
    for (const [key, m] of modules) if (m.tag === 'store' || m.tag === 'signal') state[key] = untrack(() => summary(m.tag === 'store' && typeof m.value === 'function' ? m.value() : m.value))
    /** each module store and signal's graph id */
    /** @type {Record<string, string>} */ const ids = {}
    for (const [key, m] of modules) if (m.tag === 'store' || m.tag === 'signal') ids[key] = graphId(key)
    /** @type {Record<string, any>} */ const loads = {}
    for (const e of G.__qat_dev_load?.() ?? []) loads[e.key] = { loading: e.loading, error: summary(e.error), data: summary(e.data), age: e.time ? Math.round(Date.now() - e.time) + ' ms' : null }
    return { url: location.pathname + location.search, route: route ? { path: route.path, params: route.params } : null, state, ids, loads, components: instances().length, production: G.__qat_prod ?? null }
  }
  const inst = el && instanceOf(el)
  if (!inst) return null
  const chain = []
  const chainIds = []
  for (let i = inst; i; i = i.parent) chain.push(`${i.rec.name} (${i.rec.file}:${i.rec.line})`), chainIds.push(graphId(`${i.rec.file}#${i.rec.name}`))
  const id = graphId(`${inst.rec.file}#${inst.rec.name}`)
  return {
    component: inst.rec.name,
    /** the component's id in the program graph (.qat/graph.json) */
    id,
    file: inst.rec.file,
    line: inst.rec.line,
    signals: [...inst.states].map(([name, e]) => ({ name, id: `${id}.${name}`, kind: e.tag, value: summary(e.value), lastUpdates: e.history ?? [] })),
    props: inst.props ? Object.fromEntries(Object.keys(inst.props).map((k) => [k, summary(untrack(() => inst.props[k]))])) : {},
    owners: chain,
    ownerIds: chainIds,
  }
}
G.__qat = Object.assign(G.__qat ?? {}, { explain })

// ---------------------------------------------------------------- the production view (dev only)

/**
 * This route in production (the server computes it from the compiler's graph, no bundling:
 * bundle/dev-view.js), shown in a corner of the page and in `__qat.explain().production`:
 * "this route: 14.2 kB in production, budget 15 kB, 6 chunks". Asked again after a navigation and
 * after each hot update. Alt+Shift+B hides the corner note (below).
 */
let prodAsked = 0
async function production() {
  const n = ++prodAsked
  try {
    const v = await (await fetch(`/@qatjs/prod?path=${encodeURIComponent(location.pathname)}`)).json()
    if (n !== prodAsked || v.error) return
    G.__qat_prod = v
    badge(v)
  } catch {}
}
/** @type {any} */ let prodBox
/**
 * The corner note is the developer's to put away: Alt+Shift+B hides it and shows it again, and the
 * choice is kept for this origin (localStorage `qat-dev-size`). It never took a click, but it lay
 * over what an app has in that corner — a bottom navigation, a floating button — with no way to
 * move it (D375). The Routes tab of the devtools drawer has the same numbers.
 */
const BADGE = 'qat-dev-size'
const badgeOff = () => {
  try {
    return localStorage.getItem(BADGE) === 'off'
  } catch {
    return false
  }
}
if (!primary && typeof addEventListener === 'function')
  addEventListener('keydown', (/** @type {any} */ e) => {
    if (!e.altKey || !e.shiftKey || e.code !== 'KeyB') return
    try {
      badgeOff() ? localStorage.removeItem(BADGE) : localStorage.setItem(BADGE, 'off')
    } catch {}
    G.__qat_prod && badge(G.__qat_prod)
  })
function badge(/** @type {any} */ v) {
  if (!document.body) return
  if (badgeOff()) return void prodBox?.remove()
  if (!prodBox) {
    prodBox = document.createElement('qat-dev-size')
    // (not part of the page: hidden from assistive technology, never in the way of a click; under the
    // devtools drawer when it is open, whose Routes tab has the same numbers)
    prodBox.setAttribute('aria-hidden', 'true')
    prodBox.attachShadow({ mode: 'open' }).innerHTML = '<style>:host{position:fixed;left:8px;bottom:8px;z-index:2147483644;pointer-events:none;font:11px/1.4 ui-monospace,monospace;background:rgba(30,30,30,.85);color:#ddd;padding:3px 7px;border-radius:4px}.over{color:#ff8a80}</style><span></span>'
  }
  const span = prodBox.shadowRoot.querySelector('span')
  span.textContent = v.text
  span.className = v.budget != null && v.gzip > v.budget ? 'over' : ''
  if (!prodBox.isConnected) document.body.append(prodBox)
}
if (!primary && typeof fetch === 'function') {
  const later = () => setTimeout(production, 50)
  for (const k of /** @type {const} */ (['pushState', 'replaceState'])) {
    const f = history[k]
    history[k] = function (/** @type {any[]} */ ...a) {
      const before = location.pathname
      const r = f.apply(this, /** @type {any} */ (a))
      if (location.pathname !== before) later()
      return r
    }
  }
  addEventListener('popstate', later)
  document.readyState === 'complete' ? later() : addEventListener('load', later, { once: true })
}

/** what a render produced, as nodes (fragments opened) */
function nodesOf(/** @type {any} */ v, /** @type {any} */ out = []) {
  if (v == null || v === false || v === true) return out
  if (Array.isArray(v)) v.forEach((x) => nodesOf(x, out))
  else if (typeof v === 'function') out.push(...dynamic(v).childNodes) // (a function result: reactive content, as in the runtime)
  else if (v.nodeType === 11) out.push(...v.childNodes)
  else out.push(v.nodeType ? v : document.createTextNode(String(v)))
  return out
}

/**
 * Re-render instances in place: the previous owner is disposed (effects, watch, load, listeners:
 * the normal unmount path), its DOM removed, and setup runs again with the new implementation.
 * An instance that is not in the document (a kept page away) keeps its version.
 */
function rerender(/** @type {any} */ instances, { reset = false } = {}) {
  const live = () => [...registry.values()].flatMap((/** @type {any} */ r) => [...r.instances])
  const focused = document.activeElement?.id
  const scroll = [scrollX, scrollY]
  for (const inst of instances) {
    swapped.add(inst)
    if (reset) inst.states = new Map()
    const parent = inst.start.parentNode
    // not in the document (a kept page while another is shown): re-rendered when it is shown again
    if (!parent || !inst.start.isConnected) {
      inst.stale = true
      watchReattach()
      continue
    }
    inst.stale = false
    // (what is below it is made again, not swapped: the instances with state that go with this one's
    // owner are named in the toast — an instance re-created whole says so itself)
    const had = reset ? [] : live().filter((/** @type {any} */ i) => i !== inst && i.states.size)
    inst.dispose()
    inst.lost = [...new Set(had.filter((/** @type {any} */ i) => !i.rec.instances.has(i)).map((/** @type {any} */ i) => i.rec.name))]
    while (inst.start.nextSibling && inst.start.nextSibling !== inst.end) inst.start.nextSibling.remove()
    inst.render((/** @type {any} */ nodes) => nodes.forEach((/** @type {any} */ n) => parent.insertBefore(n, inst.end)))
  }
  if (swapped.size) watchReattach()
  if (focused) document.getElementById(focused)?.focus()
  scrollTo(scroll[0], scroll[1])
}

/**
 * Instances swapped at least once. A `keep` cache re-inserts the nodes it saved when it hid the
 * page; when such an instance is back in the document, its markers must hold its current nodes —
 * or, if it was swapped while hidden, a new render.
 */
const swapped = new Set()
let observer = null
function watchReattach() {
  observer ??= new MutationObserver(() => {
    for (const inst of swapped) {
      if (!inst.rec.instances.has(inst)) {
        swapped.delete(inst)
        continue
      }
      if (!inst.start.isConnected) continue
      if (inst.stale) {
        rerender([inst])
        continue
      }
      const between = []
      for (let n = inst.start.nextSibling; n && n !== inst.end; n = n.nextSibling) between.push(n)
      if (between.length !== inst.nodes.length || between.some((n, i) => n !== inst.nodes[i])) {
        between.forEach((n) => n.remove())
        inst.nodes.forEach((/** @type {any} */ n) => inst.end.parentNode.insertBefore(n, inst.end))
      }
    }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
}

// ---------------------------------------------------------------- overlay and toast

/** @type {any} */ let box
/** @type {any} */ let afterDismiss = null
/** show diagnostics (or a runtime error) with their source location */
export const overlay = primary ? primary.overlay : show
function show(/** @type {any} */ { file, diagnostics, error }) {
  box?.remove()
  box = document.createElement('qat-overlay')
  const items = diagnostics ?? [{ code: 'runtime', message: String(error?.stack ?? error), line: '', col: '' }]
  box.attachShadow({ mode: 'open' }).innerHTML = `<style>
  :host { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.65); font: 14px/1.5 ui-monospace, monospace; pointer-events: none; }
  .card { pointer-events: auto; margin: 10vh auto; max-width: 52rem; background: #1e1e1e; color: #eee; padding: 1.25rem 1.5rem; border-top: 4px solid #e5484d; white-space: pre-wrap; }
  .loc { color: #8ab4f8; } .code { color: #e5484d; } button { float: right; }
  </style><div class="card"><button>×</button>${items
    .map((/** @type {any} */ d) => `<p><span class="loc">${esc(file ?? '')}${d.line ? `:${d.line}:${d.col}` : ''}</span> <span class="code">${esc(d.code)}</span><br>${esc(d.message)}</p>`)
    .join('')}</div>`
  box.shadowRoot.querySelector('button').onclick = () => (box.remove(), (box = null), afterDismiss?.())
  document.body.append(box)
}
/** @type {any} */ const clearOverlay = () => (box?.remove(), (box = null))
/** @type {Record<string, string>} */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const esc = (/** @type {any} */ s) => String(s).replace(/[&<>]/g, (c) => ENTITIES[c])

function toast(/** @type {string} */ text) {
  const t = document.createElement('qat-toast')
  t.textContent = text
  t.setAttribute('style', 'position:fixed;bottom:12px;right:12px;z-index:2147483647;background:#1e1e1e;color:#eee;padding:6px 10px;font:13px ui-monospace,monospace;border-radius:4px')
  document.body.append(t)
  setTimeout(() => t.remove(), 4000)
}

// ---------------------------------------------------------------- updates

/** the current table of each lazy route table module (a federation remote's routes.js) */
const tables = new Map()

/** re-execute `url` (the new version), then apply the swaps it queued */
async function reimport(/** @type {string} */ url, /** @type {any} */ t, /** @type {any} */ kind) {
  queued = []
  const fresh = await import(`${url}${url.includes('?') ? '&' : '?'}t=${t}`)
  /** @type {any} */ const swaps = queued
  queued = []
  swaps.forEach((/** @type {any} */ f) => f())
  // a route table on its own (not a router() call, which swaps itself): the router replaces it in place
  if (kind === 'routes' && fresh.default && typeof fresh.default === 'object') {
    const prev = tables.get(url) ?? (await import(url)).default
    tables.set(url, fresh.default)
    return G.__qat_dev_router?.__table(prev, fresh.default) ? 1 : 0
  }
  return swaps.length
}

async function apply(/** @type {any} */ msg, /** @type {any} */ origin) {
  const at = (/** @type {any} */ f) => new URL(f, origin).href
  switch (msg.kind) {
    case 'style':
      return hot.css(msg.id, msg.css)
    case 'css': {
      // a stylesheet: <link> gets a new URL; an imported one re-runs its module (same <style>)
      const link = [...document.querySelectorAll('link[rel=stylesheet]')].map((l) => /** @type {HTMLLinkElement} */ (l)).find((l) => l.href.split('?')[0] === at(msg.file))
      if (link) return new Promise((done) => ((link.onload = done), (link.href = `${at(msg.file)}?t=${msg.t}`)))
      return import(`${at(msg.file)}?import&t=${msg.t}`)
    }
    default: {
      // component, module, routes: re-execute each boundary; one that swapped nothing reloads
      let swapped = 0
      for (const f of msg.files) swapped += await reimport(at(f), msg.t, msg.kind)
      if ((msg.kind === 'component' || (msg.kind === 'routes' && msg.remote)) && !swapped) reload(`${msg.remote ? msg.remote + ': ' : ''}${msg.file} could not be swapped in place`)
    }
  }
}

/** a full reload; the overlay says why once the page is back */
function reload(/** @type {any} */ reason) {
  try {
    if (reason) sessionStorage.setItem('qat:reload', reason)
  } catch {}
  location.reload()
}

/** listen to one dev server: this page's, or a federation remote's */
const sockets = new Map()
function connect(/** @type {string} */ url) {
  const origin = new URL(url.replace(/^ws/, 'http')).origin
  if (sockets.has(origin)) return
  const ws = new WebSocket(url)
  sockets.set(origin, ws)
  ws.onmessage = async (e) => {
    const received = Date.now()
    const msg = JSON.parse(e.data)
    if (msg.kind === 'error') return show({ ...msg, file: (msg.remote && origin !== location.origin ? msg.remote + ':' : '') + msg.file })
    if (!HMR || msg.kind === 'reload') return reload(msg.reason)
    try {
      await apply(msg, origin)
      clearOverlay()
      G.__qat_hmr = { remote: msg.remote ?? null, kind: msg.kind, file: msg.file, sent: msg.t, server: msg.server, received, applied: Date.now() }
      production()
    } catch (error) {
      // a runtime error during a swap: show it, then reload when dismissed
      afterDismiss = () => location.reload()
      show({ file: msg.file, error })
    }
  }
}

if (!primary) {
  G.__qat_hmr_client = {
    hot,
    overlay,
    HMR,
    connect,
    // (what the devtools read, `qatjs dev --devtools` or the extension: dev only, never in a build)
    dev: { instances, owners, modules, graphId, summary, words, qat: { SIG, computed, dom, getOwner, onCleanup, root, runWithOwner, setRenderer, signal, untrack } },
  }
  G.__qat_devtools_agent?.attach?.(G.__qat_hmr_client)
  // this server, then every remote served by `qatjs dev` (federate() ran before the app's modules)
  connect(`${new URL(import.meta.url).protocol === 'https:' ? 'wss' : 'ws'}://${new URL(import.meta.url).host}/__qat/hmr`)
  for (const r of /** @type {any[]} */ (Object.values(G.__qat_federation ?? {}))) if (r.dev && r.hmr) connect(r.hmr)
  let why = null
  try {
    why = sessionStorage.getItem('qat:reload')
    sessionStorage.removeItem('qat:reload')
  } catch {}
  if (why) {
    const tell = () => show({ file: 'reloaded', diagnostics: [{ code: 'full reload', message: why, line: '', col: '' }] })
    document.body ? tell() : addEventListener('DOMContentLoaded', tell)
  }
}
