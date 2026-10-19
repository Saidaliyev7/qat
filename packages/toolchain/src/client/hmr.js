// The qat dev client (served at /@qat/hmr.js, never part of dist/): the error overlay and HMR
// (additions §2, fix prompt B10/B11). The compiler's dev output calls `hot.*`; the server decides
// the update kind and sends it over the WebSocket.
import { batch, component, computed, getOwner, onCleanup, root, runWithOwner, signal, untrack } from 'qat'

const HMR = __QAT_HMR__
/** a host (the router's layouts) that post-processes each render, e.g. to fill `<qat-outlet>` */
const AFTER = Symbol.for('qat.hot')
// packages with dev-only hooks (the router's table swap) look for this
globalThis.__qat_dev = true
const base = (url) => new URL(url, location.href).pathname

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

export const hot = {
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
export function overlay({ file, diagnostics, error }) {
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

/** re-execute `file` (the new version), then apply the swaps it queued */
async function reimport(file, t) {
  queued = []
  await import(`${file}?t=${t}`)
  const swaps = queued
  queued = []
  swaps.forEach((f) => f())
  return swaps.length
}

async function apply(msg) {
  switch (msg.kind) {
    case 'style':
      return hot.css(msg.id, msg.css)
    case 'css': {
      // a stylesheet: <link> gets a new URL; an imported one re-runs its module (same <style>)
      const link = [...document.querySelectorAll('link[rel=stylesheet]')].find((l) => new URL(l.href).pathname === msg.file)
      if (link) return new Promise((done) => ((link.onload = done), (link.href = `${msg.file}?t=${msg.t}`)))
      return import(`${msg.file}?import&t=${msg.t}`)
    }
    default: {
      // component, module, routes: re-execute each boundary; a component module that swapped nothing reloads
      let swapped = 0
      for (const f of msg.files) swapped += await reimport(f, msg.t)
      if (msg.kind === 'component' && !swapped) location.reload()
    }
  }
}

{
  // the server this client came from (a federation remote in dev has its own)
  const ws = new WebSocket(`ws://${new URL(import.meta.url).host}/__qat`)
  ws.onmessage = async (e) => {
    const received = Date.now()
    const msg = JSON.parse(e.data)
    if (msg.kind === 'connected') return
    if (msg.kind === 'error') return overlay(msg)
    if (!HMR || msg.kind === 'reload') return location.reload()
    try {
      await apply(msg)
      clearOverlay()
      globalThis.__qat_hmr = { kind: msg.kind, file: msg.file, sent: msg.t, server: msg.server, received, applied: Date.now() }
    } catch (error) {
      // a runtime error during a swap: show it, then reload when dismissed
      afterDismiss = () => location.reload()
      overlay({ file: msg.file, error })
    }
  }
}
