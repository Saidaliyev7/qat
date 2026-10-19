// The qat dev client (served at /@qat/hmr.js, never part of dist/): the error overlay and HMR
// (additions §2, fix prompt B10/B11). The compiler's dev output calls `hot.*`; the server decides
// the update kind and sends it over the WebSocket.
//
// Federation (Phase 4 addition): one client per page. A remote's modules import its own server's
// /@qat/hmr.js; that instance hands everything to the first one loaded (the shell's), so there is
// one registry and one swap mechanism over the one shared runtime. The client connects to its own
// server and to every remote whose manifest is in dev form (`hmr`); keys of a remote's files are
// prefixed with its name (B10), so two remotes' `button.qx` never collide.
import { batch, component, computed, getOwner, onCleanup, root, runWithOwner, signal, untrack } from 'qat'

const primary = globalThis.__qat_hmr_client
const HMR = primary ? primary.HMR : __QAT_HMR__
/** a host (the router's layouts) that post-processes each render, e.g. to fill `<qat-outlet>` */
const AFTER = Symbol.for('qat.hot')
// packages with dev-only hooks (the router's table swap) look for this
globalThis.__qat_dev = true
/** a file's key: `<remote>:` (a federation remote's file, by its origin) + its path */
const base = (url) => {
  const u = new URL(url, location.href)
  const remote = Object.values(globalThis.__qat_federation ?? {}).find((r) => new URL(r.url).origin === u.origin && u.origin !== location.origin)
  return (remote ? remote.name + ':' : '') + u.pathname
}

// ---------------------------------------------------------------- components

/** file#name → { impl, sig, wrapper, instances } */
const registry = new Map()
/** the instance whose setup is running (state calls attach to it) */
let current = null
/** swaps collected while an updated module executes, applied together */
let queued = []

function run(inst, props) {
  const outer = current
  current = inst
  inst.prev = inst.states
  inst.states = new Map()
  inst.reset = []
  try {
    return inst.rec.impl(props)
  } finally {
    current = outer
    if (inst.reset.length) toast(`state reset: ${inst.reset.join(', ')}`)
  }
}

const own = {
  /** a component behind a wrapper whose implementation can be swapped */
  c(url, name, impl, sig) {
    const key = base(url) + '#' + name
    let rec = registry.get(key)
    if (rec) {
      const changed = rec.sig !== sig
      rec.impl = impl
      rec.sig = sig
      Object.assign(rec.wrapper, impl)
      queued.push(() => (changed ? rerender(parentsOf(rec)) : rerender([...rec.instances])))
      return rec.wrapper
    }
    rec = { impl, sig, instances: new Set() }
    const wrapper = function (props) {
      // the instance's content sits between two stable markers; a swap replaces what is between them
      const inst = { rec, states: new Map(), parent: current, start: document.createComment(''), end: document.createComment(''), dispose: null }
      const after = props?.[AFTER]
      const outer = getOwner()
      inst.render = (place) =>
        runWithOwner(outer, () =>
          root((dispose) => {
            inst.dispose = dispose
            // the host's post-processing runs in the instance's owner (pages inject what a layout provides)
            return component((p) => {
              const r = run(inst, p)
              const nodes = nodesOf(after ? after(r) : r)
              place?.(nodes) // in the document before this render's mount hooks run
              return nodes
            }, props)
          }),
        )
      rec.instances.add(inst)
      onCleanup(() => (rec.instances.delete(inst), inst.dispose()))
      return [inst.start, ...inst.render(), inst.end]
    }
    wrapper.hot = true
    Object.assign(wrapper, impl)
    rec.wrapper = wrapper
    registry.set(key, rec)
    return wrapper
  },
  /** component state, kept across swaps by name while its initializer kind is unchanged (B10) */
  s(name, tag, make) {
    const inst = current
    if (!inst) return make()
    const old = inst.prev?.get(name)
    const keep = old && old.tag === tag
    const entry = keep ? old : { tag, value: make() }
    if (!keep && inst.prev?.size) inst.reset.push(name)
    inst.states.set(name, entry)
    return entry.value
  },
  /** module-scope state: by file and name */
  m(url, name, tag, make) {
    return keyed(base(url) + '#' + name, tag, make)
  },
  /** a module-scope signal in a plain module: `export const x = signal(…)` */
  signal(url, name, signalFn, ...args) {
    return keyed(base(url) + '#' + name, 'signal', () => signalFn(...args))
  },
  /**
   * a module-scope store: keeps its state; `actions` and `derived` are swapped (they read the live
   * definition, and derived values recompute); `persist` is not re-hydrated
   */
  store(url, name, storeFn, def) {
    const key = base(url) + '#' + name
    const old = modules.get(key)
    if (old?.tag !== 'store') {
      const live = { def, version: signal(0) }
      const from = (group, f) => def[group] && Object.fromEntries(Object.keys(def[group]).map((k) => [k, f(k)]))
      const value = storeFn({
        ...def,
        derived: from('derived', (k) => (s) => (live.version(), live.def.derived?.[k]?.(s))),
        actions: from('actions', (k) => (s, ...a) => live.def.actions?.[k]?.(s, ...a)),
      })
      modules.set(key, { tag: 'store', value, live })
      return value
    }
    const { value: s, live } = old
    live.def = def
    const view = untrack(s)
    // added entries
    for (const k in def.actions ?? {})
      if (!(k in s)) {
        const act = (...a) => {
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
  css(id, text) {
    let sheet = sheets.get(id)
    if (!sheet) sheets.set(id, (sheet = new CSSStyleSheet())), (document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet])
    sheet.replaceSync(text)
  },
}
/** the page's one client (this instance, or the one loaded first) */
export const hot = primary ? primary.hot : own
const modules = new Map()
const sheets = new Map()
function keyed(key, tag, make) {
  const old = modules.get(key)
  if (old && old.tag === tag) return old.value
  const entry = { tag, value: make() }
  modules.set(key, entry)
  return entry.value
}

/** the nearest instance above each instance (a signature change re-renders the parent) */
function parentsOf(rec) {
  const out = new Set()
  for (const i of rec.instances) i.parent ? out.add(i.parent) : (location.reload(), out.clear())
  return [...out]
}

/** what a render produced, as nodes (fragments opened) */
function nodesOf(v, out = []) {
  if (v == null || v === false || v === true) return out
  if (Array.isArray(v)) v.forEach((x) => nodesOf(x, out))
  else if (v.nodeType === 11) out.push(...v.childNodes)
  else out.push(v.nodeType ? v : document.createTextNode(String(v)))
  return out
}

/**
 * Re-render instances in place: the previous owner is disposed (effects, watch, load, listeners:
 * the normal unmount path), its DOM removed, and setup runs again with the new implementation.
 * An instance that is not in the document (a kept page away) keeps its version.
 */
function rerender(instances) {
  const focused = document.activeElement?.id
  const scroll = [scrollX, scrollY]
  for (const inst of instances) {
    const parent = inst.start.parentNode
    if (!parent) continue
    inst.dispose()
    while (inst.start.nextSibling && inst.start.nextSibling !== inst.end) inst.start.nextSibling.remove()
    inst.render((nodes) => nodes.forEach((n) => parent.insertBefore(n, inst.end)))
  }
  if (focused) document.getElementById(focused)?.focus()
  scrollTo(...scroll)
}

// ---------------------------------------------------------------- overlay and toast

let box
let afterDismiss = null
/** show diagnostics (or a runtime error) with their source location */
export const overlay = primary ? primary.overlay : show
function show({ file, diagnostics, error }) {
  box?.remove()
  box = document.createElement('qat-overlay')
  const items = diagnostics ?? [{ code: 'runtime', message: String(error?.stack ?? error), line: '', col: '' }]
  box.attachShadow({ mode: 'open' }).innerHTML = `<style>
  :host { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.65); font: 14px/1.5 ui-monospace, monospace; pointer-events: none; }
  .card { pointer-events: auto; margin: 10vh auto; max-width: 52rem; background: #1e1e1e; color: #eee; padding: 1.25rem 1.5rem; border-top: 4px solid #e5484d; white-space: pre-wrap; }
  .loc { color: #8ab4f8; } .code { color: #e5484d; } button { float: right; }
  </style><div class="card"><button>×</button>${items
    .map((d) => `<p><span class="loc">${esc(file ?? '')}${d.line ? `:${d.line}:${d.col}` : ''}</span> <span class="code">${esc(d.code)}</span><br>${esc(d.message)}</p>`)
    .join('')}</div>`
  box.shadowRoot.querySelector('button').onclick = () => (box.remove(), (box = null), afterDismiss?.())
  document.body.append(box)
}
const clearOverlay = () => (box?.remove(), (box = null))
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])

function toast(text) {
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
async function reimport(url, t, kind) {
  queued = []
  const fresh = await import(`${url}${url.includes('?') ? '&' : '?'}t=${t}`)
  const swaps = queued
  queued = []
  swaps.forEach((f) => f())
  // a route table on its own (not a router() call, which swaps itself): the router replaces it in place
  if (kind === 'routes' && fresh.default && typeof fresh.default === 'object') {
    const prev = tables.get(url) ?? (await import(url)).default
    tables.set(url, fresh.default)
    return globalThis.__qat_dev_router?.__table(prev, fresh.default) ? 1 : 0
  }
  return swaps.length
}

async function apply(msg, origin) {
  const at = (f) => new URL(f, origin).href
  switch (msg.kind) {
    case 'style':
      return hot.css(msg.id, msg.css)
    case 'css': {
      // a stylesheet: <link> gets a new URL; an imported one re-runs its module (same <style>)
      const link = [...document.querySelectorAll('link[rel=stylesheet]')].find((l) => l.href.split('?')[0] === at(msg.file))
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
function reload(reason) {
  try {
    if (reason) sessionStorage.setItem('qat:reload', reason)
  } catch {}
  location.reload()
}

/** listen to one dev server: this page's, or a federation remote's */
const sockets = new Map()
function connect(url) {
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
      globalThis.__qat_hmr = { remote: msg.remote ?? null, kind: msg.kind, file: msg.file, sent: msg.t, server: msg.server, received, applied: Date.now() }
    } catch (error) {
      // a runtime error during a swap: show it, then reload when dismissed
      afterDismiss = () => location.reload()
      show({ file: msg.file, error })
    }
  }
}

if (!primary) {
  globalThis.__qat_hmr_client = { hot, overlay, HMR, connect }
  // this server, then every remote served by `qat dev` (federate() ran before the app's modules)
  connect(`ws://${new URL(import.meta.url).host}/__qat/hmr`)
  for (const r of Object.values(globalThis.__qat_federation ?? {})) if (r.dev && r.hmr) connect(r.hmr)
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
