// SPDX-License-Identifier: MIT
/**
 * `@qatjs/devtools` (Phase 8 §6.3): the app's whole reactive state as one JSON object, and back.
 *
 *   snapshot()                  every store (global and scoped), the load cache, keyless and route
 *                               loads, the router (URL, params, kept instances), form values and <Head> — signals by their
 *                               program-graph id (`src/stores/cart.js#cart.items`), as graph.json names them
 *   restore(snapshotOrPatch)    rebuilds it; a devtools edit is `restore(patch(id, value))`, never a write
 *   report()                    snapshot + the last 50 onError entries + the user agent + the action log
 *   actions(), onAction(fn), lastWriter(id)   the action log: user-originated signal writes
 *
 * Nothing here reads program structure from source (D194): the compiler names what it emits.
 * In `qatjs dev` the dev client tells this module of every state, store, load, form, handler and
 * bound node (`globalThis.__qat_dev_reg`); a recording build (`qatjs compress --report`) calls the
 * same hooks through `@qatjs/devtools/hot`. Without either, there is nothing to snapshot but the URL
 * and <Head>.
 */
import { batch, effect, getOwner, onCleanup, root, untrack } from '@qatjs/core'
import { deep, raw } from '@qatjs/core/deep'
import { keyOf } from '@qatjs/load'

const G: any = globalThis
/** the schemas (`@qatjs/schemas`): `snapshot` v1 and `sequence` v1 */
export const SNAPSHOT_SCHEMA = 'https://qat.dev/schema/snapshot/v1.json'
export const SEQUENCE_SCHEMA = 'https://qat.dev/schema/sequence/v1.json'

// ---------------------------------------------------------------- types

/** one user-originated signal write (the action log) */
export interface Entry {
  /** when (ms since the epoch) */
  t: number
  /** the signal's graph id; `router` for a navigation */
  signal: string
  /** the graph id of the handler that wrote it (`src/cart.qx#Cart.on:click<button>`), or the route navigated to */
  handler: string | null
  /** the user event: 'click', 'input', 'submit', 'keydown', … ('navigate' for a navigation) */
  from: string
  /** a CSS selector of the event's target ('history' for back/forward) */
  target: string
  /** the new value, summarized (absent when redacted) */
  value?: unknown
  /** the user event this write belongs to: entries of one event share it */
  seq: number
  /** an input or change event: what the field held (absent when redacted) */
  input?: unknown
  /** a keyboard event: its key */
  key?: string
  /** a navigation (`from: 'navigate'`): the user event that caused it ('click', 'popstate', …) */
  cause?: string
  /** the value was redacted */
  redacted?: true
  /** written after an `await` (or by a load's response) that the event started (D208 draft) */
  async?: true
  /** an `async` entry: ms after its event */
  after?: number
}

/** one component instance's state in a snapshot */
export interface InstanceState {
  /** the component's graph id */
  component: string
  /** the URL when it was created */
  at: string
  /** its ordinal among the live instances of the same component */
  n: number
  /** component state and scoped store fields, by graph id */
  signals?: Record<string, unknown>
  /** form values, by the form's graph id */
  forms?: Record<string, Record<string, unknown>>
  /** keyless loads (component-local), by the load's graph id */
  loads?: Record<string, { data?: unknown; error?: unknown; time: number }>
}

export interface LoadState {
  /** the cache key (as `@qatjs/load` writes it: JSON, object keys sorted) */
  key: string
  data?: unknown
  error?: unknown
  /** when the data arrived (ms since the epoch; 0: never) */
  time: number
  /** the graph ids of the live loads of this key */
  ids?: string[]
}

/** a route's load (the router's `load` option) as it settled for its params and query */
export interface RouteLoadState {
  /** `<routes file>#<pattern>` for a page, `<routes file>#layout:<prefix>` for a layout */
  id: string
  params: Record<string, string>
  /** the URL's query string ('' or '?…') */
  query: string
  data?: unknown
  error?: unknown
  /** when it settled (ms since the epoch) */
  time: number
}

export interface HeadState {
  title: string
  meta: { name?: string; property?: string; content: string }[]
  link: { rel: string; href: string }[]
}

/** the `snapshot` v1 document (`report()` adds `userAgent`, `errors` and `sequence`) */
export interface Snapshot {
  $schema: string
  version: 1
  /** when it was taken (ms since the epoch) */
  t: number
  url: string
  /** module-scope signals and global store fields, by graph id */
  signals: Record<string, unknown>
  instances: InstanceState[]
  loads: LoadState[]
  /** route loads, newest last (at most 20) */
  routeLoads?: RouteLoadState[]
  router: { url: string; path: string | null; params: Record<string, string>; keep: string[] } | null
  head: HeadState | null
  /** the ids whose values were left out (store `redact`, the report hook, password fields) */
  redacted: string[]
  /** the ids whose values hold what JSON cannot carry (DOM nodes, functions): not in the snapshot, not restored */
  opaque?: string[]
  userAgent?: string
  errors?: ErrorEntry[]
  sequence?: Sequence
}

/** a partial snapshot: what a devtools edit changes (`patch(id, value)`), applied by `restore` */
export interface Patch {
  $schema: string
  version: 1
  patch: true
  signals?: Record<string, unknown>
  instances?: { component: string; n: number; signals?: Record<string, unknown>; forms?: Record<string, Record<string, unknown>> }[]
  loads?: { key: string; data: unknown }[]
}

export interface ErrorEntry {
  t: number
  message: string
  stack?: string
  /** the user event it happened in */
  seq?: number
}

/**
 * The `sequence` v1 document: a start state and the steps that follow it. `report()` and
 * `qatjs replay` write it from the action log; Phase 9's `qatjs check --explore` emits the same shape.
 */
export interface Sequence {
  $schema: string
  version: 1
  /** the state before the first step (null: the app as it loads) */
  start: Snapshot | null
  /** where the first step happens */
  url: string
  steps: Step[]
  /** the signals' values after the last step (summaries, by graph id), what `qatjs repro` asserts */
  expect: Record<string, unknown>
  /** the log had dropped steps before the oldest start it kept */
  truncated?: true
}

export interface Step {
  /** ms after the sequence's start */
  at: number
  /** 'event': a user event; 'navigate': back/forward or code; 'response' | 'unmount' | 'wait': (`--explore`) */
  kind: 'event' | 'navigate' | 'response' | 'unmount' | 'wait'
  event?: string
  target?: string
  /** the handler that ran (graph id) */
  handler?: string
  /** input/change: the field's value; keyboard: see `key` */
  value?: unknown
  key?: string
  /** navigate: the URL; via: 'history' (back/forward) or 'code' */
  url?: string
  via?: 'history' | 'code' | 'link'
  /** response (`--explore`): the load (graph id) and how it settled */
  load?: string
  outcome?: 'ok' | 'error' | 'abort'
  /** what the step wrote, as recorded (graph id → summary), with the handler that wrote it when not the step's */
  writes?: { signal: string; value?: unknown; handler?: string; async?: true }[]
  /** the first onError during the step */
  error?: string
}

// ---------------------------------------------------------------- the registry

/** a component instance the compiler's hooks named (`{ ref, id, at }` from the dev client or `hot`) */
export interface InstanceRef {
  ref: object
  id: string
  at: string
}
interface Inst {
  id: string
  at: string
  regs: Reg[]
  /** the snapshot entry restored into it */
  pending?: InstanceState
}
type Kind = 'store' | 'signal' | 'state' | 'load' | 'form'
interface Reg {
  kind: Kind
  id: string
  value: any
  inst: Inst | null
  /** a store's definition; a load's options */
  extra?: any
  /** a load: when its data last changed */
  time?: number
}

const regs = new Set<Reg>()
/** a load object → its reg (what the load's wrapped function looks itself up by) */
const loadRegs = new WeakMap<object, Reg>()
const insts: Inst[] = []
const instOf = new WeakMap<object, Inst>()
/** graph id → elements registered under it (bound nodes: `qatjs replay --to-test` asserts on them) */
const doms = new Map<string, Set<WeakRef<Element>>>()
let router: any = null
let routerFile = ''
const routerWaiters: (() => void)[] = []
/** store fields declared `redact` */
const redactedIds = new Set<string>()

/**
 * a value that names a secret, scrubbed: a `token=`, `key=`, `secret=`, `password=`, `auth=`,
 * `code=`, `session=` or `sig=` pair's value, and a bearer token — in the URL a snapshot keeps and in
 * the errors a report carries (14 D, H1)
 */
export const scrub = (s: string): string => s.replace(/((?:token|key|secret|pass(?:word)?|auth\w*|code|session|sig\w*)[\w-]*=)[^&#\s"']+/gi, '$1[redacted]').replace(/(bearer\s+)[\w.~+/-]+=*/gi, '$1[redacted]')
const loc = () => (typeof location === 'undefined' ? '/' : scrub(location.pathname + location.search))

/** the ids a reg holds values under: a store's fields, or itself */
const fieldsOf = (r: Reg): [string, () => unknown][] =>
  r.kind === 'store'
    ? Object.keys(r.extra?.state ?? {}).map((k) => [`${r.id}.${k}`, () => r.value[k]()])
    : r.kind === 'form'
      ? Object.keys(raw(r.value.values) ?? {}).map((k) => [`${r.id}.${k}`, () => r.value.values[k]])
      : r.kind === 'load'
        ? []
        : [[r.id, () => r.value()]]

/** has this build told the registry anything? (a build without the compiler's hooks never does) */
let registered = false
let saidEmpty = false
/**
 * Said once, by `snapshot()` and `report()`, in a page whose code registered nothing: a production
 * build has no devtools hooks unless it was made for them (`qatjs compress --report`, or
 * `--devtools`), so the state it would list is not known here. It returned an empty snapshot —
 * 0 signals, 0 instances — which read as an app with no state (D375).
 */
const warnEmpty = () => {
  if (registered || saidEmpty) return
  saidEmpty = true
  console.warn('@qatjs/devtools: snapshot() has nothing to list — this build registers no state with devtools. A production build does only when it is made for it: qatjs compress --report (a recording build: snapshot() and report() work) or --devtools (the drawer too); qatjs dev always does.')
}

/**
 * Told by the dev client and `@qatjs/devtools/hot`: a store, a module signal, a component's state,
 * load or form. Called during module evaluation or a component's setup (its owner disposes it).
 */
export function register(kind: Kind, id: string, value: any, ref: InstanceRef | null = null, extra?: any): void {
  registered = true
  // (a module re-executed by HMR hands back the same store or signal)
  if (!ref) for (const r of regs) if (r.id === id && r.value === value) return
  let inst: Inst | null = null
  if (ref) {
    inst = instOf.get(ref.ref) ?? null
    if (!inst) {
      instOf.set(ref.ref, (inst = { id: ref.id, at: ref.at, regs: [] }))
      insts.push(inst)
      // a restored instance of this component waiting for one: the one created at the same URL, else the first
      const q = pending?.instances.get(inst.id)
      if (q?.length) {
        const i = q.findIndex((x) => x.at === ref.at)
        inst.pending = q.splice(i < 0 ? 0 : i, 1)[0]
      }
    }
  }
  const r: Reg = { kind, id, value, inst, extra }
  regs.add(r)
  if (kind === 'load') loadRegs.set(value, r)
  inst?.regs.push(r)
  if (kind === 'store') for (const k of extra?.redact ?? []) redactedIds.add(`${id}.${k}`)
  applyPending(r)
  const stop = observe(r)
  if (getOwner())
    onCleanup(() => {
      stop()
      regs.delete(r)
      if (inst) {
        inst.regs.splice(inst.regs.indexOf(r), 1)
        if (!inst.regs.length) {
          insts.splice(insts.indexOf(inst), 1)
          instOf.delete(ref!.ref)
          // (gone while a restore navigates: the next instance of the component gets its state)
          if (pending && inst.pending) pending.instances.set(inst.id, [inst.pending, ...(pending.instances.get(inst.id) ?? [])])
        }
      }
    })
}

/** a bound node the compiler named: `hot.d(file, id, el)` */
export function dom(id: string, el: Element): void {
  let s = doms.get(id)
  doms.set(id, (s ??= new Set()))
  for (const w of s) if (!w.deref()?.isConnected) s.delete(w)
  s.add(new WeakRef(el))
}

/** the connected elements registered under a bound node's graph id */
export function nodes(id: string): Element[] {
  return [...(doms.get(id) ?? [])].map((w) => w.deref()).filter((e): e is Element => !!e?.isConnected)
}

/** the graph ids an element is registered under as a bound node (qat/test names the nodes it compares by them) */
export const idsOf = (el: Element): string[] => [...doms].filter(([, s]) => [...s].some((w) => w.deref() === el)).map(([id]) => id)

/** the app's router (`hot.r`: routes.js is compiled to tell it) */
export function useRouter(file: string, r: any): any {
  if (router === r) return r
  router = r
  routerFile = file
  r.onNavigate?.((_from: any, to: any) => log('router', `${routerFile}#${to.path}`, to.url.pathname + to.url.search, true))
  routerWaiters.splice(0).forEach((f) => f())
  return r
}
const routerReady = () => (router ? Promise.resolve() : new Promise<void>((done) => routerWaiters.push(done)))

// ---------------------------------------------------------------- values

/** a value as JSON can carry it (Map, Set and Date tagged; functions and nodes dropped) */
let dropped = false
function clone(v: unknown, depth = 0): unknown {
  v = raw(v)
  if (v == null || typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string') return v
  if (typeof v === 'bigint') return String(v)
  if (typeof v === 'function' || typeof v === 'symbol' || depth > 40 || (typeof Node !== 'undefined' && v instanceof Node)) return void (dropped = true)
  if (v instanceof Date) return { $date: v.toISOString() }
  if (v instanceof Map) return { $map: [...v].map(([k, x]) => [clone(k, depth + 1), clone(x, depth + 1)]) }
  if (v instanceof Set) return { $set: [...v].map((x) => clone(x, depth + 1)) }
  if (v instanceof Error) return { $error: v.message, name: v.name }
  // (an array's undefined would come back as null: not the same value)
  if (Array.isArray(v))
    return v.map((x) => {
      const c = clone(x, depth + 1)
      if (c === undefined) dropped = true
      return c ?? null
    })
  const o: Record<string, unknown> = {}
  for (const k of Object.keys(v as object)) {
    const x = clone((v as any)[k], depth + 1)
    if (x !== undefined) o[k] = x
  }
  return o
}
/** `clone(v)`, or `OPAQUE` when it held something JSON cannot carry (a DOM node, a function) */
const OPAQUE = Symbol()
function cloneAll(v: unknown): unknown {
  dropped = false
  const c = clone(v)
  return dropped ? OPAQUE : c
}
/** back from `clone`'s form */
function revive(v: unknown): unknown {
  if (v == null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map(revive)
  const o = v as any
  if ('$date' in o) return new Date(o.$date)
  if ('$map' in o) return new Map(o.$map.map(([k, x]: [unknown, unknown]) => [revive(k), revive(x)]))
  if ('$set' in o) return new Set(o.$set.map(revive))
  if ('$error' in o) return Object.assign(new Error(o.$error), { name: o.name })
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, revive(x)]))
}

/** a short form of a value, for the action log: short strings, the first items, two levels */
export function summary(v: unknown, depth = 0): unknown {
  v = raw(v)
  if (v == null || typeof v === 'boolean' || typeof v === 'number') return v
  if (typeof v === 'string') return v.length > 80 ? v.slice(0, 77) + '…' : v
  if (typeof v === 'function') return '[function]'
  if (typeof v !== 'object') return String(v)
  if (typeof Node !== 'undefined' && v instanceof Node) return `<${v.nodeName.toLowerCase()}>`
  if (v instanceof Date) return v.toISOString()
  if (v instanceof Map || v instanceof Set) return `[${v.constructor.name} ${v.size}]`
  if (Array.isArray(v)) return depth > 1 ? `[${v.length} items]` : v.slice(0, 5).map((x) => summary(x, depth + 1)).concat(v.length > 5 ? [`… ${v.length - 5} more`] : [])
  if (depth > 1) return '{…}'
  return Object.fromEntries(Object.keys(v).slice(0, 10).map((k) => [k, summary((v as any)[k], depth + 1)]))
}

/** read a value deeply, so an effect around it tracks every nested field (deep state notifies per field) */
function touch(v: any, seen = new Set<unknown>(), depth = 0): void {
  if (!v || typeof v !== 'object' || seen.has(v) || depth > 6 || seen.size > 500) return
  if (typeof Node !== 'undefined' && v instanceof Node) return
  seen.add(v)
  if (v instanceof Map) for (const [, x] of v) touch(x, seen, depth + 1)
  else if (v instanceof Set) for (const x of v) touch(x, seen, depth + 1)
  else if (!(v instanceof Date)) for (const k of Object.keys(v)) touch(v[k], seen, depth + 1)
}

// ---------------------------------------------------------------- the action log

let maxEntries = 200
let maxBytes = 64 * 1024
const ring: Entry[] = []
const sizes: number[] = []
let bytes = 0
let seq = 0
const listeners = new Set<(e: Entry) => void>()
/** a user event: its writes are user-originated */
interface Ctx {
  seq: number
  from: string
  /** the target's selector: taken when the log is first read, not during the event */
  target?: string
  /** the event's target, until its selector is taken — held weakly: an entry keeps no removed element
   * alive, nor what its handlers close over (a whole component, for each of 200 entries: 14 C); a
   * popstate's, the window, is never connected: its part, 'history' */
  el?: WeakRef<Element>
  /** the target's own part (`selector`'s first): its selector if it is gone when the log is read */
  part: string
  /** when it happened (ms since the epoch) */
  t: number
  input?: unknown
  key?: string
  handler?: string
  password?: boolean
}
/** the user event being handled (cleared after the event's task) */
let ctx: Ctx | null = null
/**
 * An attribution: the event and the handler it ran. `hot.k()` takes the current one before an
 * `await` and `hot.w()` makes it current again when the continuation resumes (D208 draft).
 */
export interface Act {
  c: Ctx
  h: string | null
}
/**
 * The attribution of the continuation running now: set by `hot.w` (an `await` resumed) or a load's
 * response, for the rest of that microtask; `null`: a continuation of nothing (not the user's);
 * `undefined`: none — the synchronous event, `ctx`, applies.
 */
let cur: Act | null | undefined
/** how long after its event an `await`'s continuation is still attributed to it (ms) */
let asyncWindow = 30_000
/** handlers running (`hot.h`), innermost last */
const stack: string[] = []
/** snapshots taken before a user event: the start states a replay can begin from */
const bases: { seq: number; snap: Snapshot }[] = []
let sinceBase = { count: 0, bytes: 0 }

/** the action log's bounds: at most `entries` entries and `bytes` of JSON (default 200 and 64 kB) */
export function configure(o: { entries?: number; bytes?: number; async?: number }): void {
  if (o.entries) maxEntries = o.entries
  if (o.bytes) maxBytes = o.bytes
  if (o.async !== undefined) asyncWindow = o.async
  trim()
}
function trim() {
  while (ring.length > maxEntries || bytes > maxBytes) ring.shift(), (bytes -= sizes.shift()!)
}

/**
 * The attribution of a write now: the continuation's (an `await` resumed within the window), else
 * the synchronous event's. The handler: the innermost running one, else the attribution's. It is
 * also `hot.k()`: what an `await` carries, taken before it suspends.
 *
 * The rule (D208 draft): an event's attribution is carried by each `await` it reaches — in its
 * handlers, in functions they call, and in a load it started (the load's response and what reacts
 * to it) — never by the owner alone, so two overlapping handlers on one owner keep their own events.
 * It ends when the continuation chain ends, or 30 s after the event (`configure({ async })`).
 * Unmounting the owner does not end it: a write after the page has gone is still that click's.
 */
export function active(): Act | null {
  const top = stack[stack.length - 1]
  if (cur !== undefined) return cur && Date.now() - cur.c.t <= asyncWindow ? (top ? { c: cur.c, h: top } : cur) : null
  if (!ctx) return null
  return { c: ctx, h: top ?? ctx.handler ?? null }
}
/** `hot.w(act, value)`: an `await` resumed — its continuation runs in `act` until this microtask ends */
export function resume<T>(a: Act | null | undefined, v?: T): T | undefined {
  if (a !== undefined) (cur = a), queueMicrotask(() => cur === a && (cur = undefined))
  return v
}

function log(signal: string, handler: string | null, value: unknown, navigation?: boolean, a: Act | null = active()) {
  if (!a) return
  const c = a.c
  // (a value typed into a password field is never kept, whatever holds it — nor, from then on, in
  // the snapshot: a plain state behind `bind:value` is a password from that write on, 14 D, H1)
  c.password && redactedIds.add(signal)
  const red = redactedIds.has(signal)
  const now = Date.now()
  // (the target's selector is taken when the log is read: a document query per event grows with
  // the page, D217)
  const e = { t: now, signal, handler, from: navigation ? 'navigate' : c.from, seq: c.seq } as Entry
  if (cur) (e.async = true), (e.after = now - c.t)
  if (navigation) e.cause = c.from
  if (red) e.redacted = true
  else e.value = summary(value)
  if (c.input !== undefined && !red) e.input = c.input
  if (c.key) e.key = c.key
  // (the target counts as its own part here, an estimate: its selector is not taken yet)
  const size = JSON.stringify(e).length + 12 + (c.target ?? c.part).length
  Object.defineProperty(e, 'target', { get: () => targetOf(c), enumerable: true })
  ring.push(e)
  sizes.push(size)
  bytes += size
  sinceBase.count++
  sinceBase.bytes += size
  trim()
  listeners.forEach((f) => f(e))
}

/** a reg's fields watched: a change during a user event is logged (and a load's data timed) */
function observe(r: Reg): () => void {
  if (r.kind === 'load') {
    return root((dispose) => {
      effect(() => (r.value.data(), (r.time = Date.now())))
      return dispose
    })
  }
  const fields = fieldsOf(r)
  if (!fields.length) return () => {}
  return root((dispose) => {
    for (const [id, read] of fields) {
      let first = true
      effect(() => {
        const v = read()
        touch(v)
        if (first) return void (first = false)
        const a = active()
        if (a) untrack(() => log(id, a.h, v, false, a))
      })
    }
    return dispose
  })
}

// ---------------------------------------------------------------- loads

/** a load's seed from the restore in progress: the snapshot's value for its key, or for its instance (keyless) */
function seedOf(r: Reg): { data?: unknown; error?: unknown } | undefined {
  if (!pending) return
  const key = loadKey(r)
  if (key != null) return pending.loads.has(key) ? { data: pending.loads.get(key) } : undefined
  const s = r.inst?.pending?.loads?.[r.id]
  return s && (s.data !== undefined || s.error !== undefined) ? s : undefined
}
const answer = (s: { data?: unknown; error?: unknown }) => (s.error !== undefined ? Promise.reject(revive(s.error)) : Promise.resolve(revive(s.data)))

/** a request started under an attribution: its response (the load's writes, and what reacts to them) runs in it */
function carry(p: any): any {
  const a = active()
  // (current until the load's own reaction to this promise has run: it is queued after this one's)
  const on = () => {
    cur = a!
    queueMicrotask(() => queueMicrotask(() => cur === a && (cur = undefined)))
  }
  return a && p?.then
    ? p.then(
        (v: unknown) => (on(), v),
        (x: unknown) => {
          on()
          throw x
        },
      )
    : p
}

/**
 * `hot.l`: a component load's function, wrapped (`own(load)` once the load exists). While a restore
 * is in progress it answers from the snapshot — the load cache's entry for its key, or its
 * instance's own value for a keyless load — without a request; otherwise it requests, and the
 * response is attributed to the event that started it.
 */
export function loadFn<F extends (c: any) => any>(fn: F): { fn: F; own: (load: object) => void } {
  let load: object | undefined
  const wrapped = ((c: any) => {
    const r = load && loadRegs.get(load)
    const seed = r && seedOf(r)
    return seed ? answer(seed) : carry(fn(c))
  }) as F
  return { fn: wrapped, own: (l) => void (load = l) }
}

/** route loads as they settled (as JSON carries them), by route id, params and query: the newest 20 */
const routeRuns = new Map<string, RouteLoadState>()
const routeKey = (l: Pick<RouteLoadState, 'id' | 'params' | 'query'>) => `${l.id} ${keyOf(l.params)}${l.query}`

/**
 * `hot.rl(file, id, load)`: a route's `load`, wrapped. It records what each call settled with (for
 * `snapshot().routeLoads`); while a restore is in progress, a call with the snapshot's params and
 * query is answered from it, without a request.
 */
export function routeLoad<F>(id: string, fn: F): F {
  if (typeof fn !== 'function') return fn
  return ((args: any) => {
    const q = String(args?.query ?? '')
    const l: RouteLoadState = { id, params: { ...args?.params }, query: q && '?' + q, time: 0 }
    const k = routeKey(l)
    const seed = pending?.routes.get(k)
    if (seed) return answer(seed)
    const p = (fn as any)(args)
    // (what a value holding DOM nodes or functions settled with is not kept)
    const put = (field: 'data' | 'error', v: unknown) => {
      const c = cloneAll(v)
      if (c === OPAQUE) return
      routeRuns.delete(k)
      routeRuns.set(k, { ...l, [field]: c, time: Date.now() })
      routeRuns.size > 20 && routeRuns.delete(routeRuns.keys().next().value!)
    }
    // (a redirect or notFound() is the router's control flow, not a result)
    Promise.resolve(p).then((v) => put('data', v), (x) => x instanceof Error && put('error', x))
    return p
  }) as F
}

/** `hot.h(file, id, fn)`: a handler that names itself while it runs */
export function handler(id: string, fn: any): any {
  if (typeof fn !== 'function') return fn
  return function (this: unknown, ...a: unknown[]) {
    if (ctx) ctx.handler ??= id
    stack.push(id)
    try {
      return fn.apply(this, a)
    } finally {
      stack.pop()
    }
  }
}

const ESC = /([^\w-])/g
const esc = (s: string) => s.replace(ESC, '\\$1')
/**
 * A CSS selector for `el`, short and unique in the document when it can be: the element's part
 * (its tag, `[name]` on a form control, two classes, `:nth-of-type` when a sibling would match it),
 * then its ancestors' parts up to an `#id`, until it matches one element. `own`: the element's part
 * alone, with no query of the document.
 */
export function selector(el: EventTarget | null, own?: boolean): string {
  if (typeof Element === 'undefined' || !(el instanceof Element)) return el === (G.document ?? null) ? 'document' : 'window'
  try {
    return take(el, own)
  } catch {
    return el.localName
  }
}
function take(el: Element, own?: boolean): string {
  const parts: string[] = []
  // (what the selector so far matches, by each match's ancestor at the part being added: one query
  // of the document for the target's own part, then one ancestor per match tested against each
  // further part, in place of a query of the document per ancestor)
  let up: (Element | null)[] | null = null
  for (let e: Element | null = el; e && e !== document.documentElement && e !== document.body; e = e.parentElement) {
    if (e.id) {
      parts.unshift('#' + esc(e.id))
      break
    }
    const name = e.getAttribute('name')
    let s = e.localName + (name && /^(input|select|textarea|button|form)$/.test(e.localName) ? `[name="${name.replace(/"/g, '\\"')}"]` : '')
    const cls = [...e.classList].slice(0, 2)
    if (cls.length) s += '.' + cls.map(esc).join('.')
    const p = e.parentElement
    if (p) {
      const same = [...p.children].filter((c) => c.localName === e!.localName)
      if (same.length > 1 && [...p.children].filter((c) => c.matches(s)).length > 1) s += `:nth-of-type(${same.indexOf(e) + 1})`
    }
    parts.unshift(s)
    if (own) break
    try {
      up = up ? up.map((a) => a!.parentElement).filter((a) => a?.matches(s)) : [...document.querySelectorAll(s)]
      if (up.length === 1) break
    } catch {
      break
    }
  }
  return parts.join(' > ') || el.localName
}



/** an event's target selector, taken once when first read: the element as it is then, or its own part if it is gone */
const targetOf = (c: Ctx, el?: any): string => (c.target ??= (el = c.el?.deref())?.isConnected ? selector(el) : c.part)

/** the action log: the last user-originated signal writes, oldest first */
export const actions = (): Entry[] => ring.slice()
/** called with each new entry; returns the unsubscribe */
export function onAction(fn: (e: Entry) => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
/** the latest entry that wrote `id` (a signal, or a store's / form's field below it) */
export function lastWriter(id: string): Entry | undefined {
  for (let i = ring.length - 1; i >= 0; i--) if (ring[i].signal === id || ring[i].signal.startsWith(id + '.')) return ring[i]
  return undefined
}

const USER_EVENTS = ['click', 'dblclick', 'input', 'change', 'submit', 'reset', 'keydown', 'keyup']
let clearing: any
function begin(e: Event) {
  // (the devtools drawer's own events — time travel, an edit — are not the app's)
  // (from its shadow root, the event's target here is the drawer itself)
  if ((e.target as any)?.closest?.('qat-devtools')) return
  // a new start state every half log, before the event's handlers run
  if (!bases.length || sinceBase.count >= maxEntries / 2 || sinceBase.bytes >= maxBytes / 2) takeBase()
  const t: any = e.target
  const pop = e.type === 'popstate'
  ctx = { seq: ++seq, from: e.type, t: Date.now(), el: new WeakRef(t), part: pop ? 'history' : selector(t, true) }
  // (a continuation still marked current belongs to an earlier task: this event's handlers are not it)
  cur = undefined
  if ((e.type === 'input' || e.type === 'change') && t && 'value' in t) (ctx.input = t.type === 'checkbox' || t.type === 'radio' ? t.checked : t.value), (ctx.password = t.type === 'password' || /^(cc-|one-time-code|current-password|new-password)/.test(t.getAttribute('autocomplete')))
  if ((e as KeyboardEvent).key && e.type.startsWith('key')) ctx.key = (e as KeyboardEvent).key
  // (one timer at a time: one already set runs after this task too, never inside it)
  clearing ||= setTimeout(() => ((ctx = null), (clearing = 0)))
}
function takeBase() {
  try {
    bases.push({ seq: seq + 1, snap: snapshot() })
  } catch {
    return
  }
  sinceBase = { count: 0, bytes: 0 }
  // keep the newest start at or before the log's oldest entry, and those after it
  const oldest = ring[0]?.seq ?? seq + 1
  while (bases.length > 2 && bases[1].seq <= oldest) bases.shift()
}

// ---------------------------------------------------------------- errors

const errors: ErrorEntry[] = []
const errorListeners = new Set<(e: ErrorEntry) => void>()
function caught(x: unknown) {
  const e: ErrorEntry = { t: Date.now(), message: scrub(String((x as any)?.message ?? x)) }
  if ((x as any)?.stack) e.stack = scrub(String((x as any).stack))
  const a = active()
  if (a) e.seq = a.c.seq
  errors.push(e)
  if (errors.length > 50) errors.shift()
  errorListeners.forEach((f) => f(e))
}
/** called with each error that reaches onError (and uncaught ones); returns the unsubscribe */
export function onErrorEntry(fn: (e: ErrorEntry) => void): () => void {
  errorListeners.add(fn)
  return () => errorListeners.delete(fn)
}

// ---------------------------------------------------------------- snapshot

type Redact = string[] | ((id: string) => boolean)
export interface SnapshotOptions {
  /** more ids to leave out (or a test of an id): their values never leave, their ids go in `redacted` */
  redact?: Redact
}

/** a form field typed into a password input (`form.field(name)` names the element after it) */
const password = (name: string) => typeof document !== 'undefined' && !!document.querySelector(`input[type=password][name="${name.replace(/"/g, '\\"')}"]`)

function headState(): HeadState | null {
  if (typeof document === 'undefined') return null
  const h = document.head
  return {
    title: document.title,
    meta: [...h.querySelectorAll('meta[name],meta[property]')].map((m) => {
      const name = m.getAttribute('name')
      return name ? { name, content: m.getAttribute('content') ?? '' } : { property: m.getAttribute('property')!, content: m.getAttribute('content') ?? '' }
    }),
    link: [...h.querySelectorAll('link[rel][href]')].map((l) => ({ rel: l.getAttribute('rel')!, href: l.getAttribute('href')! })),
  }
}

function loadsState(red: (id: string) => boolean): LoadState[] {
  const live = new Map<string, LoadState>()
  for (const r of regs) {
    if (r.kind !== 'load') continue
    const key = loadKey(r)
    if (key == null) continue
    const s = live.get(key) ?? { key, time: r.time ?? 0, ids: [] }
    s.ids!.includes(r.id) || s.ids!.push(r.id)
    untrack(() => ((s.data = clone(r.value.data())), (s.error = clone(r.value.error()))))
    live.set(key, s)
  }
  // `qatjs dev`: the whole cache (route prefetches too), from @qatjs/load's dev hook
  for (const e of G.__qat_dev_load?.() ?? []) {
    const s = live.get(e.key) ?? { key: e.key, time: 0 }
    Object.assign(s, { data: clone(e.data), error: clone(e.error), time: e.time })
    live.set(e.key, s)
  }
  const out: LoadState[] = []
  for (const s of live.values()) {
    if (red('load:' + s.key)) continue
    if (s.data === undefined) delete s.data
    if (s.error === undefined) delete s.error
    if (!s.ids?.length) delete s.ids
    out.push(s)
  }
  return out
}
const loadKey = (r: Reg): string | null => {
  let k = r.extra?.key
  try {
    while (typeof k === 'function') k = untrack(k)
    return k === undefined ? null : keyOf(k)
  } catch {
    return null
  }
}

/** the whole reactive state, by graph id (schema `snapshot` v1) */
export function snapshot(o: SnapshotOptions = {}): Snapshot {
  warnEmpty()
  const hidden = new Set<string>()
  const hook = o.redact
  const red = (id: string) => {
    const r = redactedIds.has(id) || (typeof hook === 'function' ? hook(id) : !!hook?.includes(id))
    if (r) hidden.add(id)
    return r
  }
  const signals: Record<string, unknown> = {}
  const instances: InstanceState[] = []
  const opaque = new Set<string>()
  /** `to[id]` = the value, unless redacted or not serializable */
  const put = (to: Record<string, unknown>, id: string, key: string, read: () => unknown) => {
    if (red(id)) return
    const c = cloneAll(read())
    if (c === OPAQUE) opaque.add(id)
    else to[key] = c
  }
  untrack(() => {
    for (const r of regs) if (!r.inst) for (const [id, read] of fieldsOf(r)) put(signals, id, id, read)
    const count = new Map<string, number>()
    for (const inst of insts) {
      const n = count.get(inst.id) ?? 0
      count.set(inst.id, n + 1)
      const s: InstanceState = { component: inst.id, at: inst.at, n }
      for (const r of inst.regs) {
        if (r.kind === 'load') {
          // a keyless load is the instance's own (a keyed one is the cache's, below)
          if (loadKey(r) === null) put((s.loads ??= {}), r.id, r.id, () => ({ data: r.value.data(), error: r.value.error(), time: r.time ?? 0 }))
          continue
        }
        if (r.kind === 'form') {
          const values: Record<string, unknown> = {}
          for (const [id, read] of fieldsOf(r)) {
            const k = id.slice(r.id.length + 1)
            if (password(k)) redactedIds.add(id)
            put(values, id, k, read)
          }
          ;(s.forms ??= {})[r.id] = values
        } else for (const [id, read] of fieldsOf(r)) put((s.signals ??= {}), id, id, read)
      }
      instances.push(s)
    }
  })
  const routeLoads = [...routeRuns.values()].filter((l) => !red(l.id))
  const route = router && untrack(() => router.route?.())
  const url = loc()
  const keep = [...new Set(insts.map((i) => i.at))].filter((u) => u !== url)
  return {
    $schema: SNAPSHOT_SCHEMA,
    version: 1,
    t: Date.now(),
    url,
    signals,
    instances,
    loads: loadsState(red),
    ...(routeLoads.length ? { routeLoads } : {}),
    router: router ? { url, path: route?.path ?? null, params: { ...(route?.params ?? {}) }, keep } : null,
    head: headState(),
    redacted: [...hidden].sort(),
    ...(opaque.size ? { opaque: [...opaque].sort() } : {}),
  }
}

// ---------------------------------------------------------------- restore

/** what a restore still has to apply, to things not created yet (until its navigations settle) */
let pending: { signals: Record<string, unknown>; instances: Map<string, InstanceState[]>; loads: Map<string, unknown>; routes: Map<string, { data?: unknown; error?: unknown }> } | null = null

function setReg(r: Reg, id: string, v: unknown) {
  if (r.kind === 'store') {
    const k = id.slice(r.id.length + 1)
    r.value[k]?.set(revive(v))
  } else if (r.kind === 'form') {
    r.value.values[id.slice(r.id.length + 1)] = revive(v)
  } else {
    const cur = untrack(r.value)
    const next = revive(v)
    // (deep state stays deep: an object written into it is proxied)
    r.value.set(cur && typeof cur === 'object' && raw(cur) !== cur && next && typeof next === 'object' ? deep(next) : next)
  }
}
function applyValues(r: Reg, values: Record<string, unknown> | undefined, forms?: Record<string, Record<string, unknown>>) {
  if (r.kind === 'form') {
    const v = forms?.[r.id]
    if (v) for (const k in v) setReg(r, `${r.id}.${k}`, v[k])
    return
  }
  if (!values) return
  for (const [id] of fieldsOf(r)) if (id in values) setReg(r, id, values[id])
}
/** a load's data: after its first run (at mount it moves to its key's cache entry), so in a microtask */
function applyLoad(r: Reg, data: unknown) {
  queueMicrotask(() => regs.has(r) && r.value.mutate?.(() => revive(data)))
}
function applyPending(r: Reg) {
  if (!pending) return
  batch(() => {
    if (r.kind === 'load') {
      const key = loadKey(r)
      if (key != null && pending!.loads.has(key)) applyLoad(r, pending!.loads.get(key))
    } else if (r.inst) applyValues(r, r.inst.pending?.signals, r.inst.pending?.forms)
    else applyValues(r, pending!.signals)
  })
}

/** live instances of a component, in creation order */
const liveOf = (component: string) => insts.filter((i) => i.id === component)

/** `restore(patch)`: only what it names, now */
function applyPatch0(p: Patch | Snapshot) {
  batch(() => {
    if (p.signals) for (const r of regs) if (!r.inst) applyValues(r, p.signals)
    for (const s of p.instances ?? []) {
      const inst = liveOf(s.component)[s.n]
      if (inst) for (const r of inst.regs) applyValues(r, s.signals, s.forms)
    }
    const loads = new Map((p.loads ?? []).map((l: any) => [l.key, l.data]))
    for (const r of regs) if (r.kind === 'load') {
      const key = loadKey(r)
      if (key != null && loads.has(key) && loads.get(key) !== undefined) applyLoad(r, loads.get(key))
    }
  })
}

const settle = async (ms = 30) => {
  for (let i = 0; i < 200 && router && untrack(() => router.pending?.()); i++) await new Promise((r) => setTimeout(r, 10))
  await new Promise((r) => setTimeout(r, ms))
}

/**
 * Rebuild a snapshot's state: stores, component state and forms (instances matched by component
 * and order; those created later — the snapshot's URL, its kept pages — get theirs as they are
 * created), the load cache's data, the router's URL and kept pages, and <Head>. A patch (`patch()`)
 * changes only what it names, at once. Resolves when the navigations have settled.
 */
export async function restore(s: Snapshot | Patch | string): Promise<void> {
  const snap: any = typeof s === 'string' ? JSON.parse(s) : s
  if (snap.patch) return applyPatch0(snap)
  const instances = new Map<string, InstanceState[]>()
  for (const i of snap.instances ?? []) instances.set(i.component, [...(instances.get(i.component) ?? []), i])
  pending = {
    signals: { ...snap.signals },
    instances,
    loads: new Map((snap.loads ?? []).filter((l: LoadState) => l.data !== undefined).map((l: LoadState) => [l.key, l.data])),
    routes: new Map((snap.routeLoads ?? []).map((l: RouteLoadState) => [routeKey(l), l])),
  }
  // what exists now: the instances matched by order (the rest wait in `pending`)
  for (const inst of insts) {
    if (inst.pending) continue
    const q = instances.get(inst.id)
    if (q?.length) inst.pending = q.shift()
  }
  batch(() => {
    for (const r of regs) applyPending(r)
  })
  try {
    if (snap.router && typeof document !== 'undefined') {
      await Promise.race([routerReady(), new Promise((r) => setTimeout(r, 3000))])
      if (router) {
        // (the router's first render: its route has a path once it committed)
        for (let i = 0; i < 300 && !untrack<any>(() => router.route())?.path; i++) await new Promise((r) => setTimeout(r, 10))
        await settle(0)
        // the kept pages first (their instances come back), then the snapshot's own URL
        for (const u of snap.router.keep ?? []) if (u !== loc()) await router.navigate(u), await settle(0)
        if (loc() !== snap.router.url) await router.navigate(snap.router.url), await settle(0)
      }
    }
    // (what renders in the next moments — the page at its URL, a block — still gets its state)
    await settle()
  } finally {
    pending = null
    for (const i of insts) delete i.pending
  }
  if (snap.head && typeof document !== 'undefined') {
    if (snap.head.title && document.title !== snap.head.title) document.title = snap.head.title
    for (const m of snap.head.meta ?? []) {
      const el = document.head.querySelector(m.name ? `meta[name="${m.name}"]` : `meta[property="${m.property}"]`)
      el && el.getAttribute('content') !== m.content && el.setAttribute('content', m.content)
    }
  }
}

/** the same as `restore(patch)` */
export const applyPatch = (p: Patch): Promise<void> => restore(p)

/**
 * A devtools edit: the patch that sets `id` (a module signal, a store field, a component's state
 * or form — `instance` picks the nth live instance of its component, default 0). Apply it with
 * `restore(patch)`; the value is never written directly.
 */
export function patch(id: string, value: unknown, o: { instance?: number } = {}): Patch {
  const base = { $schema: SNAPSHOT_SCHEMA, version: 1 as const, patch: true as const }
  const v = clone(value)
  for (const r of regs) {
    if (r.inst) continue
    if (fieldsOf(r).some(([f]) => f === id)) return { ...base, signals: { [id]: v } }
  }
  for (const inst of insts)
    for (const r of inst.regs) {
      if (r.kind === 'form' && (r.id === id || id.startsWith(r.id + '.'))) {
        const forms = { [r.id]: r.id === id ? (v as Record<string, unknown>) : { [id.slice(r.id.length + 1)]: v } }
        return { ...base, instances: [{ component: inst.id, n: o.instance ?? 0, forms }] }
      }
      if (fieldsOf(r).some(([f]) => f === id)) return { ...base, instances: [{ component: inst.id, n: o.instance ?? 0, signals: { [id]: v } }] }
    }
  if (id.startsWith('load:')) return { ...base, loads: [{ key: id.slice(5), data: v }] }
  throw new Error(`@qatjs/devtools: no live signal ${id}`)
}

// ---------------------------------------------------------------- report

/** strip redacted ids from a snapshot taken earlier (the report hook applies to the start state too) */
function redactSnap(s: Snapshot, red: (id: string) => boolean): Snapshot {
  const hidden = new Set(s.redacted)
  const keep = (o: Record<string, unknown> | undefined) => o && Object.fromEntries(Object.entries(o).filter(([id]) => !(red(id) && hidden.add(id))))
  return {
    ...s,
    signals: keep(s.signals)!,
    instances: s.instances.map((i) => ({ ...i, ...(i.signals ? { signals: keep(i.signals) } : {}), ...(i.loads ? { loads: keep(i.loads) as InstanceState['loads'] } : {}), ...(i.forms ? { forms: Object.fromEntries(Object.entries(i.forms).map(([f, v]) => [f, Object.fromEntries(Object.entries(v).filter(([k]) => !(red(`${f}.${k}`) && hidden.add(`${f}.${k}`))))])) } : {}) })),
    loads: s.loads.filter((l) => !(red('load:' + l.key) && hidden.add('load:' + l.key))),
    ...(s.routeLoads ? { routeLoads: s.routeLoads.filter((l) => !(red(l.id) && hidden.add(l.id))) } : {}),
    redacted: [...hidden].sort(),
  }
}

/** the action log as a `sequence` v1 document: the newest start state that covers it, and its steps */
export function sequence(o: SnapshotOptions = {}): Sequence {
  const hook = o.redact
  const red = (id: string) => redactedIds.has(id) || (typeof hook === 'function' ? hook(id) : !!hook?.includes(id))
  const oldest = ring[0]?.seq ?? seq + 1
  const base = bases.find((b) => b.seq >= oldest) ?? bases[bases.length - 1]
  const from = base?.seq ?? 0
  const start = base ? redactSnap(base.snap, red) : null
  const t0 = base?.snap.t ?? ring[0]?.t ?? Date.now()
  const groups = new Map<number, Entry[]>()
  for (const e of ring) if (e.seq >= from) groups.set(e.seq, [...(groups.get(e.seq) ?? []), e])
  const steps: Step[] = []
  const expect: Record<string, unknown> = {}
  // (in event order: a write after an `await` is logged later, under the event that started it)
  for (const es of [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, es]) => es)) {
    const e = es[0]
    const h = es.find((x) => x.signal !== 'router')?.handler
    // (each write with its handler when another one wrote it: a child's event handled by a parent)
    const writes = es.map((x) => ({ signal: x.signal, ...(x.redacted || red(x.signal) ? {} : { value: x.value }), ...(x.handler && x.handler !== h && x.signal !== 'router' ? { handler: x.handler } : {}), ...(x.async ? { async: true as const } : {}) }))
    // (when the event happened: an async entry knows how long after it it was written)
    const at = e.t - (e.after ?? 0) - t0
    const step: Step =
      e.cause === 'popstate'
        ? { at, kind: 'navigate', url: String(e.value ?? ''), via: 'history' }
        : { at, kind: 'event', event: e.cause ?? e.from, target: e.target }
    if (h) step.handler = h
    const input = es.find((x) => 'input' in x)
    if (input && !writes.some((w) => !('value' in w))) step.value = input.input
    if (e.key) step.key = e.key
    step.writes = writes
    const err = errors.find((x) => x.seq === e.seq)
    if (err) step.error = err.message
    steps.push(step)
  }
  // (the values after the last write, in the order they were written)
  for (const x of ring) if (x.seq >= from && x.signal !== 'router' && !x.redacted && !red(x.signal)) expect[x.signal] = x.value
  const out: Sequence = { $schema: SEQUENCE_SCHEMA, version: 1, start, url: start?.url ?? loc(), steps, expect }
  if (base && base.seq > oldest) out.truncated = true
  return out
}

/**
 * The production bug-report path: the state now, the last 50 errors that reached onError, the
 * user agent, and the action log as a sequence from its start state. Values of redacted ids
 * (store `redact`, `o.redact`, password fields) are absent everywhere; their ids are listed.
 * Needs a build that records (`qatjs dev`, or `qatjs compress --report`).
 */
export function report(o: SnapshotOptions = {}): Snapshot {
  const s = snapshot(o)
  return { ...s, userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent, errors: errors.slice(-50), sequence: sequence(o) }
}

/** @internal the app's router, once routes.js told it */
export const routerOf = (): any => router

/**
 * The live values of `ids`, summarized as the action log summarizes them (what `qatjs repro`
 * compares with `sequence.expect`). A component's signal: its newest live instance's.
 */
export function current(ids: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  untrack(() => {
    for (const r of regs) for (const [id, read] of fieldsOf(r)) if (ids.includes(id)) out[id] = summary(read())
  })
  return out
}

/** @internal the errors so far (replay pauses on the first new one) */
export const errorCount = () => errors.length

// ---------------------------------------------------------------- install

const api: Record<string, any> = {
  snapshot,
  restore,
  patch,
  applyPatch,
  actions,
  onAction,
  lastWriter,
  report,
  sequence,
  nodes,
  configure,
  onErrorEntry,
  selector,
  summary,
  current,
  navigate: (url: string) => router?.navigate(url),
  ready: Promise.resolve(),
}
/** the dev client's (and the panel's) way in: `globalThis.__qat_devtools` */
if (!G.__qat_devtools) {
  G.__qat_devtools = api
  // (the devtools panel's way in, @qatjs/devtools-panel: the contract's names, exactly)
  G.__qat_devtools_api = { snapshot, restore, patch, actions, onAction, lastWriter, report }
  if (typeof addEventListener === 'function') {
    for (const t of USER_EVENTS) addEventListener(t, begin, true)
    addEventListener('popstate', (e) => {
      begin(e)
      if (router) log('router', null, loc(), true)
    })
    addEventListener('error', (e) => caught(e.error ?? e.message))
    addEventListener('unhandledrejection', (e) => caught(e.reason))
  }
  // errors that reach onError (and the rest the runtime reports): they end in console.error
  if (typeof console !== 'undefined') {
    const original = console.error
    console.error = function (...a: unknown[]) {
      caught(a.length === 1 ? a[0] : a.map(String).join(' '))
      return original.apply(this, a)
    }
  }
  // the dev client's registrations so far, then every later one directly
  const q = G.__qat_dev_reg
  G.__qat_dev_reg = { add: register, h: handler, d: dom, r: useRouter, lf: loadFn, rl: routeLoad, k: active, w: resume }
  if (Array.isArray(q)) for (const [m, ...a] of q) (G.__qat_dev_reg as any)[m](...a)
  // `qatjs replay`: the page starts in the snapshot's state (`ready` settles when it has)
  api.ready = G.__qat_restore ? restore(G.__qat_restore).catch(caught) : Promise.resolve()
}
