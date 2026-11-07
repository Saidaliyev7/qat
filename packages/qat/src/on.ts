// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/events` (Phase 9b B3, additions §6.4 "Event layer"): what the parameterized modifiers, the
 * gestures and events as signals compile to. Native events pass through unchanged; each helper is
 * imported only where the compiler emits it, and nothing of this is in the core. What the compiler
 * can say from literals it says inline (D237): a `|key:` combination, `on:escape` and `on:enter`
 * are a keydown test, `on:swipe:*` and `on:doubletap` a test over `pointer`.
 *
 *   on:input|debounce:300={f}        on(el, 'input', debounce(f, 300))
 *   on:scroll|throttle:100={f}       on(el, 'scroll', debounce(f, 100, 1))
 *   on:long={f}  on:long|long:800    long(el, f, 500)
 *   on:outside={f}                   outside(el, f)
 *   on:drag={f}                      drag(el, f)          f({ dx, dy, phase, event })
 *   on:swipe:left={f}                pointer(el, (p, e, x, y) => p == 2 && x < -30 && x * x > y * y && f(e))
 *   let y = on:scroll(window, map)   const y = listen(window, 'scroll', map)
 */
import { onCleanup, signal, type Signal } from '@qatjs/core'

type F = (e: any) => void

/** a listener that goes with the owner */
const L = (t: EventTarget, n: string, h: F, capture?: boolean) => (t.addEventListener(n, h, capture), onCleanup(() => t.removeEventListener(n, h, capture)))

/**
 * One pointer gesture on `el`: `g(phase, event, dx, dy)` — 0 down, 1 move (while down), 2 up,
 * 3 cancel — with the offsets from where it went down. The gestures are built on it.
 * @example pointer(el, (phase, e, dx) => phase == 2 && dx > 30 && next())
 */
export function pointer(el: Element, g: (phase: number, e: PointerEvent, dx: number, dy: number) => unknown): void {
  let x: number
  let y: number
  let down: unknown
  ;['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].map((n, p) =>
    L(el, n, (e: PointerEvent) => (p ? down : ((x = e.x), (y = e.y), (down = 1))) && ((down = p < 2), g(p, e, e.x - x, e.y - y))),
  )
}

/**
 * One call `ms` after the last event (`|debounce:300`); with `lead`, at most one per `ms`, the
 * first at once and the last one kept (`|throttle:100`, compiled to `debounce(f, 100, 1)`), as
 * `watch(x, fn, { throttle })` counts it. The pending call is dropped on dispose; when it runs, the
 * event's `currentTarget` is still the element.
 * @example on:input|debounce:300={(e) => (query = e.currentTarget.value)}
 */
export function debounce(f: F, ms: number, lead?: 1): F {
  let t: any
  let last = 0
  onCleanup(() => clearTimeout(t))
  return (e) => {
    const at = e.currentTarget
    const wait = lead ? ms + last - Date.now() : ms
    const go = () => ((last = Date.now()), f(e))
    clearTimeout(t)
    // (later, the event's currentTarget is what it was now: the dispatch that set it is over)
    wait > 0 ? (t = setTimeout(() => (Object.defineProperty(e, 'currentTarget', { value: at }), go()), wait)) : go()
  }
}

/**
 * The pointer held on `el` for `ms` (`on:long`, 500 ms; `on:long|long:800`); moving does not end it.
 * @example <li on:long={() => (menu = true)}>
 */
export function long(el: Element, f: F, ms: number): void {
  let t: any
  onCleanup(() => clearTimeout(t))
  pointer(el, (p, e) => p == 1 || (clearTimeout(t), p || (t = setTimeout(f, ms, e))))
}

/**
 * A pointerdown outside `el` (dropdowns, dialogs); the document listener goes with the owner.
 * @example <div class="menu" on:outside={() => (open = false)}>
 */
export const outside = (el: Element, f: F): void => L(document, 'pointerdown', (e) => el.contains(e.target) || f(e), true)

/**
 * One stream for a drag on `el`: `{ dx, dy, phase: 'start' | 'move' | 'end', event }`, offsets from
 * where it started; the pointer is captured, so the drag goes on outside `el` (a cancel ends it).
 * @example <div on:drag={(d) => d.phase == 'move' && (x = d.dx)}>
 */
export const drag = (el: Element, f: F): void =>
  pointer(el, (p, event, dx, dy) => (p || el.setPointerCapture(event.pointerId), f({ dx, dy, phase: p ? (p > 1 ? 'end' : 'move') : 'start', event })))

/**
 * An event as a signal: `map(event)` on each `name` on `target`, `undefined` until the first one;
 * the listener goes with the owner. `into` is another such signal to write (one signal, two events:
 * `on:online(window, () => true, on:offline(window, () => false))`); `wrap` is the modifiers.
 * @example let pos = on:pointermove(window, (e) => [e.x, e.y])
 */
export function listen<T>(target: EventTarget, name: string, map: (e: any) => T, into: Signal<T | undefined> = (signal as () => Signal<T | undefined>)(), wrap?: (h: F) => F): Signal<T | undefined> {
  const h: F = (e) => into.set(map(e))
  L(target, name, wrap ? wrap(h) : h)
  return into
}
