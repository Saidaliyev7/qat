/**
 * Qat's JSX types (fix prompt B2). Used by `.qx` shadow files (through `@qat/compiler`'s
 * `qx-env.d.ts`) and by `.tsx` files with `"jsxImportSource": "qat"`.
 */

/** Anything a component or block may render. A function is reactive content. */
export type QatNode = Node | string | number | bigint | boolean | null | undefined | QatNode[] | (() => QatNode)

/** Emitted events: name → payload (a tuple declares positional arguments). */
export type QatEvents = Record<string, unknown>

/** Options of `emit(name, payload, options)` (custom elements: `bubbles`). */
export interface EmitOptions {
  bubbles?: boolean
}

type Args<P> = P extends readonly unknown[] ? P : [P] | [P, EmitOptions]

/** The `emit` function returned by `emits<E>()`. */
export type Emit<E extends QatEvents> = <K extends keyof E & string>(name: K, ...args: Args<E[K]>) => void

/** What a component's body returns in a shadow file: its content, plus its handle and events. */
export interface QatComponentResult<H, E extends QatEvents> {
  readonly __qat: { handle: H; events: E }
}

/** The handle a component exposes with `expose({...})`. */
export type Expose<C> = C extends (props: any) => QatComponentResult<infer H, any> ? H : never

/** `on:name` props for the events `E` declares. */
export type EventProps<E> = {
  [K in keyof E & string as `on:${K}`]?: (...args: E[K] extends readonly unknown[] ? E[K] : [E[K]]) => void
}

/** `bind:x` props for the `update:x` events `E` declares. */
export type BindProps<E> = {
  [K in keyof E & string as K extends `update:${infer N}` ? `bind:${N}` : never]?: E[K]
}

/** Zero-argument `children` getters accept JSX content; render props keep their function type. */
type Children<P> = 'children' extends keyof P
  ? Omit<P, 'children'> & { children?: P['children'] extends ((...a: infer A) => any) | undefined ? (A extends [] ? QatNode : P['children']) : P['children'] }
  : P

type Protocol<R> = R extends QatComponentResult<infer H, infer E> ? EventProps<E> & BindProps<E> & ([H] extends [never] ? {} : { ref?: H | ((handle: H) => void) | null }) : {}

/** Event handler with `currentTarget` typed as the element (also for delegated events). */
type Handler<E extends Element, Ev> = (event: Ev & { currentTarget: E }) => void

type EventAttrs<E extends Element, Map> = { [K in keyof Map & string as `on:${K}`]?: Handler<E, Map[K]> }

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false
/** settable, non-function properties of `E` (readonly ones like `children: HTMLCollection` are left out) */
type Writable<E> = {
  [K in keyof E]-?: E[K] extends (...a: any[]) => any ? never : Equal<{ [Q in K]: E[K] }, { -readonly [Q in K]: E[K] }> extends true ? K : never
}[keyof E]

/** Attributes of an element `E`: its writable properties, HTML attributes, and Qat's directives. */
export type ElementAttributes<E extends Element, Events = HTMLElementEventMap> = {
  [K in Exclude<Writable<E>, 'children'> & string]?: E[K] | null
} & EventAttrs<E, Events> & {
    children?: QatNode
    class?: string | null
    for?: string | null
    style?: string | Record<string, string | number | null | undefined> | null
    ref?: E | ((el: E) => void) | null
    key?: unknown
    slot?: string
    'bind:value'?: unknown
    'bind:checked'?: boolean
    'bind:group'?: unknown
    'bind:files'?: FileList | null
    [className: `class:${string}`]: unknown
    [styleProp: `style:${string}`]: string | number | null | undefined
    [transition: `transition:${string}`]: unknown
    [dataOrAria: `${'data' | 'aria'}-${string}`]: unknown
    /** any other HTML attribute */
    [attr: string]: unknown
  }

type HTMLTags = { [K in keyof HTMLElementTagNameMap]: ElementAttributes<HTMLElementTagNameMap[K]> }
type SVGTags = { [K in Exclude<keyof SVGElementTagNameMap, keyof HTMLElementTagNameMap>]: ElementAttributes<SVGElementTagNameMap[K], SVGElementEventMap> }

export namespace JSX {
  type Element = QatNode
  type ElementType = string | ((props: any) => QatNode | QatComponentResult<any, any>)
  interface ElementChildrenAttribute {
    children: {}
  }
  interface IntrinsicAttributes {
    key?: unknown
    slot?: string
  }
  type LibraryManagedAttributes<C, P> = C extends (props: any) => infer R ? Children<P> & Protocol<R> : P
  interface IntrinsicElements extends HTMLTags, SVGTags {
    /** custom elements */
    [tag: `${string}-${string}`]: ElementAttributes<HTMLElement> & Record<string, unknown>
  }
}
