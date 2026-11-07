/**
 * The environment of `.qx` shadow files (fix prompt B2): macros as typed globals, plus helpers only
 * generated code uses (`__qx_*`). Referenced from every shadow file; not for application code.
 */
import type { Signal } from '@qatjs/core'
import type { Emit, EmitOptions, QatComponentResult, QatEvents, QatNode } from '@qatjs/core/jsx-runtime'

/** the value `load()` gives a component: each field reads its current state */
export interface Load<T> {
  readonly loading: boolean
  readonly data: T | undefined
  readonly error: unknown
  reload(): void
  /** optimistic: shows at once; a rejected `commit` rolls back */
  mutate(fn: (data: T | undefined) => T, commit?: Promise<unknown> | (() => Promise<unknown>)): Promise<unknown> | undefined
}
export interface LoadOptions {
  key?: unknown
  /** the server keeps it current (@qatjs/core/live): subscribed to its `key` */
  live?: boolean
  stale?: number
  retry?: number | { count: number; delay?: number }
  dedupe?: boolean
  refetch?: number
  refetchOnFocus?: boolean
  /** server render modes (D171): 'static' (once at build), a duration ('5m'), or 'user' (never shared) */
  cache?: 'static' | 'user' | `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`
  /** 'user': render the public value on the server, the user's in the browser */
  then?: 'user'
  /** 'critical': the first chunk waits for it; 'deferred' (the default): streamed when it settles */
  stream?: 'critical' | 'deferred'
}

/** every event a target can fire, by name (an event as a signal is typed from it) */
type AnyEvents = WindowEventMap & DocumentEventMap & HTMLElementEventMap
type EventSignal<E> = <T>(target: EventTarget, map: (event: E) => T, into?: T | undefined) => T | undefined

type Unwrap<T> = T extends { readonly [K in typeof import('@qatjs/core').SIG]: unknown } & (() => infer V) ? V : T

declare global {
  /** reactive state: deep for objects, arrays, Maps and Sets */
  function state<T>(initial: T): T
  function state<T = undefined>(): T | undefined
  /** state that only notifies on replacement */
  function shallow<T>(initial: T): T
  /**
   * a value derived from state; recomputed when it changes. `{ incremental: true }`: a collection
   * chain over a large deep store, in delta mode (one element changed, only its part runs again)
   */
  function derived<T>(value: T, options?: { incremental?: boolean }): T
  /** async data: `x.loading`, `x.data`, `x.error`, `x.reload()`, `x.mutate(fn)` */
  function load<T>(fn: (ctx: { signal: AbortSignal; params?: Record<string, string> }) => T | Promise<T>, options?: LoadOptions): Load<Awaited<T>>
  function effect(fn: () => unknown): void
  /** runs when `source` changes (not initially); `debounce`/`throttle` in ms */
  function watch<T>(source: T, fn: (now: T, before: T) => void, options?: { debounce?: number; throttle?: number }): void
  function mount(fn: () => unknown): void
  function unmount(fn: () => void): void
  function idle(fn: () => void): void
  /** a rule that holds in every state (@qatjs/core/invariant): asserted in qatjs dev, checked by qat/test and `qatjs check --explore`, removed by `qatjs compress` */
  function invariant(cond: unknown, message?: string): void
  /** the time, inside an `invariant()` (the explorer's clock) */
  function now(): number
  function provide<T>(token: unknown, value: T): T
  function inject<T = unknown>(token: unknown, fallback?: T): T
  function raw<T>(value: T): T
  /** the signal behind a state/derived variable */
  function ref<T>(value: T): Signal<T>
  function untrack<T>(fn: () => T): T
  function batch(fn: () => void): void
  /** declare the component's events; returns `emit` */
  function emits<E extends QatEvents>(): Emit<E>
  /** make `handle` the value a parent's `ref` receives */
  function expose<H>(handle: H): H
  /** low-priority writes: applied in background slices of ≤ 8 ms; resolves when applied (B8) */
  function defer(fn: () => void): Promise<void>
  /** like defer, committed at once; `transition.pending` is true meanwhile (B8) */
  const transition: ((fn: () => void) => Promise<void>) & { readonly pending: boolean }
  /** `{for (const r of chunked(rows, 200))}`: the first chunk now, the rest in background tasks */
  function chunked<T>(list: readonly T[], size: number): readonly T[]
  /** `{for (const [i, item] of entries(list))}` */
  function entries<T>(list: Iterable<T>): Iterable<[number, T]>
  function define(tag: string, component: (props: any) => unknown, options?: { shadow?: boolean; props?: string[] }): CustomElementConstructor
  const Portal: (props: { to?: string | Node; children?: () => QatNode }) => QatNode
  const Dynamic: (props: { component?: ((props: any) => unknown) | string | null; tag?: string; children?: () => QatNode; [prop: string]: unknown }) => QatNode

  // ---- generated code only
  /** `static(() => value)`: run at build time, its result written into the module (10b B2) — the scanner's name for it */
  function _qstat<T>(fn: () => T | Promise<T>): Awaited<T>
  function __qx_u<T>(value: T): Unwrap<T>
  /** `query()`, `pages()` in .qx: `loading`, `data`, `error` read as values, as a load's */
  function __qx_load<L>(value: L): { [K in keyof L]: K extends 'loading' | 'data' | 'error' ? (L[K] extends () => infer R ? R : L[K]) : L[K] }
  /** `on:<event>(target, map)`: the value `map` gives for the last event, undefined before one */
  const __qx_on: { [K in keyof AnyEvents]: EventSignal<AnyEvents[K]> } & { [event: string]: EventSignal<Event> }
  function __qx_ret<H, E extends QatEvents = never>(content: unknown, handle: H, emit: Emit<E> | undefined): QatComponentResult<H, E>
  const __qx_block: QatNode
  const __qx_retry: () => void
  type __qx_EmitOptions = EmitOptions
}
