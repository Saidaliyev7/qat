// SPDX-License-Identifier: MIT
/**
 * Reactive core: signals, lazy computeds, effects, ownership.
 * Algorithm: see ../DESIGN.md. Internal properties start with `_` and are mangled in the build.
 */
import type {} from './flags' // (the unit flags' declarations)

export type Dispose = () => void
export type Signal<T> = (() => T) & {
  /** Replace the value; returns it (an assignment's value). Observers are notified when `!Object.is(old, value)`. */
  set(value: T): T
  /** Replace the value with `fn(current)`. */
  update(fn: (value: T) => T): void
  /** the tag `u()` looks for (types only: lets `u()` tell a signal from any zero-argument function) */
  readonly [SIG]: unknown
}
export type Computed<T> = (() => T) & { readonly [SIG]: unknown }
export type Accessor<T> = () => T

const CLEAN = 0
const CHECK = 1
const DIRTY = 2
const DISPOSED = 3
/**
 * a derived value while its function runs (D357): one that reads itself — through another, or
 * alone — is told so. It was CLEAN there, and read as the value it had before: none, so `b() + 1`
 * was NaN without a word, and a circle that closed under an effect ran it a million times
 */
const RUNNING = -1

/** @internal a readable node */
export class Sig<T = any> {
  _obs?: Computation[] | null
  _obsSlots?: number[] | null
  _value: T
  constructor(v: T) {
    this._value = v
  }
}

/**
 * Append to a lazily created array. Short arrays are copied instead of pushed: V8 grows a pushed
 * small array to 17 slots, and most owner/observer lists hold one to three entries (DECISIONS: D10).
 */
const add = <T>(a: T[] | null | undefined, x: T): T[] => (a ? (a.length < 4 ? [...a, x] : (a.push(x), a)) : [x])

/** @internal An ownership node: roots, component instances, list rows, and (subclassed) computations. */
export class Owner {
  _owner: Owner | null
  _owned?: Owner[] | null
  _cleanups?: (() => void)[] | null
  _ctx?: Map<unknown, unknown> | null
  _state = CLEAN
  constructor(owner: Owner | null = CurrentOwner, attach = true) {
    this._owner = owner
    if (attach && owner) owner._owned = add(owner._owned, this)
  }
}

const COMPUTED = 0
const EFFECT = 1
const RENDER = 2

/**
 * @internal computed (`_kind` 0), user effect (1: a returned function is its cleanup) or render
 * effect (2: the returned value is passed back as `prev` on the next run).
 */
export class Computation extends Owner {
  _obs?: Computation[] | null
  _obsSlots?: number[] | null
  _src?: Sig[] | null
  _srcSlots?: number[] | null
  _value: any
  _fn: (prev: any) => any
  _kind: number
  constructor(fn: (prev: any) => any, kind: number) {
    super()
    this._fn = fn
    this._kind = kind
    this._state = DIRTY
  }
}

const stale = (n: Owner) => n._state === CHECK || n._state === DIRTY

let CurrentOwner: Owner | null = null
/** @internal the observer currently running (read by `selector`) */
export let Listener: Computation | null = null
let Depth = 0
let Queue: Computation[] = []
let Flushing = false

// ---------------------------------------------------------------- graph

/** @internal link the running observer to `s` */
export function link(s: Sig) {
  const l = Listener!
  const src = l._src
  if (src && src[src.length - 1] === s) return
  const i = src ? src.length : 0
  l._src = add(src, s)
  l._srcSlots = add(l._srcSlots, s._obs ? s._obs.length : 0)
  s._obs = add(s._obs, l)
  s._obsSlots = add(s._obsSlots, i)
}

function unlink(n: Computation) {
  const src = n._src!
  for (let i = src.length - 1; i >= 0; i--) {
    const s = src[i]
    const obs = s._obs!
    const slots = s._obsSlots!
    const idx = n._srcSlots![i]
    const last = obs.pop()!
    const lastSlot = slots.pop()!
    if (idx < obs.length) (obs[idx] = last), (slots[idx] = lastSlot), (last._srcSlots![lastSlot] = idx)
  }
  n._src = n._srcSlots = null
}

/**
 * How many links of a chain are followed by a call each — marking its readers, checking its
 * sources. Past it the rest is done in a loop: a chain of derived values each reading the one
 * before (a running total down a list) went as deep as it was long, and past about a thousand
 * links the stack ended (D354). Short of it nothing changes: the calls are the fast way.
 */
const DEEP = 200
/** readers still to mark, from links past DEEP */
const Later: Computation[] = []
/** the runs in progress, each started by a read in the one before */
let Runs = 0
/** the reads and effect runs in progress (the outermost one's end forgets `Thrown`) */
let Busy = 0
/**
 * The derived values that threw during the read in progress, and what they threw. A derived
 * that threw is run again by its next read (what it read may be right by then) — but within one
 * read nothing has changed, and each reader up a chain asking again ran the whole failed chain
 * below it once more: as deep as the chain, and as many times as it is long.
 */
let Thrown: Map<Computation, unknown> | null = null

function mark(n: Computation, state: number, depth: number) {
  // (a computed that threw holds itself as its value, and stays DIRTY: what it read changing must
  // still reach its readers — they were left CLEAN by the throw — or they would never read it again)
  const failed = n._value === n
  if (n._state < state || failed) {
    // (CLEAN, or a derived value in its run: what it read is written while it runs)
    if (n._state < CHECK || failed) {
      if (n._kind) Queue.push(n)
      const obs = n._obs
      if (obs) for (let i = 0; i < obs.length; i++) depth < DEEP ? mark(obs[i], CHECK, depth + 1) : Later.push(obs[i])
    }
    if (n._state < state) n._state = state
    // (told once: its readers know now, and the next change need not walk them all again — up a
    // long chain of them, each link's recovery walked every link above it)
    if (failed) n._value = Later
  }
}

function markAll(s: Sig) {
  const obs = s._obs
  if (obs) for (let i = 0; i < obs.length; i++) mark(obs[i], DIRTY, 0)
  while (Later.length) mark(Later.pop()!, CHECK, 0)
}

/** @internal write a raw node and notify; `defer()` swaps in a writer that queues (setWriter) */
export let writeNode = (s: Sig, v: unknown): unknown => (Object.is(s._value, v) || ((s._value = v), notify(s)), v)
/** @internal replace the writer; returns the previous one */
export const setWriter = (w: typeof writeNode): typeof writeNode => {
  const prev = writeNode
  writeNode = w
  return prev
}

/** @internal notify observers of a node without changing its value */
export function notify(s: Sig) {
  if (s._obs && s._obs.length) batch(() => markAll(s))
}

/** @internal read a raw node, tracking it */
export function readNode(s: Sig) {
  // (current already — the usual read: its value, and nothing else to do)
  if (!(s as unknown as Computation)._state) Listener && link(s)
  else {
    Busy++
    try {
      update(s as unknown as Computation)
    } finally {
      // (also when it throws: a reader of a computed that threw is still its reader, and is told
      // when what the computed read changes)
      if (Listener) link(s)
      --Busy || (Thrown = null)
    }
  }
  return s._value
}

function update(n: Computation, depth = 0) {
  if (n._state < CLEAN) throw Error('qat: a derived reads what reads it')
  // (it threw in this same read: the error again, not another run — see Thrown)
  if (Thrown && Thrown.has(n)) throw Thrown.get(n)
  if (n._state === CHECK)
    try {
      if (depth < DEEP && Runs < DEEP)
        for (const s of n._src!) {
          if ((s as unknown as Computation)._state) update(s as unknown as Computation, depth + 1)
          if ((n._state as number) === DIRTY) break
        }
      else settle(n)
    } catch {
      // a source threw while being checked: run `n`, so the error surfaces in its own run (boundaries)
      n._state = DIRTY
    }
  // (to be run, DEEP runs down already — each called by the one that read it: what it read last
  // time is brought up to date first, in a loop, and its run then calls no further)
  else if (n._state === DIRTY && n._src && Runs >= DEEP) settle(n)
  if (n._state === DIRTY) run(n)
  else if (n._state === CHECK) n._state = CLEAN
}

/**
 * What `update` does for the sources of `n`, in a loop: each source that may have changed is
 * brought up to date after its own sources, the deepest first — so a run finds what it reads
 * already current, and calls no further. `n` itself is left to `update`. (Every source `n` read
 * last time is looked at, also once `n` is known to run again: at most a derived value that
 * would not have been read is computed.)
 */
function settle(n: Computation) {
  const nodes = [n]
  const at = [0]
  for (let top = 0; top >= 0; ) {
    const m = nodes[top]
    const src = m._src
    if (src && at[top] < src.length) {
      const s = src[at[top]++] as unknown as Computation
      if (stale(s)) s._src ? ((nodes[++top] = s), (at[top] = 0)) : finish(s, m)
    } else if (top--) finish(m, nodes[top])
  }
}

/** bring `m` up to date as `update` ends: run it, or find it unchanged; if it throws, its reader runs */
function finish(m: Computation, reader: Computation) {
  if (m._state === DIRTY)
    try {
      Thrown && Thrown.has(m) ? 0 : run(m)
    } catch {
      // (the error is told again when the reader's own run reads `m`)
    }
  else if (m._state === CHECK) m._state = CLEAN
  if (m._state === DIRTY && reader._state === CHECK) reader._state = DIRTY
}

function run(n: Computation) {
  clean(n)
  const o = CurrentOwner
  const l = Listener
  CurrentOwner = Listener = n
  // (an effect too: nothing reads one, and a mark takes RUNNING for CLEAN)
  n._state = RUNNING
  Runs++
  try {
    // (a derived that threw has no last value: what it holds meanwhile is the graph's own mark)
    const v = n._fn(n._value === n || n._value === Later ? undefined : n._value)
    if (n._kind === RENDER) n._value = v
    else if (n._kind) typeof v === 'function' && (n._cleanups = add(n._cleanups, v))
    else if (!Object.is(v, n._value)) (n._value = v), markAll(n)
  } catch (e) {
    if (!n._kind) throw ((n._state = DIRTY), (n._value = n), (Thrown ||= new Map()).set(n, e), e)
    handleError(e, n)
  } finally {
    if (n._state < CLEAN) n._state = CLEAN
    Runs--
    CurrentOwner = o
    Listener = l
  }
}

function clean(n: Owner) {
  if ((n as Computation)._src) unlink(n as Computation)
  const owned = n._owned
  const cleanups = n._cleanups
  n._owned = n._cleanups = null
  if (owned) for (let i = owned.length; i--; ) dispose(owned[i])
  // (each on its own: one that throws is reported, and neither skips the others nor reaches the
  // write that disposed it)
  if (cleanups)
    for (let i = cleanups.length; i--; )
      try {
        cleanups[i]()
      } catch (e) {
        handleError(e, n)
      }
}

/** @internal */
export function dispose(n: Owner) {
  if (n._state !== DISPOSED) clean(n), (n._state = DISPOSED), (n._ctx = null)
}

/**
 * What `effect` and `watch` return: `n` stopped alone, and out of its owner's list. (It stayed
 * there, disposed, until the owner itself went: effects made and stopped again and again under one
 * owner that lives on — `runWithOwner` from a handler — were kept, each with what its function
 * held, D364. An owner that is going has no list by then: nothing is looked for.)
 */
const stop = (n: Owner) => () => {
  const o = n._owner?._owned
  // (not in it — a row's, a root's: -1 as an index past every one, and nothing is cut)
  o?.splice(o.indexOf(n) >>> 0, 1)
  dispose(n)
}

function runTop(n: Computation) {
  const chain = [n]
  for (let o = n._owner; o; o = o._owner) if (stale(o)) chain.push(o as Computation)
  Busy++
  try {
    for (let i = chain.length - 1; i >= 0; i--) if (stale(chain[i])) update(chain[i])
  } finally {
    --Busy || (Thrown = null)
  }
}

function flush() {
  if (Flushing) return
  Flushing = true
  let error: [unknown] | undefined
  for (let i = 0; i < Queue.length; i++)
    try {
      // (an effect that writes what it reads runs without end and freezes the page — a million runs
      // in one flush is that, stopped and said instead; in a build too, since D345: the user's
      // page was the one that froze. And in the same words there, since D354: a build said `qat:
      // effect loop`, which names nothing a search finds)
      if (i > 1e6) {
        Queue = []
        error = [Error('qat: an effect keeps writing what it reads. Read it with untrack(), or write it from a handler.')]
        break
      }
      stale(Queue[i]) && runTop(Queue[i])
    } catch (e) {
      error ||= [e]
    }
  Queue = []
  Flushing = false
  if (error) throw error[0]
}

// ---------------------------------------------------------------- errors & context

const ERROR = Symbol()

function lookup(token: unknown, o: Owner | null): unknown {
  for (; o; o = o._owner) if (o._ctx?.has(token)) return o._ctx.get(token)
}

/** @internal route an error to the nearest boundary, or rethrow */
/**
 * Route an error: the nearest `{try}` boundary of `owner`, else the root `onError` handler, then
 * `console.error`. Exported as `report(error)` for code that catches errors itself (store actions).
 */
export function handleError(e: unknown, owner?: Owner | null): void {
  // (no `{try}` and no render onError in a trimmed core: no handler can exist, no lookup)
  const h = __QAT_BOUNDARY__ && (lookup(ERROR, owner as Owner | null) as ((e: unknown) => void) | undefined) // (undefined: no owner, like null)
  if (h) return h(e)
  RootHandler?.(e)
  console.error(e)
}

let RootHandler: ((e: unknown) => void) | undefined

/**
 * Handle errors no `{try}` boundary caught (including event-handler errors). They reach `fn`, then
 * `console.error`.
 * @example onError((e) => report(e))
 */
export function onError(fn: (e: unknown) => void): void {
  RootHandler = fn
}

/** @internal install an error handler on an owner (a boundary) */
export function catchErrors(owner: Owner, fn: (e: unknown) => void) {
  runWithOwner(owner, () => provide(ERROR, fn))
}

/**
 * Make `value` available to every descendant of the current owner under `token`.
 * @example provide(Theme, signal('dark'))
 */
export function provide<T>(token: unknown, value: T): T {
  CurrentOwner && (CurrentOwner._ctx ||= new Map()).set(token, value)
  return value
}

/**
 * Read the nearest value provided for `token` up the owner tree, or `fallback`.
 * @example const theme = inject(Theme)
 */
export function inject<T>(token: unknown, fallback?: T): T {
  const v = lookup(token, CurrentOwner)
  return (v === undefined ? fallback : v) as T
}

// ---------------------------------------------------------------- public API

/**
 * Tag carried by every signal and computed accessor (its value is the graph node). `Symbol.for`, so
 * the tag survives duplicate copies of the runtime.
 */
export const SIG: unique symbol = Symbol.for('qat') as any

/**
 * A writable reactive value.
 * @example const n = signal(0); n.set(1); n.update(v => v + 1); n() // 2
 */
export function signal<T>(initial: T): Signal<T> {
  const node = new Sig(initial)
  const s = (() => {
    if (Listener) link(node)
    return node._value
  }) as Signal<T>
  s.set = (v) => writeNode(node, v) as T
  s.update = (fn) => writeNode(node, fn(node._value))
  ;(s as any)[SIG] = node
  return s
}

/**
 * Unwrap a value that may be reactive: a signal or computed is read (and tracked), anything else is
 * returned as is. Compiled output uses it for identifiers the compiler cannot see the declaration of
 * (imports, parameters).
 * @example effect(() => log(u(maybeSignal)))
 */
export function u<T>(x: T | (() => T)): T {
  return typeof x === 'function' && (x as any)[SIG] ? (x as () => T)() : (x as T)
}

/**
 * A lazy, memoized, auto-tracked derived value. Recomputes at most once per change, only when read.
 * @example const double = computed(() => n() * 2)
 */
export function computed<T>(fn: (prev: T | undefined) => T): Computed<T> {
  const node = new Computation(fn, COMPUTED)
  const c = (() => readNode(node as unknown as Sig)) as Computed<T>
  ;(c as any)[SIG] = node
  return c
}

/**
 * @internal Effect that runs immediately (DOM binders, blocks). `fn` receives what it returned
 * last time (`init` the first time).
 */
export function renderEffect<T>(fn: (prev: T) => T, init?: T): Computation {
  const node = new Computation(fn, RENDER)
  node._value = init
  run(node)
  // a binding that read nothing can never re-run: release it (it was the owner's last child)
  if (!node._src && !node._owned && !node._cleanups) {
    const o = node._owner?._owned
    o && o[o.length - 1] === node && o.pop()
  }
  return node
}

/**
 * Run `fn` now and whenever what it read changes. A returned function is the cleanup; it runs
 * before each re-run and on dispose. Inside component setup the first run waits until after mount.
 * @example effect(() => { document.title = title() })
 */
export function effect(fn: () => unknown): Dispose {
  const node = new Computation(fn, EFFECT)
  Hooks && Effects ? Effects.push(node) : run(node)
  return stop(node)
}

/**
 * Call `fn(now, before)` whenever `src()` changes to a different value. Does not run initially.
 * @example watch(() => user().id, (id, prev) => log(prev, '→', id))
 */
export function watch<T>(src: () => T, fn: (now: T, before: T) => void): Dispose {
  const first = {}
  const node = renderEffect<T>((prev) => {
    const now = src()
    prev === first || Object.is(now, prev) || untrack(() => fn(now, prev))
    return now
  }, first as T)
  return stop(node)
}

/**
 * Run `fn` without tracking what it reads.
 * @example effect(() => log(a(), untrack(b)))
 */
export function untrack<T>(fn: () => T): T {
  const l = Listener
  Listener = null
  try {
    return fn()
  } finally {
    Listener = l
  }
}

/**
 * Group writes; effects run once at the end.
 * @example batch(() => { a.set(1); b.set(2) })
 */
export function batch(fn: () => void): void {
  Depth++
  try {
    fn()
  } finally {
    --Depth || flush()
  }
}

/**
 * Create an ownership scope. Everything created inside is disposed together by `dispose`.
 * A root is not disposed with the scope it was created in (it still sees its context).
 * @example const stop = root(dispose => { effect(() => log(n())); return dispose })
 */
export function root<T>(fn: (dispose: Dispose) => T): T {
  const o = new Owner(CurrentOwner, false)
  return runWithOwner(o, () => fn(() => dispose(o)))
}

/**
 * Register `fn` to run when the current owner is disposed or re-runs.
 * @example onCleanup(() => clearInterval(id))
 */
export function onCleanup(fn: () => void): void {
  CurrentOwner && (CurrentOwner._cleanups = add(CurrentOwner._cleanups, fn))
}

/** @internal set the current owner without a closure; returns the previous one */
export function swapOwner(o: Owner | null): Owner | null {
  const p = CurrentOwner
  CurrentOwner = o
  return p
}

/** The current owner, for resuming ownership after an `await` (see runWithOwner). */
export function getOwner(): Owner | null {
  return CurrentOwner
}

/**
 * Run `fn` with `owner` as the current owner (and no tracking).
 * @example const o = getOwner(); await x; runWithOwner(o, () => effect(...))
 */
export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const o = CurrentOwner
  CurrentOwner = owner
  try {
    return untrack(fn)
  } finally {
    CurrentOwner = o
  }
}

// ---------------------------------------------------------------- mount scope

let Hooks: (() => void)[] | null = null
let Mounts: (() => void)[] | null = null
let Effects: Computation[] | null = null

/**
 * Register `fn` to run after the current component's DOM is in the document (before paint).
 * A returned function is registered as cleanup.
 * @example onMount(() => input.focus())
 */
export function onMount(fn: () => unknown): void {
  const o = CurrentOwner
  const hook = () =>
    runWithOwner(o, () => {
      try {
        const c = fn()
        typeof c === 'function' && onCleanup(c as () => void)
      } catch (e) {
        handleError(e, o)
      }
    })
  ;(Hooks || Mounts)?.push(hook) ?? hook()
}

/**
 * @internal Run `fn` (create + insert DOM) as a mount scope: mount hooks and deferred effects
 * created inside run synchronously right after it returns. Nested scopes join the outer one.
 */
export function mountScope<T>(fn: () => T): T {
  if (Mounts) return fn()
  const m: (() => void)[] = (Mounts = [])
  const e: Computation[] = (Effects = [])
  let r: T
  try {
    r = fn()
  } finally {
    Mounts = Effects = null
  }
  batch(() => {
    m.forEach((h) => h())
    e.forEach((x) => x._state === DIRTY && runTop(x))
  })
  return r
}

/**
 * @internal Build detached (`hold` in @qatjs/core/schedule; call it outside a mount scope): `fn` runs as
 * a mount scope whose mount hooks and deferred effects wait for the returned commit.
 */
export function hold<T>(fn: () => T): [T, () => void] {
  let m: (() => void)[], e: Computation[]
  return [mountScope(() => ((Mounts = m = []), (Effects = e = []), fn())), () => mountScope(() => (Mounts!.push(...m), Effects!.push(...e)))]
}

/**
 * Create a component instance: runs setup exactly once, untracked, in its own owner.
 * Compiled from `<Comp ... />`.
 * @example component(Counter, { get start() { return n() } })
 */
export function component<P, R>(Comp: (props: P) => R, props: P): R {
  return mountScope(() => {
    const prev = Hooks
    const hooks: (() => void)[] = (Hooks = [])
    try {
      const r: any = runWithOwner(new Owner(), () => Comp(props || ({} as P)))
      // (compiled code is refused before it runs, QX-ASYNC-SETUP; this is a component written by hand)
      if (r?.then) throw Error('qat: a component returned a promise: use load()')
      Mounts!.push(...hooks)
      return r
    } finally {
      Hooks = prev
    }
  })
}
