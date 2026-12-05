/**
 * Qat's JSX types (fix prompt B2). Used by `.qx` shadow files (through `@qatjs/compiler`'s
 * `qx-env.d.ts`) and by `.tsx` files with `"jsxImportSource": "@qatjs/core"`.
 */

/** Anything a component or block may render. A function is reactive content. */
export type QatNode = Node | string | number | bigint | boolean | null | undefined | QatNode[] | (() => QatNode)

/** Emitted events: name → payload (a tuple declares positional arguments; an array, `string[]`, is one value). */
export type QatEvents = Record<string, unknown>

/** Options of `emit(name, payload, options)` (custom elements: `bubbles`). */
export interface EmitOptions {
  bubbles?: boolean
}

/** a tuple's members are the arguments; an array (its length a number, not a literal) is one argument */
type Positional<P> = P extends readonly unknown[] ? (number extends P['length'] ? false : true) : false
type Args<P> = Positional<P> extends true ? Extract<P, readonly unknown[]> : [P] | [P, EmitOptions]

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
  [K in keyof E & string as `on:${K}`]?: (...args: Positional<E[K]> extends true ? Extract<E[K], readonly unknown[]> : [E[K]]) => void
}

/** what `bind:` takes in `.tsx`: the signal itself (`.qx` binds the variable, typed as its value); one that may hold undefined binds an optional prop */
export type Bound<T> = (() => T | undefined) & { set(value: T): void }

/** `bind:x` props for the `update:x` events `E` declares. */
export type BindProps<E> = {
  [K in keyof E & string as K extends `update:${infer N}` ? `bind:${N}` : never]?: E[K] | Bound<E[K]>
}

/**
 * A `.tsx` component's events, declared in its props (a `.qx` component's come from `emits<E>()`):
 * `function Toggle(props: { value?: boolean } & Events<{ 'update:value': boolean }>)`.
 */
export type Events<E> = EventProps<E> & BindProps<E>

/** A `.tsx` component's `ref` prop when it calls `expose(handle)`. */
export type Ref<H> = H | ((handle: H) => void) | null | undefined

/** Zero-argument `children` getters accept JSX content; render props keep their function type. */
type Children<P> = 'children' extends keyof P
  ? Omit<P, 'children'> & { children?: P['children'] extends ((...a: infer A) => any) | undefined ? (A extends [] ? QatNode : P['children']) : P['children'] }
  : P

/** names `x` with an `update:x` event: `bind:x` supplies them, so the plain prop becomes optional */
type BoundKeys<E> = {
  [K in keyof E & string]: K extends `update:${infer N}` ? N : never
}[keyof E & string]
type Bindable<P, R> = R extends QatComponentResult<any, infer E>
  ? [BoundKeys<E> & keyof P] extends [never] ? P : Omit<P, BoundKeys<E>> & Partial<Pick<P, BoundKeys<E> & keyof P>>
  : P

type Protocol<R> = R extends QatComponentResult<infer H, infer E> ? EventProps<E> & BindProps<E> & ([H] extends [never] ? {} : { ref?: H | ((handle: H) => void) | null }) : {}

/** Event handler with `currentTarget` typed as the element (also for delegated events). */
// (a method's parameter is bivariant, as React's EventHandler: a handler typed for its own event — a
// narrower `target`, from migrated code — is accepted, as it is in React)
// `(e, el, value)` (9b B3): the element as the compiler bound it, and for input/change the field's
// value (`.qx` types it exactly from a literal `type`; here it is what the element can give)
type Handler<E extends Element, Ev, V = undefined> = { bivarianceHack(event: Ev & { currentTarget: E }, el: E, value: V): void }['bivarianceHack']
/** what an input/change handler's `value` is for the element */
export type FieldValue<E> = E extends HTMLInputElement ? string | number | boolean | FileList | null : E extends HTMLSelectElement ? string | string[] : E extends HTMLTextAreaElement ? string : undefined
type ValueFor<E, K> = K extends 'input' | 'change' ? FieldValue<E> : undefined

type EventAttrs<E extends Element, Map> = { [K in keyof Map & string as `on:${K}`]?: Handler<E, Map[K], ValueFor<E, K>> }

/** `on:drag`'s one stream (9b B3): offsets from where the drag started */
export interface Drag {
  dx: number
  dy: number
  phase: 'start' | 'move' | 'end'
  event: PointerEvent
}
/**
 * The gestures (9b B3). `.qx` writes a swipe's direction after a colon (`on:swipe:left`), `.tsx`
 * after a dash (`on:swipe-left`): a TSX name has one colon. `on:drag` is the gesture; HTML's own
 * drag-and-drop `drag` event is React's `onDrag` (or `on:dragstart`, `on:dragover`, …).
 */
type GestureAttrs<E extends Element> = {
  'on:outside'?: Handler<E, PointerEvent>
  'on:escape'?: Handler<E, KeyboardEvent>
  'on:enter'?: Handler<E, KeyboardEvent>
  'on:long'?: Handler<E, PointerEvent>
  'on:doubletap'?: Handler<E, PointerEvent>
  'on:swipe-left'?: Handler<E, PointerEvent>
  'on:swipe-right'?: Handler<E, PointerEvent>
  'on:swipe-up'?: Handler<E, PointerEvent>
  'on:swipe-down'?: Handler<E, PointerEvent>
  'on:drag'?: (drag: Drag, el: E) => void
}
/** React's event names on an element, compiled to `on:` (no modifiers): `onClick` is `on:click` */
interface ReactEventNames {
  onCopy: 'copy'; onCut: 'cut'; onPaste: 'paste'; onCompositionEnd: 'compositionend'; onCompositionStart: 'compositionstart'; onCompositionUpdate: 'compositionupdate'
  onFocus: 'focus'; onBlur: 'blur'; onChange: 'change'; onBeforeInput: 'beforeinput'; onInput: 'input'; onReset: 'reset'
  onSubmit: 'submit'; onInvalid: 'invalid'; onLoad: 'load'; onError: 'error'; onKeyDown: 'keydown'; onKeyPress: 'keypress'
  onKeyUp: 'keyup'; onAbort: 'abort'; onCanPlay: 'canplay'; onCanPlayThrough: 'canplaythrough'; onDurationChange: 'durationchange'; onEmptied: 'emptied'
  onEnded: 'ended'; onLoadedData: 'loadeddata'; onLoadedMetadata: 'loadedmetadata'; onLoadStart: 'loadstart'; onPause: 'pause'; onPlay: 'play'
  onPlaying: 'playing'; onProgress: 'progress'; onRateChange: 'ratechange'; onSeeked: 'seeked'; onSeeking: 'seeking'; onStalled: 'stalled'
  onSuspend: 'suspend'; onTimeUpdate: 'timeupdate'; onVolumeChange: 'volumechange'; onWaiting: 'waiting'; onAuxClick: 'auxclick'; onClick: 'click'
  onContextMenu: 'contextmenu'; onDoubleClick: 'dblclick'; onDrag: 'drag'; onDragEnd: 'dragend'; onDragEnter: 'dragenter'; onDragExit: 'dragexit'
  onDragLeave: 'dragleave'; onDragOver: 'dragover'; onDragStart: 'dragstart'; onDrop: 'drop'; onMouseDown: 'mousedown'; onMouseEnter: 'mouseenter'
  onMouseLeave: 'mouseleave'; onMouseMove: 'mousemove'; onMouseOut: 'mouseout'; onMouseOver: 'mouseover'; onMouseUp: 'mouseup'; onSelect: 'select'
  onTouchCancel: 'touchcancel'; onTouchEnd: 'touchend'; onTouchMove: 'touchmove'; onTouchStart: 'touchstart'; onPointerDown: 'pointerdown'; onPointerMove: 'pointermove'
  onPointerUp: 'pointerup'; onPointerCancel: 'pointercancel'; onPointerEnter: 'pointerenter'; onPointerLeave: 'pointerleave'; onPointerOver: 'pointerover'; onPointerOut: 'pointerout'
  onGotPointerCapture: 'gotpointercapture'; onLostPointerCapture: 'lostpointercapture'; onScroll: 'scroll'; onWheel: 'wheel'; onAnimationStart: 'animationstart'; onAnimationEnd: 'animationend'
  onAnimationIteration: 'animationiteration'; onTransitionEnd: 'transitionend'; onToggle: 'toggle'
}
type ReactAttrs<E extends Element, Map> = { [K in keyof ReactEventNames]?: ReactEventNames[K] extends keyof Map ? Handler<E, Map[ReactEventNames[K]], ValueFor<E, ReactEventNames[K]>> : never }
/** `on:*={props}` (`.tsx`: `on:_`): the handlers a component received, forwarded to the element */
/** `on:*={props}`: the element's events, typed; the props object brings the rest (so it is never a weak type) */
type Forwarded<E extends Element, Map> = { [K in keyof Map & string as `on:${K}`]?: Handler<E, Map[K]> } & { [key: string]: unknown }

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false
/** settable, non-function properties of `E` (readonly ones like `children: HTMLCollection` are left out) */
type Writable<E> = {
  [K in keyof E]-?: E[K] extends (...a: any[]) => any ? never : Equal<{ [Q in K]: E[K] }, { -readonly [Q in K]: E[K] }> extends true ? K : never
}[keyof E]

/** HTML attribute names that are not (spelled as) DOM properties, e.g. `colspan`, `tabindex`, `readonly` */
type HTMLAttributeName =
  | 'accept' | 'action' | 'allow' | 'alt' | 'async' | 'autocapitalize' | 'autocomplete'
  | 'autofocus' | 'autoplay' | 'capture' | 'charset' | 'checked' | 'cite' | 'cols' | 'colspan'
  | 'content' | 'contenteditable' | 'controls' | 'controlslist' | 'coords' | 'crossorigin' | 'data'
  | 'datetime' | 'decoding' | 'default' | 'defer' | 'dir' | 'dirname' | 'disabled'
  | 'disablepictureinpicture' | 'disableremoteplayback' | 'download' | 'draggable' | 'enctype'
  | 'enterkeyhint' | 'fetchpriority' | 'form' | 'formaction' | 'formenctype' | 'formmethod'
  | 'formnovalidate' | 'formtarget' | 'headers' | 'height' | 'hidden' | 'high' | 'href'
  | 'hreflang' | 'id' | 'inert' | 'inputmode' | 'integrity' | 'is' | 'itemid' | 'itemprop'
  | 'itemref' | 'itemscope' | 'itemtype' | 'kind' | 'label' | 'lang' | 'list' | 'loading' | 'loop'
  | 'low' | 'max' | 'maxlength' | 'media' | 'method' | 'min' | 'minlength' | 'multiple' | 'muted'
  | 'name' | 'nomodule' | 'nonce' | 'novalidate' | 'open' | 'optimum' | 'part' | 'pattern' | 'ping'
  | 'placeholder' | 'playsinline' | 'popover' | 'popovertarget' | 'popovertargetaction' | 'poster'
  | 'preload' | 'readonly' | 'referrerpolicy' | 'rel' | 'required' | 'reversed' | 'role' | 'rows'
  | 'rowspan' | 'sandbox' | 'scope' | 'selected' | 'shadowrootmode' | 'shape' | 'size' | 'sizes'
  | 'span' | 'spellcheck' | 'src' | 'srcdoc' | 'srclang' | 'srcset' | 'start' | 'step' | 'summary'
  | 'tabindex' | 'target' | 'title' | 'translate' | 'type' | 'usemap' | 'value' | 'width' | 'wrap'

/** SVG attribute names (SVG DOM properties are read-only `SVGAnimated*` objects) */
type SVGAttributeName =
  | 'accumulate' | 'additive' | 'attributeName' | 'azimuth' | 'baseFrequency' | 'begin' | 'by'
  | 'calcMode' | 'clipPathUnits' | 'color' | 'cursor' | 'cx' | 'cy' | 'd' | 'diffuseConstant'
  | 'direction' | 'display' | 'divisor' | 'dur' | 'dx' | 'dy' | 'edgeMode' | 'elevation' | 'end'
  | 'exponent' | 'fill' | 'filter' | 'filterUnits' | 'focusable' | 'fr' | 'from' | 'fx' | 'fy'
  | 'gradientTransform' | 'gradientUnits' | 'height' | 'href' | 'id' | 'in' | 'in2' | 'intercept'
  | 'k' | 'k1' | 'k2' | 'k3' | 'k4' | 'kernelMatrix' | 'kernelUnitLength' | 'keyPoints'
  | 'keySplines' | 'keyTimes' | 'lang' | 'lengthAdjust' | 'limitingConeAngle' | 'markerHeight'
  | 'markerUnits' | 'markerWidth' | 'mask' | 'maskContentUnits' | 'maskUnits' | 'method' | 'mode'
  | 'numOctaves' | 'offset' | 'opacity' | 'operator' | 'order' | 'orient' | 'overflow' | 'path'
  | 'pathLength' | 'patternContentUnits' | 'patternTransform' | 'patternUnits' | 'points'
  | 'pointsAtX' | 'pointsAtY' | 'pointsAtZ' | 'preserveAlpha' | 'preserveAspectRatio'
  | 'primitiveUnits' | 'r' | 'radius' | 'refX' | 'refY' | 'repeatCount' | 'repeatDur' | 'restart'
  | 'result' | 'role' | 'rotate' | 'rx' | 'ry' | 'scale' | 'seed' | 'spacing' | 'specularConstant'
  | 'specularExponent' | 'spreadMethod' | 'startOffset' | 'stdDeviation' | 'stitchTiles' | 'stroke'
  | 'surfaceScale' | 'systemLanguage' | 'tabindex' | 'tableValues' | 'target' | 'targetX'
  | 'targetY' | 'textLength' | 'to' | 'transform' | 'type' | 'values' | 'version' | 'viewBox'
  | 'visibility' | 'width' | 'x' | 'x1' | 'x2' | 'xChannelSelector' | 'xmlns' | 'y' | 'y1' | 'y2'
  | 'yChannelSelector' | 'z' | 'zoomAndPan'

type AttributeValue = string | number | boolean | null | undefined

/**
 * Enumerated attributes whose DOM property is a boolean: the attribute takes its keywords
 * (`spellcheck="false"`). A boolean `false` would remove the attribute, which leaves the default on.
 */
interface EnumeratedValues {
  spellcheck: 'true' | 'false'
  draggable: 'true' | 'false'
  translate: 'yes' | 'no'
}

/** keys Qat types itself */
type Own = 'children' | 'class' | 'for' | 'style' | 'ref' | 'key' | 'slot'

/**
 * Attributes of an element `E`: its writable properties, its HTML/SVG attributes, and Qat's
 * directives (string properties also take numbers: the DOM converts them). There is deliberately no `[attr: string]` catch-all: it would turn off contextual
 * typing of `on:` handlers, and an unknown attribute is usually a typo. Names with a `-` (`data-*`,
 * `aria-*`, `stroke-width`) are always accepted.
 */
export type ElementAttributes<E extends Element, Events = HTMLElementEventMap, Names extends string = HTMLAttributeName> = Flat<{
  [K in Exclude<Writable<E>, Own> & string]?: (string extends E[K] ? E[K] | number : E[K]) | (K extends keyof EnumeratedValues ? EnumeratedValues[K] : never) | null
} & {
  [K in Exclude<Names, Writable<E> | Own>]?: AttributeValue
} & EventAttrs<E, Omit<Events, 'drag'>> & GestureAttrs<E> & ReactAttrs<E, Events> & {
    'on:_'?: Forwarded<E, Events>
    children?: QatNode
    class?: string | null
    for?: string | null
    style?: string | Record<string, string | number | null | undefined> | null
    ref?: E | ((el: E) => void) | null
    key?: unknown
    slot?: string
    'bind:value'?: unknown
    'bind:checked'?: boolean | Bound<boolean>
    'bind:group'?: unknown
    'bind:files'?: FileList | null | Bound<FileList | null>
    [className: `class:${string}`]: unknown
    [styleProp: `style:${string}`]: string | number | null | undefined
    [transition: `transition:${string}`]: unknown
  }>
/**
 * One object type per tag instead of an intersection of four: TypeScript checks each JSX element's
 * attributes against it once (Phase 5 scale test: ~17% of `qatjs check` on a JSX-heavy app).
 */
type Flat<T> = { [K in keyof T]: T[K] }

declare global {
  /**
   * The app's internal links, declared by the generated `routes.d.ts` (typed routes, main spec §7):
   * `interface QatRoutes { href: '/' | `/users/${string}` }`. Without it any string is accepted.
   */
  interface QatRoutes {}
  /**
   * A shell's federated remotes' elements, declared by the generated `remotes.d.ts` (`qatjs check`,
   * Phase 10 B3) from each remote's custom-elements.json:
   * `interface QatRemoteElements { 'vuewidgets-stars': RemoteElement<{ value: number }, { rate: number }> }`.
   * A prop or an event the remote does not declare is then a type error.
   */
  interface QatRemoteElements {}
}
/** a remote's element: its props (set as properties), `on:x` for each event (the value is the CustomEvent's detail), an element's attributes */
export type RemoteElement<P, E> = Flat<Omit<ElementAttributes<HTMLElement>, keyof P | `on:${keyof E & string}`> & { [K in keyof P]?: P[K] } & { [K in keyof E as `on:${K & string}`]?: (e: CustomEvent<E[K]>) => void }>
/**
 * What `<a href>` takes: a route of the app; an external, hash or query URL; a relative link
 * (`./x`, `../x`); a file (`/report.pdf`: a path with an extension). `qatjs check` and the editor
 * also let through a link the router leaves to the browser — one with `data-no-router`,
 * `download` or `target` — and a string that is not a literal (`href={item.url}`); for `tsc`
 * alone, write those `href={url as QatHref}`.
 */
export type QatHref = QatRoutes extends { href: infer H } ? H | `${string}:${string}` | `#${string}` | `?${string}` | `//${string}` | `./${string}` | `../${string}` | `/${string}.${string}` : string

type HTMLTags = { [K in keyof HTMLElementTagNameMap]: ElementAttributes<HTMLElementTagNameMap[K]> & (K extends 'a' ? { href?: QatHref | null } : {}) }
type SVGTags = { [K in Exclude<keyof SVGElementTagNameMap, keyof HTMLElementTagNameMap>]: ElementAttributes<SVGElementTagNameMap[K], SVGElementEventMap, SVGAttributeName> }

// ---------------------------------------------------------------- bridged components (Phase 10 B1)
// A Vue or an Angular component used as a tag (the compiler wraps it with its bridge): its props from
// its own types — Vue's `$props`, an Angular class's input, model and output fields — as a Qat
// component's: inputs, `on:x` for its events, `bind:x` for a two-way one; and the host's attributes.

/** a Vue 3 component: a constructor whose instances have `$props` */
type VueLike = abstract new (...args: any) => { $props: any }
/** an Angular component: a class (its fields are its inputs, models and outputs) */
type ClassLike = abstract new (...args: any) => object
/** `model-value` → `modelValue` (Vue declares an event either way) */
type Camel<S extends string> = S extends `${infer A}-${infer B}` ? `${A}${Capitalize<Camel<B>>}` : S
type Param<F> = F extends (value: infer V, ...rest: any) => any ? V : F extends readonly ((value: infer V, ...rest: any) => any)[] ? V : unknown
/** what a bridged component's host takes beyond its props */
type HostAttrs = { class?: string | null; style?: string | null; id?: string; role?: string; slot?: string; key?: unknown; children?: QatNode; [attr: `${string}-${string}`]: unknown }
type BridgedProps<In, Ev> = In & EventProps<Ev> & BindProps<Ev> & HostAttrs
type VueProps<C> = C extends abstract new (...args: any) => { $props: infer P }
  ? BridgedProps<
      { [K in keyof P as K extends `on${string}` ? never : K]?: P[K] },
      { [K in keyof P as K extends `onUpdate:${infer M}` ? `update:${Camel<M>}` : K extends `on${infer E}` ? Uncapitalize<Camel<E>> : never]: Param<NonNullable<P[K]>> }
    >
  : never
type AngularProps<C> = C extends abstract new (...args: any) => infer I
  ? BridgedProps<
      { [K in keyof I as I[K] extends { emit(value: any): any } ? never : I[K] extends () => any ? K : never]?: I[K] extends () => infer T ? T : never } & (I extends { writeValue(value: infer V): any } ? { value?: V } : {}),
      { [K in keyof I as I[K] extends { emit(value: any): any } ? K : never]: I[K] extends { emit(value: infer T): any } ? T : never } & {
        [K in keyof I as I[K] extends { set(value: any): any; subscribe(fn: any): any } ? `update:${K & string}` : never]: I[K] extends () => infer T ? T : never
      } & (I extends { writeValue(value: infer V): any } ? { 'update:value': V } : {})
    >
  : never

export namespace JSX {
  type Element = QatNode
  type ElementType = string | ((props: any) => QatNode | QatComponentResult<any, any>) | VueLike | ClassLike
  interface ElementChildrenAttribute {
    children: {}
  }
  interface IntrinsicAttributes {
    key?: unknown
    slot?: string
  }
  type LibraryManagedAttributes<C, P> = C extends (props: any) => infer R ? Children<Bindable<P, R>> & Protocol<R> : C extends VueLike ? VueProps<C> : C extends ClassLike ? AngularProps<C> : P
  interface IntrinsicElements extends HTMLTags, SVGTags, QatRemoteElements {
    /** custom elements */
    [tag: `${string}-${string}`]: ElementAttributes<HTMLElement> & Record<string, unknown>
  }
}
