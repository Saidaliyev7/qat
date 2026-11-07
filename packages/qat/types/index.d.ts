// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- assets.d.ts is an ambient script (declare module '*.css'): an import would make it a module
/// <reference path="./assets.d.ts" />
/**
 * Types of the `qat` entry: the runtime (dist/) plus the compile targets of the standard `.tsx`
 * surface (additions prompt §3). Compile targets — `state`, `derived`, `mount`, `<If>`, `<For>`, … —
 * have no runtime code: the compiler lowers each call or element to exactly what the `.qx` macro or
 * block compiles to, and removes the import. In a file the compiler has not seen, importing one
 * fails at link time.
 */
export * from '../dist/index.js'
import type { Computed, Signal } from '../dist/index.js'
import type { Emit, QatEvents, QatNode } from './jsx'

export type { QatNode, Emit, EmitOptions, QatEvents, QatComponentResult, Expose, EventProps, BindProps, Events, Ref, Bound, QatHref, RemoteElement } from './jsx'

/** `state()`'s signal: `x()` reads, `x.set(v)` writes, `x.set(prev => next)` updates */
export type State<T> = Signal<T> & {
  /** with a function literal: the new value from the current one (compiled to `update`) */
  set(update: (prev: T) => T): void
}

// ---------------------------------------------------------------- reactivity (compile targets)

/** Writable state. Deep for a plain object, array, Map or Set (same rules as `.qx`). */
export declare function state<T>(initial: T): State<T>
export declare function state<T = undefined>(): State<T | undefined>
/** State that notifies only when replaced; its value is never proxied. */
export declare function shallow<T>(initial: T): State<T>
/**
 * A lazily computed, cached value: `derived(() => a() + b())`. A collection chain over a large deep
 * store may ask for delta mode (10b B6): `derived(() => rows().filter(…).map(…).reduce(sum, 0), { incremental: true })`.
 */
export declare function derived<T>(fn: () => T, options?: { incremental: boolean }): Computed<T>

/** The value `load()` returns: each field is read by calling it. */
export interface Load<T> {
  loading(): boolean
  data(): T | undefined
  error(): unknown
  reload(): void
  mutate(fn: (data: T | undefined) => T): void
}
export interface LoadOptions {
  key?: unknown
  stale?: number
  retry?: number | { count: number; delay?: number }
  dedupe?: boolean
  refetch?: number
  refetchOnFocus?: boolean
}
/** Async data owned by the component: aborted on unmount, refetched when what `fn` reads changes. */
export declare function load<T>(fn: (ctx: { signal: AbortSignal }) => T | Promise<T>, options?: LoadOptions): Load<Awaited<T>>

/** Runs once, after the component's DOM is in the document (before paint). A returned function is its cleanup. */
export declare function mount(fn: () => unknown): void
/** Runs once, when the component is disposed. */
export declare function unmount(fn: () => void): void
/** Runs once, after mount, when the browser is idle. */
export declare function idle(fn: () => void): void
/** The plain object behind a deep-state proxy. */
export declare function raw<T>(value: T): T

/** runs `fn(now, before)` when `src()` changes (not initially); with `debounce`/`throttle` (ms) it is the
 * `@qatjs/core/schedule` wrapper (the compiler picks it when options are given) */
export declare function watch<T>(src: () => T, fn: (now: T, before: T) => void, options?: { debounce?: number; throttle?: number }): () => void

// ---------------------------------------------------------------- scheduling (B8; compile targets → @qatjs/core/schedule)

/** Low-priority writes: collected, then applied in background slices of ≤ 8 ms. */
export declare function defer(fn: () => void): Promise<void>
/** Like `defer`, committed in one batch; `transition.pending()` is true meanwhile. */
export declare const transition: ((fn: () => void) => Promise<void>) & { readonly pending: Computed<boolean> }
/** `<For each={chunked(rows(), 200)}>`: the first chunk now, the rest in background tasks. */
export declare function chunked<T>(list: readonly T[], size: number): readonly T[]

// ---------------------------------------------------------------- component protocol

/** Declare the component's events; `emit(name, payload)` calls the parent's `on:name`. */
export declare function emits<E extends QatEvents>(): Emit<E>
/** The value a parent's `ref` receives. */
export declare function expose<H>(handle: H): void
/** Wrap a component as a custom element. */
export declare function define(tag: string, component: (props: any) => unknown, options?: { shadow?: boolean; props?: string[] }): CustomElementConstructor

/** `<Portal to="body">…</Portal>` renders its children elsewhere. */
export declare function Portal(props: { to?: string | Node; children?: QatNode }): QatNode
/** `<Dynamic component={C} />` / `<Dynamic tag="h2">` */
export declare function Dynamic(props: { component?: ((props: any) => unknown) | string | null; tag?: string; children?: QatNode; [prop: string]: unknown }): QatNode

// ---------------------------------------------------------------- control flow (compile targets)

/** `{if (when)} children {else} fallback {/if}`. A nested `<If>` as the fallback is an else-if. */
export declare function If(props: { when: unknown; fallback?: QatNode; children?: QatNode }): QatNode
/**
 * `{for (const item of each)}`. With `key`, rows are matched by key and the item is an accessor
 * (`item()`); without, the item is the value. The index is an accessor (`index()`).
 */
/** over a virtual window (`@qatjs/ui/virtual`): its pool's recycler — the item and the index are accessors (Phase 11a) */
export declare function For<T>(props: { each: { list(map: (item: () => T, index: () => number) => Node): Node }; key?: undefined; children: (item: () => T, index: () => number) => QatNode }): QatNode
export declare function For<T>(props: { each: Iterable<T> | null | undefined | false; key: (item: T) => unknown; children: (item: () => T, index: () => number) => QatNode }): QatNode
export declare function For<T>(props: { each: Iterable<T> | null | undefined | false; key?: undefined; children: (item: T, index: () => number) => QatNode }): QatNode
/** `{switch (on)} {case value} … {default} … {/switch}` */
export declare function Switch(props: { on: unknown; children?: QatNode }): QatNode
export declare function Case(props: { value: unknown; children?: QatNode }): QatNode
export declare function Default(props: { children?: QatNode }): QatNode
/** `{try} children {catch (err, retry)} fallback {/try}`: `err` is an accessor. */
export declare function Try(props: { fallback?: QatNode | ((err: () => any, retry: () => void) => QatNode); children?: QatNode }): QatNode

export type Modifier = 'prevent' | 'stop' | 'self' | 'once' | 'capture' | 'passive' | `debounce:${number}` | `throttle:${number}` | `key:${string}` | `long:${number}` | `threshold:${number}`
/** `on:click={withModifiers(fn, ['prevent'])}` is `.qx`'s `on:click|prevent={fn}`; `['debounce:300']` is `|debounce:300`. */
export declare function withModifiers<F extends (event: any, el?: any, value?: any) => unknown>(handler: F, modifiers: readonly Modifier[]): F
