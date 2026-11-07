// State exploration (9c B6, additions §6.4): `explore()` searches the event orders that break a
// component's `invariant()` rules. Each sequence runs in the real runtime, in the test's document
// (happy-dom), through render() — nothing is simulated:
//
//   - the events a state offers are read from it: each element with an `on:` handler (one row of a
//     list per handler), each mocked call waiting (answered ok or failed, in any order; a call whose
//     signal was aborted may still answer, late), the next timer, the unmount, and with `keep` the
//     suspend and the restore;
//   - every sequence up to `depth` (5) is tried, breadth first, a state seen before not expanded
//     again (its DOM, its signals, its calls and timers); then a seeded random walk (2000 runs);
//   - the bounds are counts, so a result does not depend on the machine; the time only stops a run
//     that would not end, and the report then says `capped: 'time'`;
//   - after every step every live rule is evaluated; a sequence that breaks one is minimized (delta
//     debugging) and replayed once more to say why, in signal terms.
//
// A finding is real: it ran. An absence of findings is bounded by the depth and the walk, not a
// proof. A rule that reads what no event changes is QX-INVARIANT-UNMODELED (the compiler reports it).
//
//   const report = await explore(Save, { mock: { api } })
//   const report = await explore({ load: async () => (vi.resetModules(), (await import('./save.qx')).default) }, { mock: async () => ({ api: (await import('./api.js')).api }) })
import { untrack } from '@qatjs/core'
import { render, normalize } from './index.js'
import { broken, keyOf, rules, state } from './rules.js'

/** @type {any} */ let devtools = null
await import('@qatjs/devtools').then(
  (m) => (devtools = m),
  () => {},
)

const G = /** @type {any} */ (globalThis)
// (the explorer's own waiting uses the real timers; the component's are the explorer's clock)
/**
 * The platform's network, gated from the moment explore loads — before the app's modules, which may
 * keep a reference to `fetch` or a socket class: a run answers it (installNetwork); outside a run,
 * while explore() runs, it is refused and recorded, and the exploration stops: QX-EXPLORE-UNMOCKED,
 * never a real request (14 D, the owner). Outside explore() it is the platform's.
 * @type {{ fetch: any, XMLHttpRequest: any, WebSocket: any, EventSource: any } | null}
 */
let net = null
/** what reached the network outside a run while explore() ran */
const strays = /** @type {string[]} */ ([])
const platform = { fetch: G.fetch, XMLHttpRequest: G.XMLHttpRequest, WebSocket: G.WebSocket, EventSource: G.EventSource }
const refuse = (/** @type {string} */ what) => (strays.push(what), new TypeError(`explore: ${what} outside a run, not sent`))
if (platform.fetch)
  G.fetch = function (/** @type {any} */ input, /** @type {any} */ init) {
    // (@qatjs/core/i18n's dev catalog, `/@qatjs/i18n/en.json`: the framework's own, answered here from the
    // catalogs qatjs test compiled — empty without — never sent, whether a run is on or not)
    const cat = /\/@qatjs\/i18n\/([\w-]+)\.json$/.exec(String(input?.url ?? input))
    if (cat && (net || state.exploring)) return Promise.resolve(new Response(JSON.stringify({ locale: cat[1], messages: G.__qat_test_catalogs?.[cat[1]] ?? {} }), { headers: { 'content-type': 'application/json' } }))
    if (net) return net.fetch(input, init)
    if (state.exploring) return Promise.reject(refuse(`fetch ${String(input?.url ?? input)}`))
    return platform.fetch.apply(this, arguments)
  }
for (const k of /** @type {const} */ (['XMLHttpRequest', 'WebSocket', 'EventSource']))
  if (platform[k])
    G[k] = function (/** @type {unknown[]} */ ...a) {
      if (net) return new net[k](...a)
      if (state.exploring) throw refuse(`${k} ${String(a[0] ?? '')}`)
      return new platform[k](...a)
    }
/**
 * Load the component to explore (`qatjs check --explore`'s spec does): a request its modules make as
 * they load is refused and recorded, and the exploration that follows stops on it — QX-EXPLORE-UNMOCKED.
 * @template T @param {() => Promise<T>} fn @returns {Promise<T>}
 */
export async function loading(fn) {
  const was = state.exploring
  state.exploring = true
  try {
    return await fn()
  } finally {
    state.exploring = was
  }
}
const real = { setTimeout: G.setTimeout, clearTimeout: G.clearTimeout, setInterval: G.setInterval, clearInterval: G.clearInterval, now: Date.now, raf: G.requestAnimationFrame, caf: G.cancelAnimationFrame, ric: G.requestIdleCallback, cic: G.cancelIdleCallback, immediate: G.setImmediate }
const T0 = 1_767_225_600_000 // (2026-01-01: every run starts at the same time)
// (this file in a stack frame: its path without the drive — /D:/a/… as a URL, D:/a/… in a Windows
// frame — so that it is found on every OS, 14 D)
const SELF = new URL(import.meta.url).pathname.replace(/^\/[A-Za-z]:/, '')
/** a stack frame of an instrument (its timers are not the app's): @qatjs/devtools, qat/test's own sources */
const TOOL = /[\\/](?:@qatjs[\\/])?devtools[\\/](?:src|dist)[\\/]|[\\/](?:packages|@qatjs)[\\/]test[\\/]src[\\/]/

/**
 * @typedef {{ kind: string, event?: string, target?: string, value?: unknown, key?: string, load?: string, outcome?: string, nth?: number, ms?: number, handler?: string }} Step
 * @typedef {{ n: number, name: string, args: unknown[], status: 'pending' | 'aborted' | 'done', resolve: (v: unknown) => void, reject: (e: unknown) => void, origin?: Element | null, real?: (...a: unknown[]) => unknown }} Call
 * @typedef {{ rule: string, message: string, where: string, sequence: Step[], step: number, threw: string | null, reason: string, fix: { pattern: string, message: string } | null, found: 'search' | 'walk', depth: number }} Finding
 */

/** the step as the report shows it: `click .save`, `response api.save ok`, `unmount` */
export function label(/** @type {Step} */ s) {
  if (s.kind === 'event') return `${s.event}${s.key ? ` ${s.key}` : ''} ${s.target}${s.value !== undefined ? ` = ${JSON.stringify(s.value)}` : ''}`
  if (s.kind === 'response') return `response ${s.load}${s.nth ? `#${s.nth + 1}` : ''} ${s.outcome}`
  if (s.kind === 'wait') return `timer (+${s.ms} ms)`
  return s.kind
}

/** a seeded random (mulberry32): the same seed walks the same way */
function random(/** @type {number} */ seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve()
}

/** the shortest selector that names `el` alone: its tag and classes, its name, else its path */
export function short(/** @type {Element} */ el) {
  const tag = el.tagName.toLowerCase()
  // (an id with a number in it is generated — `field-3`, `select-1` — and differs from run to run)
  const tries = [el.getAttribute('name') && `${tag}[name="${el.getAttribute('name')}"]`, el.id && !/\d/.test(el.id) && `#${CSS.escape(el.id)}`, el.classList.length && tag + [...el.classList].filter((c) => !/^q-/.test(c)).map((c) => `.${CSS.escape(c)}`).join(''), el.getAttribute('aria-label') && `${tag}[aria-label="${el.getAttribute('aria-label')}"]`]
  for (const t of tries) if (t && t !== tag && document.querySelectorAll(t).length === 1) return t
  // its path of tags from the nearest stable id (or the body), each with :nth-of-type when needed
  const path = []
  for (let e = /** @type {Element | null} */ (el); e && e !== document.body; e = e.parentElement) {
    if (e.id && !/\d/.test(e.id)) {
      path.unshift(`#${CSS.escape(e.id)}`)
      break
    }
    const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e?.tagName) : []
    path.unshift(e.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''))
  }
  return path.join(' > ')
}

/** a value the field accepts: by its type, its pattern (digits), its minimum length — else 'x' */
function sample(/** @type {Element} */ el) {
  const type = (el.getAttribute('type') ?? 'text').toLowerCase()
  const digits = /^(?:\\d|\[0-9\])\{(\d+)\}$/.exec(el.getAttribute('pattern') ?? '')
  let v = type === 'email' ? 'ada@example.com' : type === 'number' || type === 'range' ? '1' : type === 'tel' ? '+994501234567' : type === 'url' ? 'https://example.com' : type === 'date' ? '2026-01-01' : digits ? '1'.repeat(Number(digits[1])) : 'x'
  const min = Number(el.getAttribute('minlength') ?? 0)
  if (v.length < min) v = v.padEnd(min, 'x')
  return v
}

/** an element the user cannot act on: disabled, or inside a disabled fieldset */
const inert = (/** @type {Element} */ el) => /** @type {any} */ (el).disabled === true || !!el.closest('fieldset[disabled]') || !!el.closest('[inert]')

/**
 * One run: a fresh instance of the component, its clock and its mocked calls; steps applied one by
 * one; what the state offers next, the rules it breaks, its fingerprint.
 */
class Session {
  /** @param {any} o @param {any} Comp @param {Record<string, any>} mocks */
  constructor(o, Comp, mocks) {
    this.o = o
    /** @type {Call[]} */ this.calls = []
    /** @type {{ id: number, at: number, fn: Function, args: unknown[], every: number }[]} */ this.timers = []
    this.clock = T0
    this.mounted = true
    this.suspended = false
    /** @type {(() => void)[]} */ this.undo = []
    /** @type {unknown[]} */ this.errors = []
    /** @type {string[]} */ this.hashErrors = []
    const error = console.error
    console.error = (/** @type {unknown[]} */ ...a) => void this.errors.push(a[0])
    this.undo.push(() => (console.error = error))
    // (all or nothing: a render that throws leaves no clock, mock or patch behind for the next run)
    try {
      this.installClock()
      this.installMocks(mocks)
      this.installNetwork()
      this.installListen()
      for (const r of [...rules]) if (r.owned) rules.delete(r)
      this.r = render(Comp, o.props ?? {})
    } catch (e) {
      for (const f of this.undo.reverse()) f()
      throw e
    }
  }
  installClock() {
    // (ids of their own, far from the platform's: a clear finds whose timer it is)
    let next = 1e9
    const add = (/** @type {Function} */ fn, /** @type {number} */ ms = 0, /** @type {unknown[]} */ args = [], every = 0) => {
      const id = next++
      this.timers.push({ id, at: this.clock + Math.max(0, Number(ms) || 0), fn, args, every })
      return id
    }
    const drop = (/** @type {any} */ id, /** @type {Function} */ platform) => (this.timers.some((t) => t.id === id) ? void (this.timers = this.timers.filter((t) => t.id !== id)) : platform(id))
    // The clock is the app's: the timers the instruments set — @qatjs/devtools (its per-event
    // context, cleared on the next tick), qat/test — run on the real one. A tool's timer caught here
    // would never fire, and what it guards would stay set for every later run (9c's case 07).
    // (the caller: the first frame outside this file — a handler runs under qat/test's own frames, so
    // only the frame that called the timer says whose it is)
    const tool = () => TOOL.test((new Error().stack ?? '').split('\n').slice(1).find((l) => !l.includes(SELF)) ?? '')
    G.setTimeout = (/** @type {Function} */ fn, /** @type {number} */ ms, /** @type {unknown[]} */ ...a) => (tool() ? real.setTimeout(fn, ms, ...a) : add(fn, ms, a))
    G.clearTimeout = (/** @type {any} */ id) => drop(id, real.clearTimeout)
    G.setInterval = (/** @type {Function} */ fn, /** @type {number} */ ms, /** @type {unknown[]} */ ...a) => (tool() ? real.setInterval(fn, ms, ...a) : add(fn, ms, a, Math.max(1, Number(ms) || 1)))
    G.clearInterval = (/** @type {any} */ id) => drop(id, real.clearInterval)
    G.requestAnimationFrame = (/** @type {Function} */ fn) => add(() => fn(this.clock), 16)
    G.cancelAnimationFrame = (/** @type {any} */ id) => drop(id, real.caf ?? (() => {}))
    G.requestIdleCallback = (/** @type {Function} */ fn) => add(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 1)
    G.cancelIdleCallback = (/** @type {any} */ id) => drop(id, real.cic ?? (() => {}))
    Date.now = () => this.clock
    this.undo.push(() => {
      G.setTimeout = real.setTimeout
      G.clearTimeout = real.clearTimeout
      G.setInterval = real.setInterval
      G.clearInterval = real.clearInterval
      G.requestAnimationFrame = real.raf
      G.cancelAnimationFrame = real.caf
      G.requestIdleCallback = real.ric
      G.cancelIdleCallback = real.cic
      Date.now = real.now
    })
  }
  /** each function of the mocked objects: a call the explorer answers (its AbortSignal followed) */
  installMocks(/** @type {Record<string, any>} */ mocks) {
    /** `owner[k]`, a function, becomes a call the explorer answers */
    const mock = (/** @type {any} */ owner, /** @type {string} */ k, /** @type {string} */ id) => {
      const v = owner[k]
      owner[k] = (/** @type {unknown[]} */ ...args) =>
        new Promise((resolve, reject) => {
          /** @type {Call} */ const c = { n: this.calls.length, name: id, args, status: 'pending', resolve, reject, origin: this.origin, real: v.bind(owner) }
          this.calls.push(c)
          const sig = /** @type {AbortSignal | undefined} */ (args.find((a) => a instanceof AbortSignal) ?? /** @type {any} */ (args.find((a) => /** @type {any} */ (a)?.signal instanceof AbortSignal))?.signal)
          sig?.addEventListener('abort', () => c.status === 'pending' && (c.status = 'aborted'))
          if (sig?.aborted) c.status = 'aborted'
        })
      this.undo.push(() => (owner[k] = v))
    }
    const every = (/** @type {any} */ obj, /** @type {string} */ name, depth = 0) => {
      if (!obj || (typeof obj !== 'object' && typeof obj !== 'function') || depth > 4) return
      for (const k of Object.keys(obj)) typeof obj[k] === 'function' ? mock(obj, k, `${name}.${k}`) : every(obj[k], `${name}.${k}`, depth + 1)
    }
    for (const [name, obj] of Object.entries(mocks)) {
      const only = this.o.only?.[name]
      if (!only) every(obj, name)
      else
        // (only the calls named — `orders.create`, `navigate` — the rest of the object stays itself)
        for (const path of only) {
          const keys = path.split('.')
          const last = /** @type {string} */ (keys.pop())
          let at = obj
          for (const k of keys) at = at?.[k]
          if (at && typeof at[last] === 'function') mock(at, last, `${name}.${path}`)
        }
    }
  }
  /**
   * The platform's network, in every run (14 D, the owner): a run never reaches a server. `fetch` and
   * XMLHttpRequest are calls the explorer answers — `fetch GET /api/orders`, ok (a 200 with
   * `answers[name]` as JSON, else null) or failed (a network error) — whatever module makes them;
   * WebSocket and EventSource connect to nothing (the page as offline: no message ever comes).
   */
  installNetwork() {
    const call = (/** @type {string} */ name, /** @type {unknown[]} */ args, /** @type {AbortSignal | undefined} */ sig, /** @type {(v: unknown) => void} */ resolve, /** @type {(e: unknown) => void} */ reject) => {
      /** @type {Call} */ const c = { n: this.calls.length, name, args, status: 'pending', resolve, reject, origin: this.origin }
      this.calls.push(c)
      sig?.addEventListener('abort', () => c.status === 'pending' && (c.status = 'aborted'))
      if (sig?.aborted) c.status = 'aborted'
    }
    const path = (/** @type {any} */ u) => new URL(String(u), G.location?.href ?? 'http://localhost/').pathname
    const fetch = (/** @type {any} */ input, /** @type {any} */ init) =>
      new Promise((resolve, reject) => {
        const method = String(init?.method ?? input?.method ?? 'GET').toUpperCase()
        // (a Response when answered, and the error a failed fetch is: a network error)
        call(`fetch ${method} ${path(input?.url ?? input)}`, [input, init], init?.signal ?? input?.signal, (v) => resolve(new Response(JSON.stringify(v ?? null), { status: 200, headers: { 'content-type': 'application/json' } })), (e) => reject(e instanceof DOMException ? e : new TypeError('Failed to fetch')))
      })
    const XMLHttpRequest = class extends EventTarget {
      readyState = 0
      status = 0
      responseText = ''
      response = null
      /** @type {any} */ onload = null
      /** @type {any} */ onerror = null
      /** @type {any} */ onreadystatechange = null
      /** @type {any} */ onabort = null
      #m = 'GET'
      #u = ''
      open(/** @type {string} */ m, /** @type {string} */ u) {
        this.#m = String(m).toUpperCase()
        this.#u = u
        this.readyState = 1
      }
      setRequestHeader() {}
      getResponseHeader() {
        return this.readyState === 4 ? 'application/json' : null
      }
      abort() {}
      send(/** @type {unknown} */ body) {
        const fire = (/** @type {string} */ type) => {
          this.dispatchEvent(new Event(type))
          ;/** @type {any} */ (this)['on' + type]?.(new Event(type))
        }
        call(`xhr ${this.#m} ${path(this.#u)}`, [this.#u, body], undefined, (v) => {
          Object.assign(this, { readyState: 4, status: 200, responseText: JSON.stringify(v ?? null), response: JSON.stringify(v ?? null) })
          fire('readystatechange')
          fire('load')
        }, () => {
          this.readyState = 4
          fire('readystatechange')
          fire('error')
        })
      }
    }
    /** a socket to nothing: it never opens, nothing ever comes (the page offline) */
    const inert = class extends EventTarget {
      static CONNECTING = 0
      static OPEN = 1
      static CLOSING = 2
      static CLOSED = 3
      readyState = 0
      constructor(/** @type {any} */ url) {
        super()
        this.url = String(url)
      }
      send() {}
      close() {
        this.readyState = 3
      }
    }
    net = { fetch, XMLHttpRequest, WebSocket: inert, EventSource: inert }
    this.undo.push(() => (net = null))
  }
  /** the events attached directly (submit, change, focus…): delegated ones are found on the elements */
  installListen() {
    // (on Element itself: the DOM's classes may override it below EventTarget)
    const proto = G.Element.prototype
    const own = Object.getOwnPropertyDescriptor(proto, 'addEventListener')
    const add = proto.addEventListener
    // (defined, not assigned: an inherited property may not be writable)
    Object.defineProperty(proto, 'addEventListener', {
      configurable: true,
      writable: true,
      value: function (/** @type {string} */ type, /** @type {any} */ fn, /** @type {any} */ opts) {
        // (on the element itself: the element the DOM calls this on may not be the one a query returns)
        ;(this.__qatOn ??= new Set()).add(type)
        return add.call(this, type, fn, opts)
      },
    })
    this.undo.push(() => (own ? Object.defineProperty(proto, 'addEventListener', own) : delete proto.addEventListener))
  }
  /** what this state offers */
  events() {
    /** @type {Step[]} */ const out = []
    const o = this.o
    if (this.mounted && !this.suspended) {
      /** @type {Map<string, number>} */ const perHandler = new Map()
      for (const el of document.body.querySelectorAll('*')) {
        if (inert(el)) continue
        const own = /** @type {Set<string> | undefined} */ (/** @type {any} */ (el).__qatOn)
        const has = (/** @type {string} */ t) => /** @type {any} */ (el)['$$' + t] || own?.has(t)
        const target = () => short(el)
        /** one row of a list per handler: a handler's first two elements */
        const fresh = (/** @type {string} */ t) => {
          const id = /** @type {any} */ (el)['$$' + t]?.qatHandler
          if (!id) return true
          const n = perHandler.get(id + t) ?? 0
          perHandler.set(id + t, n + 1)
          return n < 2
        }
        if (has('click') && fresh('click')) out.push({ kind: 'event', event: 'click', target: target() })
        if (has('input') && fresh('input')) for (const value of o.inputs?.[target()] ?? (el.tagName === 'INPUT' && /** @type {HTMLInputElement} */ (el).type === 'checkbox' ? [] : ['', sample(el)])) out.push({ kind: 'event', event: 'input', target: target(), value })
        if (has('change')) {
          if (el.tagName === 'INPUT' && /checkbox|radio/.test(/** @type {HTMLInputElement} */ (el).type)) out.push({ kind: 'event', event: 'change', target: target(), value: !(/** @type {HTMLInputElement} */ (el).checked) })
          else if (el.tagName === 'SELECT') for (const opt of /** @type {HTMLSelectElement} */ (el).options) out.push({ kind: 'event', event: 'change', target: target(), value: opt.value })
          else for (const value of o.inputs?.[target()] ?? ['', sample(el)]) out.push({ kind: 'event', event: 'change', target: target(), value })
        }
        if (has('keydown') && fresh('keydown')) for (const key of o.keys ?? ['Enter', 'Escape']) out.push({ kind: 'event', event: 'keydown', target: target(), key })
        if (has('submit') && el.tagName === 'FORM') out.push({ kind: 'event', event: 'submit', target: target() })
      }
    }
    /** @type {Map<string, number>} */ const nth = new Map()
    for (const c of this.calls) {
      if (c.status === 'done') continue
      const i = nth.get(c.name) ?? 0
      nth.set(c.name, i + 1)
      if (c.status === 'pending') out.push({ kind: 'response', load: c.name, nth: i, outcome: 'ok' }, { kind: 'response', load: c.name, nth: i, outcome: 'error' })
      else out.push({ kind: 'response', load: c.name, nth: i, outcome: 'abort' }, { kind: 'response', load: c.name, nth: i, outcome: 'ok' })
    }
    if (this.timers.length) out.push({ kind: 'wait', ms: Math.min(...this.timers.map((t) => t.at)) - this.clock })
    if (this.mounted && o.keep) out.push(this.suspended ? { kind: 'event', event: 'restore', target: 'host' } : { kind: 'event', event: 'suspend', target: 'host' })
    if (this.mounted) out.push({ kind: 'unmount' })
    return out
  }
  /** apply one step; false when the state does not offer it (a minimized sequence lost what it needs) */
  async step(/** @type {Step} */ s) {
    const r = this.r
    try {
      if (s.kind === 'event') {
        if (!this.mounted) return false
        if (s.event === 'suspend' || s.event === 'restore') {
          if ((s.event === 'suspend') === this.suspended) return false
          this.suspended = s.event === 'suspend'
          if (this.suspended) r.host.remove()
          else document.body.append(r.host)
        } else {
          if (this.suspended) return false
          const el = /** @type {HTMLElement | null} */ (document.body.querySelector(/** @type {string} */ (s.target)))
          if (!el || inert(el)) return false
          this.origin = el
          if (s.event === 'click') r.click(el)
          else if (s.event === 'input') r.input(el, String(s.value))
          else if (s.event === 'change') r.change(el, /** @type {any} */ (s.value))
          else if (s.event === 'keydown') r.keydown(el, String(s.key))
          else if (s.event === 'submit') r.submit(el)
          else return false
        }
      } else if (s.kind === 'response') {
        const c = this.calls.filter((x) => x.name === s.load && x.status !== 'done')[s.nth ?? 0]
        if (!c || (s.outcome === 'abort' && c.status !== 'aborted')) return false
        c.status = 'done'
        const answers = this.o.answers ?? {}
        // (`through`: an ok is what the app's own function returns, called now — the order is the
        // explorer's, the value the app's; qatjs check --explore answers so, 14 D Q10)
        if (s.outcome === 'ok' && !(c.name in answers) && this.o.through && c.real) Promise.resolve().then(() => c.real?.(...c.args)).then(c.resolve, c.reject)
        else if (s.outcome === 'ok') c.resolve(typeof answers[c.name] === 'function' ? answers[c.name](c.args, c.n) : (answers[c.name] ?? null))
        else if (s.outcome === 'error') c.reject(Object.assign(new Error(`explore: ${c.name} failed`), { status: 500 }))
        else c.reject(new DOMException('The operation was aborted.', 'AbortError'))
      } else if (s.kind === 'wait') {
        if (!this.timers.length) return false
        const at = Math.min(...this.timers.map((t) => t.at))
        this.clock = at
        for (const t of this.timers.filter((x) => x.at === at)) {
          if (t.every) t.at += t.every
          else this.timers = this.timers.filter((x) => x !== t)
          t.fn(...t.args)
        }
      } else if (s.kind === 'unmount') {
        if (!this.mounted) return false
        if (this.suspended) document.body.append(r.host), (this.suspended = false)
        r.unmount()
        this.mounted = false
      } else return false
    } catch (e) {
      // (an action that throws is the component's error, reported as one; the run goes on)
      if (String(/** @type {any} */ (e)?.message ?? e).startsWith('qat/test: nothing matches')) return false
      this.thrown = e
    }
    await settle()
    return true
  }
  /** the state's fingerprint: what is shown, what the signals hold, what is waiting */
  hash(/** @type {boolean} */ withSignals = true) {
    let signals = ''
    if (devtools && withSignals)
      try {
        const s = devtools.snapshot()
        signals = JSON.stringify([s.signals, s.instances.map((/** @type {any} */ i) => i.signals)])
      } catch (e) {
        // (never silent: without the signals, two states could look the same and the search stop short)
        this.hashErrors.push(String(/** @type {any} */ (e)?.message ?? e))
      }
    const controls = [...document.body.querySelectorAll('input, textarea, select')].map((e) => `${/** @type {HTMLInputElement} */ (e).value}\u0000${/** @type {HTMLInputElement} */ (e).checked}`).join('\u0001')
    return JSON.stringify([this.mounted && !this.suspended ? normalize(document.body.innerHTML) : this.suspended, controls, signals, this.calls.filter((c) => c.status !== 'done').map((c) => `${c.name}:${c.status}`), this.timers.map((t) => t.at - this.clock), this.mounted])
  }
  /** the values of the signals, by graph id (the reason) */
  values() {
    if (!devtools) return {}
    try {
      const s = devtools.snapshot()
      /** @type {Record<string, unknown>} */ const out = { ...s.signals }
      for (const i of s.instances) for (const [k, v] of Object.entries(i.signals ?? {})) out[k] = v
      return out
    } catch {
      return {}
    }
  }
  close() {
    if (this.closed) return
    this.closed = true
    try {
      if (this.mounted) this.r.unmount()
    } catch {}
    this.r.host.remove()
    for (const f of this.undo.reverse()) f()
  }
}

/**
 * Search the event orders that break the component's rules.
 * @param {any} target the component, or `{ load }`: a function returning a fresh one (its module
 *   loaded again: `vi.resetModules()` first), for state at module scope
 * @param {{ model?: boolean, walks?: number, budget?: number, reset?: boolean, props?: Record<string, unknown> | (() => Promise<Record<string, unknown>> | Record<string, unknown>), mock?: Record<string, any> | (() => Promise<Record<string, any>> | Record<string, any>), answers?: Record<string, unknown>, inputs?: Record<string, unknown[]>, keys?: string[], depth?: number, walk?: number, seed?: number, keep?: boolean, maxStates?: number, name?: string }} [o]
 */
export async function explore(target, o = {}) {
  const depth = o.depth ?? 5
  const walk = o.walk ?? 10_000
  const t0 = real.now()
  state.exploring = true
  // (a failed answer that the component leaves unhandled — an async mount, a handler's await —
  // belongs to the run, not to the test running explore(): counted, not thrown)
  let unhandled = 0
  const proc = typeof process !== 'undefined' ? process : null
  const theirs = proc?.listeners('unhandledRejection') ?? []
  const mine = () => void unhandled++
  if (proc) proc.removeAllListeners('unhandledRejection'), proc.on('unhandledRejection', mine)
  /** a fresh session: the component (loaded again when `{ load }`), its mocks */
  // (reset: each run starts from the store state before the first, and empty storage)
  const base = o.reset && devtools ? devtools.snapshot() : null
  const resetting = !!base && Object.keys(base.signals ?? {}).length > 0
  let leaks = 0
  const start = async () => {
    // (the job ends between runs: a WeakRef made or read in a job keeps its target until the job
    // ends — the elements the devtools register, each run's whole DOM — and a search that only ever
    // awaits a promise is one job: it held every run it made, until the heap ran out — 14 C)
    await new Promise((r) => (real.immediate ?? real.setTimeout)(r))
    // (what a run left behind — its clock, a host it did not remove — is put back and counted:
    // the next run starts from the same world, whatever happened before it)
    if (G.setTimeout !== real.setTimeout || Date.now !== real.now) {
      leaks++
      Object.assign(G, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout, setInterval: real.setInterval, clearInterval: real.clearInterval, requestAnimationFrame: real.raf, cancelAnimationFrame: real.caf, requestIdleCallback: real.ric, cancelIdleCallback: real.cic })
      Date.now = real.now
    }
    for (const h of document.body.querySelectorAll('[data-qat-test]')) leaks++, h.remove()
    if (o.reset) {
      try {
        localStorage.clear()
        sessionStorage.clear()
      } catch {}
      // (a patch: the module signals and stores set back at once, no wait for a router to settle)
      if (resetting) await devtools.restore({ $schema: base.$schema, version: 1, patch: true, signals: base.signals })
    }
    const props = typeof o.props === 'function' ? await o.props() : (o.props ?? {})
    const fresh = target && typeof target === 'object' && typeof target.load === 'function'
    // (a module loaded again registers its module-scope rules again: the old instance's go)
    if (fresh) rules.clear()
    const Comp = fresh ? pick(await target.load()) : target
    const mocks = typeof o.mock === 'function' ? await o.mock() : (o.mock ?? {})
    return new Session({ ...o, props }, Comp, mocks)
  }
  const pick = (/** @type {any} */ m) => (typeof m === 'function' ? m : (m?.default ?? Object.values(m ?? {}).find((v) => typeof v === 'function')))
  /** run `seq` from the start: false when a step is not offered; the rules broken after each step */
  const run = async (/** @type {Step[]} */ seq, /** @type {(s: Session, i: number) => void} */ each = () => {}) => {
    const s = await start()
    /** @type {{ key: string, rule: any, step: number, threw: unknown }[]} */ const hits = []
    const look = (/** @type {number} */ i) => {
      for (const r of rules) seen.add(keyOf(r))
    for (const [r, e] of broken()) if (!hits.some((h) => h.key === keyOf(r))) hits.push({ key: keyOf(r), rule: r, step: i, threw: e })
    }
    try {
      await settle()
      look(-1)
      each(s, -1)
      for (let i = 0; i < seq.length; i++) {
        if (!(await s.step(seq[i]))) return { ok: false, hits, s }
        look(i)
        each(s, i)
      }
      const events = s.events()
      // (model: what is observable only — the page, its fields, what waits — never the signals)
      const hash = s.hash(!o.model)
      for (const e of s.hashErrors) hashErrors.add(e)
      return { ok: true, hits, s, events, hash }
    } finally {
      s.close()
    }
  }

  /** @type {Map<string, Finding>} */ const findings = new Map()
  /** @type {Set<string>} */ const seen = new Set()
  /** @type {Set<string>} */ const hashErrors = new Set()
  /** @type {Set<string>} */ const known = new Set()
  let sequences = 0
  const record = async (/** @type {Step[]} */ seq, /** @type {any} */ hit, /** @type {'search' | 'walk'} */ found) => {
    if (findings.has(hit.key)) return
    findings.set(hit.key, /** @type {any} */ ({ pending: true }))
    const min = await minimize(seq.slice(0, hit.step + 1), hit.key)
    findings.set(hit.key, await explain(min, hit.key, found))
  }
  /** ddmin: the shortest sequence (removing chunks, then single steps) that still breaks the rule */
  const minimize = async (/** @type {Step[]} */ seq, /** @type {string} */ key) => {
    const fails = async (/** @type {Step[]} */ s) => {
      sequences++
      const r = await run(s)
      return r.hits.some((h) => h.key === key)
    }
    let cur = seq
    let n = 2
    while (cur.length >= 2) {
      const size = Math.ceil(cur.length / n)
      let reduced = false
      for (let i = 0; i < cur.length; i += size) {
        const rest = [...cur.slice(0, i), ...cur.slice(i + size)]
        if (rest.length && (await fails(rest))) {
          cur = rest
          n = Math.max(n - 1, 2)
          reduced = true
          break
        }
      }
      if (!reduced) {
        if (size === 1) break
        n = Math.min(n * 2, cur.length)
      }
    }
    if (cur.length === 1 && (await fails([]))) cur = []
    return cur
  }
  /** the minimized sequence replayed: where the rule broke, and why in signal terms */
  const explain = async (/** @type {Step[]} */ seq, /** @type {string} */ key, /** @type {'search' | 'walk'} */ found) => {
    /** @type {Record<string, unknown>[]} */ const vals = []
    /** @type {string[][]} */ const waiting = []
    /** @type {string[][]} */ const alive = []
    // (the calls still waiting whose element is gone: the component that started them went)
    /** @type {number[]} */ const made = []
    const r = await run(seq, (s) => (vals.push(s.values()), made.push(s.calls.length), alive.push(s.calls.filter((c) => c.status !== 'done' && c.origin && !c.origin.isConnected).map((c) => c.name)), waiting.push(s.calls.filter((c) => c.status !== 'done').map((c) => c.name))))
    const hit = r.hits.find((h) => h.key === key)
    const step = hit?.step ?? seq.length - 1
    const rule = hit?.rule ?? [...rules].find((x) => keyOf(x) === key)
    // the signals that changed before the rule broke, each with the step that last changed it
    const at = step + 1
    const changed = []
    const now = vals[at] ?? {}
    for (const [id, v] of Object.entries(now)) {
      if (JSON.stringify(v) === JSON.stringify(vals[0]?.[id])) continue
      let since = at
      while (since > 0 && JSON.stringify(vals[since - 1]?.[id]) === JSON.stringify(v)) since--
      changed.push(`\`${id.replace(/^.*#/, '')}\` = ${JSON.stringify(v)} since step ${since} (${since ? label(seq[since - 1]) : 'mount'})`)
    }
    const out = waiting[at] ?? []
    const reason = [`at step ${at} (${at ? label(seq[at - 1]) : 'mount'})`, ...changed.slice(0, 6), ...(out.length ? [`waiting: ${out.join(', ')}`] : [])].join('; ')
    return /** @type {Finding} */ ({ rule: key, message: rule?.message ?? key.split('\u0000')[1], where: rule?.where ?? key.split('\u0000')[0], sequence: seq, step: at, threw: hit?.threw ? String(hit.threw) : null, reason, fix: fixOf(seq, at, waiting, alive, made), found, depth: seq.length })
  }

  try {
    // breadth first to `depth`: each state expanded once (its fingerprint)
    const first = await run([])
    sequences++
    for (const h of first.hits) await record([], h, 'search')
    /** @type {{ seq: Step[], events: Step[], hash?: string }[]} */ let layer = first.ok ? [{ seq: [], events: /** @type {Step[]} */ (first.events), hash: first.hash }] : []
    if (first.hash) known.add(first.hash)
    /** model: each observable state and the event that leads from one to another */
    /** @type {[string, string, string][]} */ const edges = []
    const cap = o.maxStates ?? 4000
    // The bounds that decide the result are counts — the states (4000), the walks (2000) — so the
    // same component, seed and options explore the same way on any machine. The time (`budget`,
    // 15 s in all; `walk`, 10 s for the walk) only stops a run that would not end: then the report
    // says `capped: 'time'`, and its result is the part it reached.
    const budget = o.budget ?? 15_000
    /** @type {null | 'states' | 'time' | 'unmocked'} */ let capped = null
    let complete = true
    search: for (let d = 0; d < depth && layer.length; d++) {
      /** @type {{ seq: Step[], events: Step[] }[]} */ const next = []
      for (const node of layer)
        for (const ev of node.events) {
          if (strays.length || known.size >= cap || real.now() - t0 > budget) {
            capped = strays.length ? 'unmocked' : known.size >= cap ? 'states' : 'time'
            complete = false
            break search
          }
          const seq = [...node.seq, ev]
          const r = await run(seq)
          sequences++
            if (!r.ok) continue
          for (const h of r.hits) await record(seq, h, 'search')
          if (o.model && node.hash && r.hash) edges.push([node.hash, label(ev), r.hash])
          if (!r.hash || known.has(r.hash)) continue
          known.add(r.hash)
          next.push({ seq, events: /** @type {Step[]} */ (r.events), hash: r.hash })
        }
      layer = next
    }
    // then the random walk, seeded: `walks` runs, each deeper than the search
    const seed = o.seed ?? 1
    const rnd = random(seed)
    // (model: the bounded search alone, which is an enumeration — the same on any machine)
    const count = o.model ? 0 : (o.walks ?? 2000)
    const until = Math.min(real.now() + walk, t0 + budget)
    let walks = 0
    while (walks < count) {
      if (strays.length) {
        capped = 'unmocked'
        break
      }
      if (real.now() > until) {
        capped ??= 'time'
        break
      }
      const s = await start()
      /** @type {Step[]} */ const seq = []
      try {
        await settle()
        const len = depth + 1 + Math.floor(rnd() * depth * 2)
        for (let i = 0; i < len; i++) {
          const evs = s.events()
          if (!evs.length) break
          const ev = evs[Math.floor(rnd() * evs.length)]
          if (!(await s.step(ev))) break
          seq.push(ev)
          const hit = broken().find(([r]) => !findings.has(keyOf(r)))
          if (hit) {
            s.close()
            await record(seq, { key: keyOf(hit[0]), rule: hit[0], step: seq.length - 1, threw: hit[1] }, 'walk')
            break
          }
        }
      } finally {
        s.close()
      }
      walks++
      sequences++
    }
    const name = o.name ?? target?.qatId ?? target?.name ?? 'component'
    return {
      component: name,
      findings: [...findings.values()],
      rules: [...seen].map((k) => ({ where: k.split('\u0000')[0], message: k.split('\u0000')[1] })),
      stats: { sequences, states: known.size, walks, complete: complete && !strays.length, capped, depth, seed, ms: real.now() - t0, unhandled, leaks, hashErrors: [...hashErrors], ...(strays.length ? { unmocked: [...new Set(strays)] } : {}) },
      // (what the page does, as observed: two builds that behave the same have the same model)
      ...(o.model ? { model: { states: [...known].sort(), edges: edges.map((e) => JSON.stringify(e)).sort().map((e) => JSON.parse(e)) } } : {}),
    }
  } finally {
    state.exploring = false
    strays.length = 0
    await new Promise((r) => real.setTimeout(r, 0))
    if (proc) {
      proc.off('unhandledRejection', mine)
      for (const l of theirs) proc.on('unhandledRejection', /** @type {any} */ (l))
    }
  }
}

/**
 * A known pattern behind the finding, and its fix: what was waiting when its component went, an
 * answer applied to a state that changed while it was out (or answered out of order), a failure
 * that leaves its state behind, a timer that fires for a state it was not set for, an action that
 * runs again while it is pending.
 */
function fixOf(/** @type {Step[]} */ seq, /** @type {number} */ at, /** @type {string[][]} */ waiting, /** @type {string[][]} */ orphans = [], /** @type {number[]} */ made = []) {
  const before = seq.slice(0, at)
  const last = seq[at - 1]
  const unmount = seq.findIndex((s) => s.kind === 'unmount')
  if ((orphans[at] ?? []).length || (unmount >= 0 && unmount < at && ((waiting[unmount] ?? []).length || before.slice(unmount + 1).some((s) => s.kind === 'response' || s.kind === 'wait'))))
    return { pattern: 'missing-cleanup', message: 'missing cleanup on dispose: what was started is not stopped or ignored when the component goes. Undo it in `unmount(() => …)`, or use `load`, which aborts on dispose' }
  // (nth counts the calls still waiting: a later call answered first, then an older one)
  const answered = before.filter((s) => s.kind === 'response' && s.outcome !== 'abort')
  if (last?.kind === 'response' && answered.some((p, i) => (p.nth ?? 0) >= 1 && answered.slice(i + 1).some((q) => q.load === p.load)))
    return { pattern: 'stale-response', message: 'stale response not discarded: an older request answered after a newer one and overwrote it. Keep a token of the latest request and ignore the others, or use `load`, which discards a superseded response' }
  // (the same action again while the call the first one made is still out)
  for (let i = 0; i < at; i++) {
    const a = seq[i]
    if (a.kind !== 'event' || !((made[i + 1] ?? 0) > (made[i] ?? 0))) continue
    const j = seq.slice(i + 1, at).findIndex((b) => b.kind === 'event' && b.target === a.target && b.event === a.event && b.value === a.value)
    if (j >= 0 && !seq.slice(i + 1, i + 1 + j).some((b) => b.kind === 'response'))
      return { pattern: 'double-submit', message: 'the action runs again while its request is out: disable the control while it is pending (`disabled={f.submitting}`), or ignore the second' }
  }
  if (last?.kind === 'response') {
    if (last.outcome === 'error') return { pattern: 'no-reset', message: 'a failed request leaves its state behind: reset what it set (the busy flag, the shown value) when it fails — a `manual` load needs its reset too' }
    // the step that started the answered call: the first whose run had made it
    const started = made.findIndex((n) => n > 0)
    if (started >= 0 && before.slice(started, at - 1).some((s) => s.kind === 'event'))
      return { pattern: 'stale-response', message: 'the answer is applied to a state that changed while it was out: check that what it was for still holds (the same selection, the same total) before applying it' }
  }
  if (last?.kind === 'wait') return { pattern: 'stale-timer', message: 'a timer fires for a state it was not set for: clear it when what set it is replaced or undone (`clearTimeout`, in `unmount` too), or check it still applies' }
  return null
}

/** a finding as a test (the B2 harness): replays the minimized sequence and asserts the rule holds */
export async function replay(/** @type {any} */ target, /** @type {{ steps: Step[] }} */ sequence, /** @type {any} */ o = {}) {
  state.exploring = true
  try {
    const Comp = target && typeof target === 'object' && typeof target.load === 'function' ? await target.load() : target
    const C = typeof Comp === 'function' ? Comp : (Comp?.default ?? Comp)
    const props = typeof o.props === 'function' ? await o.props() : (o.props ?? {})
    const s = new Session({ ...o, props }, C, typeof o.mock === 'function' ? await o.mock() : (o.mock ?? {}))
    /** @type {string[]} */ const broke = []
    /** @type {string[]} */ const skipped = []
    try {
      await settle()
      const look = () => {
        for (const [r] of broken()) if (!broke.includes(r.message)) broke.push(r.message)
      }
      look()
      // (a step the state no longer offers — the fix disabled the button, the second call is never
      // made — is skipped, and said: the rest of the sequence still runs)
      for (const st of sequence.steps) {
        if (!(await s.step(st))) skipped.push(label(st))
        else look()
      }
    } finally {
      s.close()
    }
    return { broken: broke, skipped }
  } finally {
    state.exploring = false
  }
}

/** a finding as a sequence (v1): what qatjs replay opens, and the generated test replays */
export function toSequence(/** @type {Finding} */ f, /** @type {string} */ url = 'http://localhost/') {
  return { $schema: 'https://qat.dev/schema/sequence/v1.json', version: 1, start: null, url, steps: f.sequence.map((s, i) => ({ at: i * 100, ...s })), expect: { invariant: { message: f.message, where: f.where } } }
}

export { untrack }
