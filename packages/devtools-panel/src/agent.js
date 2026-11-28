// SPDX-License-Identifier: MIT
// The devtools' in-page agent (Phase 8 B5): what the panel asks the page. It is a classic script
// with no imports, so the browser extension injects the same file (MAIN world, document_start) as
// `qatjs dev --devtools` serves in the drawer. It reads only the dev hooks that exist already:
//
//   `__qat_hmr_client.dev`  the HMR client's instances (state by name, owners), module stores and
//                           signals, and the runtime's public API (getOwner, setRenderer, SIG, …)
//   `__qat.explain`         the instance that rendered an element (D137)
//   `__qat_dev_load()`      the load cache (@qatjs/load, dev only)
//   `__qat_dev_form`        set here: @qatjs/form hands each form in (dev only)
//   `__qat_dev_router`      the router (dev only)
//   `__qat_federation`      the remotes the federation boot loaded
//   `__qat_rooms`           @qatjs/core/sync's shared rooms (12 B1)
//
// Nothing here adds a byte to the runtime: the reactive graph's fields are mangled in the build, so
// the agent finds their names once at attach by building a tiny graph with the public API and
// looking where its nodes landed (`introspect`). Resources (listeners, timers, observers, sockets)
// are tracked by wrapping the platform's constructors and registration methods, and attributed to
// the owner that is current when they are created (`getOwner()`, as mount and effect run in their
// owner). Every method of `call()` returns plain JSON, so the extension can reach it through
// `chrome.devtools.inspectedWindow.eval`.
;(() => {
  const G = /** @type {any} */ (globalThis)
  if (G.__qat_devtools_agent) return

  /** @type {any} the HMR client's dev view (instances, owners, modules, the runtime's API) */ let dev = null
  /** @type {any} the runtime's public API */ let q = null
  /** @type {any} the mangled field names of the reactive graph (introspect) */ let K = null
  const now = () => Math.round(performance.now())

  // ------------------------------------------------------------------ introspection (0 B in core)

  /**
   * The runtime's fields are mangled in its build (`_obs` → `a`, …). Build a three-node graph with
   * the public API and see which field holds what: values, observers, sources, an owner's parent,
   * its cleanups and owned children, and a computation's function (an owner that has one is an
   * effect or a derived value; one without is a component or a root).
   */
  function introspect(/** @type {any} */ api) {
    const MARK = {}
    const keys = (/** @type {any} */ o) => Object.keys(o)
    const holds = (/** @type {any} */ o, /** @type {any} */ x) => keys(o).find((k) => Array.isArray(o[k]) && o[k].includes(x))
    const s = api.signal(MARK)
    const sn = s[api.SIG]
    const fn = () => s()
    const c = api.computed(fn)
    c()
    const cn = c[api.SIG]
    const MARK2 = {}
    const c2 = api.computed(() => MARK2)
    c2()
    const k = /** @type {any} */ ({
      value: keys(sn).find((x) => sn[x] === MARK),
      cvalue: keys(c2[api.SIG]).find((x) => c2[api.SIG][x] === MARK2),
      obs: holds(sn, cn),
      src: holds(cn, sn),
      fn: keys(cn).find((x) => cn[x] === fn),
    })
    api.root((/** @type {any} */ dispose) => {
      const parent = api.getOwner()
      const f = () => {}
      api.onCleanup(f)
      const owned = api.computed(() => 1)
      k.cleanups = holds(parent, f)
      k.owned = holds(parent, owned[api.SIG])
      api.root(() => {
        const child = api.getOwner()
        k.parent = keys(child).find((x) => child[x] === parent)
      })
      dispose()
    })
    return k
  }

  /** the instance an owner belongs to: the nearest component owner up its chain */
  function instanceOf(/** @type {any} */ owner) {
    for (let o = owner, i = 0; o && i < 200; o = o[K.parent], i++) {
      const inst = dev.owners.get(o)
      if (inst) return inst
    }
    return null
  }
  const isComputation = (/** @type {any} */ o) => !!o && typeof o[K.fn] === 'function'
  const idOf = (/** @type {any} */ inst) => dev.graphId(`${inst.rec.file}#${inst.rec.name}`)
  const where = (/** @type {any} */ inst) => (inst ? { component: inst.rec.name, id: idOf(inst), file: inst.rec.file, line: inst.rec.line } : null)
  // (a secret, @qatjs/core/secret: shown locked, never its value — 13.1; the dev client's summary says so too)
  const locked = (/** @type {any} */ v) => {
    try {
      return typeof v === 'object' && v !== null && typeof v.toJSON === 'function' && v.toJSON() === '[secret]'
    } catch {
      return false
    }
  }
  const summary = (/** @type {any} */ v) => (locked(v) ? '🔒 secret' : dev ? dev.summary(v) : String(v))
  const nodeValue = (/** @type {any} */ n) => (n ? (K.value in n ? n[K.value] : n[K.cvalue]) : undefined)

  // ------------------------------------------------------------------ resources

  /**
   * @typedef {{ id: number, kind: string, detail: string, owner: any, inst: any, where: string, t: number, open: boolean, alive: () => boolean, released?: number, [k: string]: any }} Res
   */
  /** @type {Set<Res>} resources created under an owner and not released */
  const open = new Set()
  let nextId = 1
  /** the runtime's own listeners (renderer.listen, delegation): not the app's resources */
  let quiet = 0

  /** a resource created now: tracked when an owner is current (mount, effect, setup) */
  function track(/** @type {string} */ kind, /** @type {string} */ detail, /** @type {() => boolean} */ alive) {
    if (!q || quiet) return null
    const owner = q.getOwner()
    if (!owner) return null
    const inst = instanceOf(owner)
    /** @type {Res} */ const r = { id: nextId++, kind, detail, owner, inst, where: isComputation(owner) ? 'effect' : 'mount', t: now(), open: true, alive }
    open.add(r)
    return r
  }
  const release = (/** @type {Res | null | undefined} */ r) => {
    if (r && r.open) (r.open = false), (r.released = now()), open.delete(r)
  }
  const live = (/** @type {Res} */ r) => {
    try {
      return r.alive()
    } catch {
      return true
    }
  }

  /** targets whose listeners outlive their owner unless removed (a Node: while it is in the document) */
  const LASTING = ['Window', 'VisualViewport', 'MediaQueryList', 'BroadcastChannel', 'MessagePort', 'Worker', 'ScreenOrientation', 'ServiceWorkerContainer', 'NetworkInformation'].map((n) => G[n]).filter(Boolean)
  const lasting = (/** @type {any} */ t) => t === G || (typeof Node !== 'undefined' && t instanceof Node) || LASTING.some((C) => t instanceof C)
  const label = (/** @type {any} */ t) =>
    t === G ? 'window' : t === G.document ? 'document' : t?.nodeType === 1 ? `<${t.localName}${t.id ? '#' + t.id : ''}${t.classList?.length ? '.' + [...t.classList].join('.') : ''}${t.getAttribute('name') ? ` name=${t.getAttribute('name')}` : ''}>` : (t?.constructor?.name ?? 'target')

  function patchListeners() {
    // (the prototype that owns the method: a DOM implementation may subclass EventTarget per window)
    let P = G.EventTarget?.prototype
    while (P && !Object.prototype.hasOwnProperty.call(P, 'addEventListener')) P = Object.getPrototypeOf(P)
    if (!P) return
    const add = P.addEventListener
    const remove = P.removeEventListener
    /** @type {WeakMap<object, Res[]>} */ const byTarget = new WeakMap()
    const capture = (/** @type {any} */ o) => (typeof o === 'boolean' ? o : !!o?.capture)
    // (`this` is undefined for a bare `addEventListener(…)` in a module: the window)
    P.addEventListener = function (/** @type {string} */ type, /** @type {any} */ fn, /** @type {any} */ o) {
      const self = this ?? G
      add.call(self, type, fn, o)
      if (!fn || !lasting(self)) return
      const list = byTarget.get(self) ?? []
      const c = capture(o)
      if (list.some((r) => r.fn === fn && r.type === type && r.capture === c && r.open)) return // (a duplicate is not added by the browser either)
      const r = /** @type {any} */ (track('listener', `${label(self)} ${type}`, () => (self.nodeType ? self.isConnected : true)))
      if (!r) return
      Object.assign(r, { fn, type, capture: c })
      list.push(r)
      byTarget.set(self, list)
      if (o?.once) add.call(self, type, () => release(r), { once: true, capture: c })
      if (o?.signal) o.signal.aborted ? release(r) : add.call(o.signal, 'abort', () => release(r), { once: true })
    }
    P.removeEventListener = function (/** @type {string} */ type, /** @type {any} */ fn, /** @type {any} */ o) {
      const self = this ?? G
      remove.call(self, type, fn, o)
      const list = byTarget.get(self)
      if (!list) return
      const c = capture(o)
      const i = list.findIndex((r) => r.fn === fn && r.type === type && r.capture === c)
      if (i >= 0) release(list[i]), list.splice(i, 1)
    }
  }

  function patchTimers() {
    /** the timers, by the id space they share (timeouts and intervals share one) */
    /** @type {Record<string, Map<any, Res>>} */ const spaces = { timer: new Map(), frame: new Map(), idle: new Map() }
    const wrap = (/** @type {string} */ set, /** @type {string[]} */ clears, /** @type {string} */ kind, /** @type {string} */ space, /** @type {boolean} */ repeat) => {
      const s = G[set]
      if (typeof s !== 'function') return
      const timers = spaces[space]
      G[set] = function (/** @type {any} */ fn, /** @type {any} */ ...a) {
        /** @type {any} */ let r = null
        /** @type {any} */ let id
        const cb =
          typeof fn === 'function' && !repeat
            ? function (/** @type {any} */ ...x) {
                release(r)
                timers.delete(id)
                return fn(...x)
              }
            : fn
        id = s.call(G, cb, ...a)
        r = track(kind, `${kind}${typeof a[0] === 'number' ? ' ' + a[0] + ' ms' : ''}`, () => true)
        if (r) timers.set(id, r)
        return id
      }
      for (const clear of clears) {
        const c = G[clear]
        if (typeof c !== 'function') continue
        G[clear] = function (/** @type {any} */ id) {
          c.call(G, id)
          const r = timers.get(id)
          if (r) release(r), timers.delete(id)
        }
      }
    }
    // (clearTimeout and clearInterval clear either kind)
    wrap('setTimeout', ['clearTimeout', 'clearInterval'], 'timeout', 'timer', false)
    wrap('setInterval', [], 'interval', 'timer', true)
    wrap('requestAnimationFrame', ['cancelAnimationFrame'], 'animation frame', 'frame', false)
    wrap('requestIdleCallback', ['cancelIdleCallback'], 'idle callback', 'idle', false)
  }

  function patchObservers() {
    for (const name of ['MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'PerformanceObserver']) {
      const Base = G[name]
      if (typeof Base !== 'function') continue
      const Tracked = class extends Base {
        constructor(/** @type {any} */ cb, /** @type {any} */ o) {
          super(cb, o)
          /** @type {Set<any>} */ const targets = (this.__targets = new Set())
          this.__res = track('observer', name, () => !targets.size || [...targets].some((t) => !t?.nodeType || t.isConnected))
        }
        observe(/** @type {any} */ t, /** @type {any} */ ...a) {
          this.__targets.add(t)
          return super.observe(t, ...a)
        }
        unobserve(/** @type {any} */ t) {
          this.__targets.delete(t)
          return super.unobserve(t)
        }
        disconnect() {
          release(this.__res)
          return super.disconnect()
        }
      }
      Object.defineProperty(Tracked, 'name', { value: name })
      G[name] = Tracked
    }
  }

  function patchSockets() {
    for (const [name, closed] of /** @type {const} */ ([['WebSocket', 3], ['EventSource', 2]])) {
      const Base = G[name]
      if (typeof Base !== 'function') continue
      const Tracked = class extends Base {
        constructor(/** @type {any} */ url, /** @type {any} */ o) {
          super(url, o)
          const self = this
          const r = track('socket', `${name} ${String(url)}`, () => self.readyState !== closed)
          if (r) {
            this.__res = r
            EventTarget.prototype.addEventListener.call(this, 'close', () => release(r))
          }
        }
        close(/** @type {any} */ ...a) {
          release(this.__res)
          return super.close(...a)
        }
      }
      Object.defineProperty(Tracked, 'name', { value: name })
      for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) if (k in Base) Object.defineProperty(Tracked, k, { value: Base[k] })
      G[name] = Tracked
    }
  }

  // QX-RESOURCE-GROWTH: an owner whose disposals leave more open resources each time
  /** @type {Map<string, { last: number, rises: number, warned: boolean }>} */ const growth = new Map()
  /** @type {any[]} */ const warnings = []
  const RISES = 3

  /** the resources a component's disposed instances left open (what a leak looks like) */
  const leftOpen = (/** @type {any} */ rec) => [...open].filter((r) => r.inst?.rec === rec && !rec.instances.has(r.inst) && live(r))

  /** the HMR client calls this after an instance is disposed (unmounted) */
  function disposed(/** @type {any} */ inst) {
    if (!K) return
    const id = idOf(inst)
    const left = leftOpen(inst.rec)
    const g = growth.get(id) ?? { last: 0, rises: 0, warned: false }
    g.rises = left.length > g.last ? g.rises + 1 : 0
    g.last = left.length
    growth.set(id, g)
    if (g.rises >= RISES && !g.warned) {
      g.warned = true
      const kinds = [...new Set(left.map((r) => r.detail))]
      const w = {
        code: 'QX-RESOURCE-GROWTH',
        id,
        component: inst.rec.name,
        file: inst.rec.file,
        line: inst.rec.line,
        count: left.length,
        resources: kinds,
        message: `${inst.rec.name} leaves ${left.length} resources open after its last ${RISES} unmounts (${kinds.join(', ')}): return a cleanup from mount/effect that removes, clears, disconnects or closes each one`,
      }
      warnings.push(w)
      console.warn(`${w.code} ${w.file}:${w.line} ${w.message}`)
    }
  }

  // ------------------------------------------------------------------ DOM writes (which effect touched this node)

  /** @type {WeakMap<Node, { t: number, what: string, value: any, owner: any }[]>} */ const writes = new WeakMap()
  /** @type {WeakMap<object, { node: Node, what: string }>} each effect's last DOM write */ const writers = new WeakMap()
  let writeCount = 0

  function wrote(/** @type {Node} */ node, /** @type {string} */ what, /** @type {any} */ value) {
    const owner = q.getOwner()
    if (!isComputation(owner)) return // (setup and static content: not a binding)
    writeCount++
    const list = writes.get(node) ?? []
    const w = { t: now(), what, value: typeof value === 'string' && value.length > 80 ? value.slice(0, 77) + '…' : value, owner }
    const i = list.findIndex((x) => x.what === what && x.owner === owner)
    if (i >= 0) list.splice(i, 1)
    list.push(w)
    if (list.length > 8) list.shift()
    writes.set(node, list)
    writers.set(owner, { node, what })
  }

  function wrapRenderer() {
    const d = q.dom
    /** @type {any} */ const r = { ...d }
    r.setText = (/** @type {any} */ n, /** @type {any} */ v) => (d.setText(n, v), wrote(n, 'text', v))
    if (d.setAttribute) r.setAttribute = (/** @type {any} */ el, /** @type {string} */ k, /** @type {any} */ v) => (d.setAttribute(el, k, v), wrote(el, 'attr:' + k, v))
    if (d.setProperty) r.setProperty = (/** @type {any} */ el, /** @type {string} */ k, /** @type {any} */ v) => (d.setProperty(el, k, v), wrote(el, 'prop:' + k, typeof v === 'object' ? summary(v) : v))
    if (d.setClass) r.setClass = (/** @type {any} */ el, /** @type {string} */ k, /** @type {any} */ on) => (d.setClass(el, k, on), wrote(el, 'class:' + k, on))
    if (d.setStyle) r.setStyle = (/** @type {any} */ el, /** @type {string} */ k, /** @type {any} */ v) => (d.setStyle(el, k, v), wrote(el, 'style:' + k, v))
    // (content built in a fragment first, then moved into place: the write is the node's own)
    r.insert = (/** @type {any} */ p, /** @type {any} */ n, /** @type {any} */ b) => (d.insert(p, n, b), wrote(p.nodeType === 11 ? n : p, p.nodeType === 11 && n.nodeType === 3 ? 'text' : 'children', p.nodeType === 11 && n.nodeType === 3 ? n.data : null))
    if (d.listen)
      r.listen = (/** @type {any} */ ...a) => {
        quiet++
        try {
          return d.listen(...a)
        } finally {
          quiet--
        }
      }
    if (d.delegate)
      r.delegate = (/** @type {any} */ k) => {
        quiet++
        try {
          return d.delegate(k)
        } finally {
          quiet--
        }
      }
    q.setRenderer(r)
  }

  // ------------------------------------------------------------------ naming the graph's nodes

  /** @type {{ form: any, parts: any, owner: any, inst: any, i: number, probed?: Map<any, any> }[]} each form @qatjs/form made (dev) */ const forms = []
  /** @type {Map<string, any>} module stores, by HMR key */ const stores = new Map()

  /**
   * The signals the page has, by node: what `__qat.explain` and the graph call them. Rebuilt per
   * request (instances come and go).
   * @returns {Map<any, { id: string, name: string, kind: string, inst?: any, form?: any, field?: string, part?: string, fn?: any }>}
   */
  function names() {
    /** @type {Map<any, any>} */ const m = new Map()
    const put = (/** @type {any} */ f, /** @type {any} */ info) => {
      const n = f?.[q.SIG]
      if (n && typeof n === 'object' && !m.has(n)) m.set(n, { ...info, fn: f })
    }
    for (const inst of dev.instances()) {
      const id = idOf(inst)
      for (const [name, e] of inst.states) if (typeof e.value === 'function') put(e.value, { id: `${id}.${name}`, name: `${inst.rec.name}.${name}`, kind: e.value.set ? 'state' : 'derived', inst })
    }
    for (const [key, mod] of dev.modules) {
      const id = dev.graphId(key)
      if (mod.tag === 'store') {
        for (const k of Object.keys(mod.value)) {
          const f = mod.value[k]
          if (typeof f === 'function' && f[q.SIG] && typeof f[q.SIG] === 'object') put(f, { id: `${id}.${k}`, name: `${id.split('#')[1]}.${k}`, kind: f.set ? 'store state' : 'store derived' })
        }
      } else if (typeof mod.value === 'function') put(mod.value, { id, name: id.split('#')[1], kind: mod.value.set ? 'signal' : 'computed' })
    }
    for (const f of forms) {
      const fid = formId(f)
      const fname = f.inst ? `${f.inst.rec.name}.form#${f.i}` : `form#${f.i}`
      if (!f.probed) f.probed = probeForm(f)
      for (const [n, info] of f.probed) if (!m.has(n)) m.set(n, { ...info, id: `${fid}.${info.part}${info.field ? '.' + info.field : ''}`, name: `${fname}.${info.part}${info.field ? '.' + info.field : ''}`, form: f, inst: f.inst })
    }
    for (const e of G.__qat_dev_load?.() ?? []) for (const [k, s] of Object.entries(e.signals ?? {})) put(s, { id: `load:${e.key}.${k}`, name: `load ${e.key} .${k}`, kind: 'load' })
    return m
  }

  /** a form's id: its component's id and its order there (the graph's form nodes, in order: the panel joins them) */
  const formId = (/** @type {any} */ f) => (f.inst ? `${idOf(f.inst)}.form#${f.i}` : `form#${f.i}`)

  /** the nodes a form's per-field values are kept in: read each through a computed and see what it linked */
  function probeForm(/** @type {any} */ f) {
    /** @type {Map<any, any>} */ const out = new Map()
    const probe = (/** @type {() => any} */ read, /** @type {any} */ info) =>
      q.root((/** @type {any} */ dispose) => {
        const c = q.computed(read)
        try {
          c()
          for (const n of c[q.SIG][K.src] ?? []) if (!out.has(n)) out.set(n, info)
        } catch {}
        dispose()
      })
    const p = f.parts
    for (const field of Object.keys(p.schema)) {
      probe(() => p.messages[field], { part: 'errors', field, kind: 'form error' })
      probe(() => p.forced[field], { part: 'serverErrors', field, kind: 'form error' })
      probe(() => p.values[field], { part: 'values', field, kind: 'form value' })
      probe(() => p.touched[field], { part: 'touched', field, kind: 'form touched' })
    }
    if (p.attempted?.[q.SIG]) out.set(p.attempted[q.SIG], { part: 'attempted', kind: 'form state' })
    if (p.submitting?.[q.SIG]) out.set(p.submitting[q.SIG], { part: 'submitting', kind: 'form state' })
    return out
  }

  /** why a field is invalid: the element's failing constraint, as the browser reports it */
  function constraint(/** @type {any} */ f, /** @type {string} */ field) {
    const el = f.parts.els.get(field)
    if (!el) return null
    /** @type {string[]} */ const failing = []
    for (const k of ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput', 'customError']) if (el.validity[k]) failing.push(k)
    /** @type {Record<string, string>} */ const attrs = {}
    for (const a of ['type', 'required', 'pattern', 'minlength', 'maxlength', 'min', 'max', 'step']) if (el.hasAttribute(a)) attrs[a] = el.getAttribute(a)
    return { element: label(el), name: el.name, value: summary(el.value), valid: el.validity.valid, failing, validationMessage: el.validationMessage, constraints: attrs, message: summary(f.parts.messages[field]) }
  }

  // ------------------------------------------------------------------ the action log (adapter for @qatjs/devtools)

  /**
   * The contract @qatjs/devtools fulfils (snapshot, restore, patch, actions, onAction, lastWriter).
   * Until it is on the page, a local log stands in: component state writes and store actions,
   * with the event that caused them. `source` says which one answers.
   */
  /** @type {any} */ let api = null
  let source = 'local'
  /** @type {any[]} */ const log = []
  /** @type {Set<(e: any) => void>} */ const listeners = new Set()
  /** @type {any} */ let event = null
  let restoring = 0

  function connectDevtools() {
    const use = (/** @type {any} */ m) => {
      if (m && typeof m.snapshot === 'function' && typeof m.actions === 'function') (api = m), (source = '@qatjs/devtools')
    }
    use(G.__qat_devtools_api)
    if (api) return
    const spec = '@qatjs/devtools'
    // (resolved through the page's import map: present when the app depends on @qatjs/devtools)
    import(/* @vite-ignore */ spec).then(use, () => {})
  }

  const selector = (/** @type {any} */ el) => {
    if (!el?.nodeType) return null
    if (el.nodeType !== 1) el = el.parentElement
    const parts = []
    for (let e = el, i = 0; e && e.nodeType === 1 && i < 4; e = e.parentElement, i++) {
      if (e.id) {
        parts.unshift('#' + e.id)
        break
      }
      parts.unshift(e.localName + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : ''))
    }
    return parts.join(' > ')
  }

  function logEntry(/** @type {any} */ e) {
    if (restoring) return
    const entry = { t: now(), from: event?.type ?? 'call', target: event ? selector(event.target) : null, handler: null, ...e }
    log.push(entry)
    if (log.length > 200) log.shift()
    for (const l of listeners) l(entry)
  }

  /** each component state, wrapped once: its writes go to the local log */
  function onState(/** @type {any} */ inst, /** @type {string} */ name, /** @type {any} */ entry) {
    const s = entry.value
    if (typeof s !== 'function' || typeof s.set !== 'function' || s.__qatLogged) return
    const set = s.set
    const update = s.update
    const id = idOf(inst) + '.' + name
    // (each answers what the signal's own answers: `a = b = 0` compiles to `a.set(b.set(0))`, and a
    // wrapper that answered nothing made `a` undefined on a page with the devtools — and only there, D356)
    s.set = (/** @type {any} */ v) => {
      const r = set(v)
      logEntry({ signal: id, component: idOf(inst), value: summary(v) })
      return r
    }
    if (update)
      s.update = (/** @type {any} */ fn) => {
        const r = update(fn)
        logEntry({ signal: id, component: idOf(inst), value: summary(q.untrack(s)) })
        return r
      }
    s.__qatLogged = true
  }

  /**
   * A value as the panel shows it: its JSON. One that has none — a cycle, a BigInt — is named, not
   * thrown: with one such state in the app, the snapshot failed and the Stores tab showed nothing.
   */
  const plain = (/** @type {any} */ v) => {
    try {
      return JSON.parse(JSON.stringify(v ?? null))
    } catch (e) {
      return `[not JSON: ${/** @type {Error} */ (e).message.split('\n')[0]}]`
    }
  }
  const storeState = (/** @type {any} */ s) => {
    /** @type {Record<string, any>} */ const o = {}
    for (const k of Object.keys(s)) if (typeof s[k] === 'function' && typeof s[k].set === 'function') o[k] = plain(q.untrack(s[k]))
    return o
  }

  /** each module store: its actions go to the local log, one entry per field they changed */
  function onStore(/** @type {string} */ key, /** @type {any} */ s) {
    stores.set(key, s)
    const id = dev?.graphId(key) ?? key.replace(/^\//, '')
    for (const k of Object.keys(s)) {
      const act = s[k]
      if (typeof act !== 'function' || act[q?.SIG ?? Symbol.for('qat')]) continue
      const logged = (/** @type {any[]} */ ...a) => {
        const before = storeState(s)
        const r = act(...a)
        const after = storeState(s)
        for (const f of Object.keys(after)) if (JSON.stringify(before[f]) !== JSON.stringify(after[f])) logEntry({ signal: `${id}.${f}`, handler: `${id}.${k}`, value: summary(after[f]) })
        return r
      }
      // (the store and its view: `.qx` calls `cart.add()` on the view, `u(cart).add()`)
      s[k] = logged
      try {
        const view = typeof s === 'function' ? (q ? q.untrack(s) : s()) : null
        if (view && view[k] === act) view[k] = logged
      } catch {}
    }
  }

  /** @type {any} the local stand-in for @qatjs/devtools */
  const local = {
    snapshot() {
      /** @type {any} */ const snap = { $schema: 'local', version: 0, t: now(), stores: {}, state: {} }
      for (const [key, s] of stores) snap.stores[dev.graphId(key)] = storeState(s)
      for (const inst of dev.instances()) for (const [name, e] of inst.states) if (typeof e.value?.set === 'function') snap.state[`${idOf(inst)}.${name}`] = plain(q.untrack(e.value))
      return snap
    },
    restore(/** @type {any} */ s) {
      restoring++
      try {
        if (s?.patch) return local.restore(local.snapshotWith(s.id, s.value))
        for (const [key, st] of stores) {
          const saved = s.stores?.[dev.graphId(key)]
          if (saved) for (const k of Object.keys(saved)) st[k]?.set?.(saved[k])
        }
        for (const inst of dev.instances())
          for (const [name, e] of inst.states) {
            const id = `${idOf(inst)}.${name}`
            if (s.state && id in s.state && typeof e.value?.set === 'function') e.value.set(s.state[id])
          }
      } finally {
        restoring--
      }
    },
    /** a snapshot with one value changed */
    snapshotWith(/** @type {string} */ id, /** @type {any} */ value) {
      const snap = local.snapshot()
      for (const sid of Object.keys(snap.stores)) if (id.startsWith(sid + '.')) snap.stores[sid][id.slice(sid.length + 1)] = value
      if (id in snap.state) snap.state[id] = value
      return snap
    },
    patch: (/** @type {string} */ id, /** @type {any} */ value) => ({ patch: true, id, value }),
    actions: () => log.slice(),
    onAction(/** @type {(e: any) => void} */ fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    lastWriter(/** @type {string} */ id) {
      for (let i = log.length - 1; i >= 0; i--) if (log[i].signal === id || log[i].signal.startsWith(id + '.')) return log[i]
      return null
    },
  }
  const tools = () => api ?? local

  // (the event a write happened in: a capture listener on window, cleared once the handlers ran)
  for (const type of ['click', 'input', 'change', 'submit', 'keydown', 'pointerdown', 'focusout', 'popstate'])
    G.addEventListener?.(type, (/** @type {Event} */ e) => {
      event = e
      setTimeout(() => event === e && (event = null))
    }, { capture: true })

  // ------------------------------------------------------------------ the panel's requests

  /** an element: itself, or the one a selector finds */
  const elementOf = (/** @type {any} */ x) => (typeof x === 'string' ? G.document.querySelector(x) : x)

  /** the nodes a computation reads now */
  const sourcesOf = (/** @type {any} */ c) => (c && K.src ? (c[K.src] ?? []) : [])
  // (the HMR client's own reader of each state, for `__qat.explain`'s last updates, is not the app's)
  const observersOf = (/** @type {any} */ n) => (n && K.obs ? (n[K.obs] ?? []).filter((/** @type {any} */ o) => !o[K.fn]?.qatDev) : [])

  /** a node as the explain tree shows it: its name, value, last writer, and what it is derived from */
  function nodeTree(/** @type {any} */ n, /** @type {Map<any, any>} */ named, depth = 0, seen = new Set()) {
    const info = named.get(n)
    const derived = isComputation(n)
    /** @type {any} */ const t = {
      label: info?.name ?? (derived ? 'derived (unnamed)' : 'value (unnamed: a deep property or a local signal)'),
      kind: info?.kind ?? (derived ? 'derived' : 'signal'),
      id: info?.id ?? null,
      value: summary(nodeValue(n)),
      subscribers: observersOf(n).length,
      children: [],
    }
    if (info?.inst) t.component = where(info.inst)
    if (info?.id) {
      const w = tools().lastWriter?.(info.id)
      if (w) t.lastWriter = { t: w.t, handler: w.handler ?? null, from: w.from ?? null, target: w.target ?? null, value: w.value }
    }
    if (info?.form && info.field && (info.part === 'errors' || info.part === 'values')) {
      const c = constraint(info.form, info.field)
      if (c) t.children.push({ label: `${c.element} ${c.valid ? 'valid' : 'fails ' + c.failing.join(', ')}`, kind: 'constraint', id: null, value: c.value, constraint: c, failing: !c.valid, children: [] })
    }
    if (derived && depth < 6 && !seen.has(n)) {
      seen.add(n)
      for (const s of sourcesOf(n)) t.children.push(nodeTree(s, named, depth + 1, seen))
    }
    return t
  }

  /** the writes to an element (and its text) by effects, with what each effect reads */
  function touchedBy(/** @type {any} */ el, /** @type {Map<any, any>} */ named) {
    const list = [...(writes.get(el) ?? [])]
    for (const c of el.childNodes ?? []) if (c.nodeType === 3) list.push(...(writes.get(c) ?? []))
    return list.map((w) => ({
      what: w.what,
      value: summary(w.value),
      t: w.t,
      effect: where(instanceOf(w.owner)),
      reads: sourcesOf(w.owner).map((/** @type {any} */ s) => nodeTree(s, named)),
    }))
  }

  const methods = {
    status: () => ({
      attached: !!K,
      dev: !!dev,
      devtools: source,
      instances: dev ? dev.instances().length : 0,
      resources: open.size,
      writes: writeCount,
      warnings: warnings.length,
      url: G.location?.href,
      graph: G.__qat_dev ? '/.qat/graph.json' : '/graph.json',
    }),

    /** Explain, element-first: the instance, then each binding → signals → derived chain → constraint */
    explain(/** @type {any} */ x) {
      const el = elementOf(x)
      if (!el || !K) return null
      const named = names()
      const e = G.__qat?.explain?.(el) ?? null
      const attrs = el.attributes ? Object.fromEntries([...el.attributes].slice(0, 12).map((a) => [a.name, a.value])) : {}
      return { element: { label: label(el), selector: selector(el), attrs, disabled: !!el.disabled, text: summary((el.textContent ?? '').trim()) }, component: e, touched: touchedBy(el, named) }
    },

    /** Signals: every named signal with its subscribers (what kind each is), cold and large ones marked */
    signals() {
      if (!K) return []
      const named = names()
      return [...named].map(([n, info]) => {
        const obs = observersOf(n)
        // (a @qatjs/core/cold store field, 10b B3: its value without a read — a cold one in IndexedDB, with its size)
        const fn = /** @type {any} */ (info).fn
        const stored = !!fn?.cold
        const v = fn?.peek ? fn.peek() : nodeValue(n)
        let size = stored ? fn.size : 0
        if (!stored)
          try {
            size = JSON.stringify(v ?? null)?.length ?? 0
          } catch {}
        return {
          id: info.id,
          name: info.name,
          kind: info.kind,
          component: info.inst ? where(info.inst) : null,
          // (its instance among the component's live ones, from 1: a kept page and the shown one)
          instance: info.inst ? [...info.inst.rec.instances].indexOf(info.inst) + 1 : 0,
          value: summary(v),
          subscribers: obs.length,
          readers: obs.slice(0, 20).map((/** @type {any} */ o) => {
            const d = named.get(o)
            if (d) return { kind: 'derived', id: d.id, name: d.name }
            const w = writers.get(o)
            if (w) return { kind: 'dom', name: `${label(w.node.nodeType === 3 ? w.node.parentNode : w.node)} ${w.what}`, component: where(instanceOf(o)) }
            return { kind: 'effect', name: '', component: where(instanceOf(o)) }
          }),
          size,
          cold: obs.length === 0,
          stored,
          large: size > 10_000 || (Array.isArray(v) && v.length > 1000),
        }
      })
    },

    /** Resources: per owner, the open listeners, timers, observers and sockets */
    resources() {
      /** @type {Map<string, any>} */ const groups = new Map()
      let total = 0
      for (const r of open) {
        if (!live(r)) continue
        total++
        const mounted = r.inst ? r.inst.rec.instances.has(r.inst) : true
        const key = r.inst ? `${idOf(r.inst)}${mounted ? '' : ' (unmounted)'}` : '(no component)'
        const g = groups.get(key) ?? { owner: key, ...(where(r.inst) ?? {}), mounted, count: 0, resources: [] }
        g.count++
        g.resources.push({ id: r.id, kind: r.kind, detail: r.detail, where: r.where, age: now() - r.t })
        groups.set(key, g)
      }
      return { total, owners: [...groups.values()].sort((a, b) => b.count - a.count), warnings: warnings.slice() }
    },

    warnings: () => warnings.slice(),

    /** Loads: the cache, by key — age, pending, stale */
    loads() {
      const t = Date.now()
      return (G.__qat_dev_load?.() ?? []).map((/** @type {any} */ e) => {
        const age = e.time ? t - e.time : null
        return { key: e.key, loading: e.loading, pending: !!e.pending, age, stale: e.stale ?? 0, isStale: age == null ? false : age >= (e.stale ?? 0), subscribers: e.subscribers ?? null, data: summary(e.data), error: e.error == null ? null : summary(String(e.error?.message ?? e.error)) }
      })
    },

    /** Stores: each module store's state, derived values and actions; the log's source */
    stores() {
      return {
        source,
        stores: [...stores].map(([key, s]) => {
          const id = dev.graphId(key)
          /** @type {any} */ const o = { id, state: {}, derived: {}, actions: [] }
          for (const k of Object.keys(s)) {
            const f = s[k]
            if (typeof f !== 'function') continue
            if (f.set) o.state[k] = summary(q.untrack(f))
            else if (f[q.SIG] && typeof f[q.SIG] === 'object') o.derived[k] = summary(q.untrack(f))
            else o.actions.push(k)
          }
          return o
        }),
      }
    },
    actions: () => (tools().actions?.() ?? []).map((/** @type {any} */ e) => ({ ...e, value: summary(e.value) })),
    snapshot: () => tools().snapshot(),
    restore: (/** @type {any} */ s) => (tools().restore(s), true),
    /** edit one value: a snapshot patch, restored */
    patch: (/** @type {string} */ id, /** @type {any} */ value) => (tools().restore(tools().patch(id, value)), true),
    lastWriter: (/** @type {string} */ id) => tools().lastWriter?.(id) ?? null,

    /** Sync (@qatjs/core/sync, 12 B1): each shared room — where it stands, its version, its log, who else is in it */
    sync() {
      return Object.entries(G.__qat_rooms ?? {}).map(([room, [r, log, version]]) => ({ room, status: r.status(), version, ops: log.length, pending: r.pending(), others: Object.keys(r.others()).length, me: r.me }))
    },

    /** Federation: the remotes, their versions, the import maps' scopes */
    federation() {
      const remotes = Object.values(G.__qat_federation ?? {}).map((/** @type {any} */ r) => ({
        name: r.name,
        url: r.url,
        // (the shared packages' versions the remote was built with; the shell's map scopes a mismatch)
        versions: Object.fromEntries(Object.entries(r.shared ?? {}).map(([k, v]) => [k, /** @type {any} */ (v)?.version ?? null])),
        framework: r.framework ?? 'qat',
        mode: r.error ? 'unavailable' : r.dev ? 'dev' : 'built',
        source: r.source ?? null,
        exposes: Object.keys(r.exposes ?? {}),
        error: r.error ? String(r.error?.message ?? r.error) : null,
      }))
      const maps = [...G.document.querySelectorAll('script[type=importmap]')].map((s) => {
        try {
          return JSON.parse(s.textContent ?? '{}')
        } catch {
          return {}
        }
      })
      return { remotes, imports: Object.assign({}, ...maps.map((m) => m.imports ?? {})), scopes: Object.assign({}, ...maps.map((m) => m.scopes ?? {})) }
    },

    /** the current route (the router's dev hook) */
    route() {
      const r = G.__qat_dev_router?.route?.()
      return { url: G.location.pathname + G.location.search, path: r?.path ?? null, params: r?.params ?? null }
    },
  }

  /**
   * A snapshot's values by id, flat: module signals and store fields; each instance's state and form
   * fields (a second instance of a component is `id [2]`); the load cache by key. (Without
   * @qatjs/devtools, the panel's own snapshot: `stores` by store, `state` by id.)
   */
  function values(/** @type {any} */ snap) {
    /** @type {Map<string, any>} */ const out = new Map()
    for (const [id, st] of Object.entries(snap.stores ?? {})) for (const [k, v] of Object.entries(/** @type {any} */ (st))) out.set(`${id}.${k}`, v)
    for (const [id, v] of Object.entries(snap.state ?? {})) out.set(id, v)
    for (const [id, v] of Object.entries(snap.signals ?? {})) out.set(id, v)
    for (const inst of snap.instances ?? []) {
      const n = inst.n ? ` [${inst.n + 1}]` : ''
      for (const [id, v] of Object.entries(inst.signals ?? {})) out.set(id + n, v)
      for (const [id, form] of Object.entries(inst.forms ?? {})) for (const [k, v] of Object.entries(/** @type {any} */ (form))) out.set(`${id}.${k}${n}`, v)
    }
    for (const l of snap.loads ?? []) out.set(`load ${l.key}`, l.data)
    return out
  }

  // a snapshot after each action, while the panel is open (time travel)
  /** @type {any[]} */ let frames = []
  /** @type {(() => void) | null} */ let stopFrames = null
  /** @type {Record<string, any>} */ const more = {
    /** start keeping a snapshot after every action (the panel's time travel) */
    record() {
      if (stopFrames) return frames.length
      frames = [{ entry: null, snap: tools().snapshot() }]
      stopFrames = tools().onAction?.((/** @type {any} */ e) => {
        frames.push({ entry: { ...e, value: summary(e.value) }, snap: tools().snapshot() })
        if (frames.length > 201) frames.splice(1, 1)
      }) ?? null
      return frames.length
    },
    frames: () => frames.map((f, i) => ({ i, entry: f.entry })),
    /** frame `i`: the action that made it, and each value that differs from the frame before it */
    frame(/** @type {number} */ i) {
      const f = frames[i]
      if (!f) return null
      const before = frames[i - 1] ? values(frames[i - 1].snap) : new Map()
      const after = values(f.snap)
      /** @type {{ id: string, before: any, after: any }[]} */ const changes = []
      if (i > 0)
        for (const id of new Set([...before.keys(), ...after.keys()]))
          if (JSON.stringify(before.get(id)) !== JSON.stringify(after.get(id))) changes.push({ id, before: summary(before.get(id)), after: summary(after.get(id)) })
      return { i, entry: f.entry, url: f.snap.url, changes }
    },
    travel(/** @type {number} */ i) {
      const f = frames[i]
      if (!f) return false
      tools().restore(f.snap)
      return true
    },
  }
  Object.assign(methods, more)

  // ------------------------------------------------------------------ the agent

  const agent = {
    /** the HMR client is on the page: read its dev view, learn the runtime's fields, wrap the renderer */
    attach(/** @type {any} */ client) {
      if (K || !client?.dev) return
      dev = client.dev
      q = dev.qat
      K = introspect(q)
      wrapRenderer()
      // stores made before the agent attached (the extension attaches early; the drawer late)
      for (const [key, m] of dev.modules) if (m.tag === 'store' && !stores.has(key)) onStore(key, m.value)
      for (const inst of dev.instances()) for (const [name, e] of inst.states) onState(inst, name, e)
    },
    disposed,
    state: (/** @type {any} */ inst, /** @type {string} */ name, /** @type {any} */ entry) => K && onState(inst, name, entry),
    store: (/** @type {string} */ key, /** @type {any} */ s) => onStore(key, s),
    /** the panel's requests: a method name and its arguments; JSON back */
    call(/** @type {string} */ method, /** @type {any[]} */ ...args) {
      const m = /** @type {any} */ (methods)[method]
      if (!m) throw new Error(`devtools: no method ${method}`)
      return m(...args)
    },
    /** what the drawer passes elements to (in-page: no JSON) */
    methods,
    keys: () => K,
  }
  G.__qat_devtools_agent = agent
  G.__qat_dev_form = (/** @type {any} */ form, /** @type {any} */ parts) => {
    const owner = q?.getOwner() ?? null
    const inst = K && owner ? instanceOf(owner) : null
    const i = forms.filter((f) => f.inst === inst).length
    forms.push({ form, parts, owner, inst, i })
    // (a disposed instance's forms leave the list)
    if (inst && q) q.runWithOwner(owner, () => q.onCleanup(() => forms.splice(forms.findIndex((f) => f.form === form), 1)))
  }
  patchListeners()
  patchTimers()
  patchObservers()
  patchSockets()
  connectDevtools()
  if (G.__qat_hmr_client) agent.attach(G.__qat_hmr_client)
})()
