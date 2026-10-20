// SPDX-License-Identifier: MIT
// units `events.delegated` and `events.direct`: `on:` handlers.
import { R, handle } from './renderer'

// The delegation table (contextmenu and beforeinput attach directly: D45). A trimmed core gets the
// event types its app delegates (`__QAT_EVENTS__`, e.g. 'click|input'); the full core, this table.
const DELEGATED = __QAT_EVENTS__ ? RegExp(`^(${__QAT_EVENTS__})$`) : /^((dbl)?click|focus(in|out)|input|key(down|up)|(mouse|pointer)(down|move|out|over|up)|touch(end|move|start))$/

/**
 * Attach an event handler. Delegatable events (click, input, keydown, …) use one document listener
 * unless `options` (capture/passive) are given; other events attach directly. Modifiers
 * (`|prevent |stop |self |once`) are compiled into `fn`; `|capture |passive` become `options`.
 * Compiled from `on:click={fn}`.
 * @example on(button, 'click', () => count.update(n => n + 1))
 */
export function on(el: Element, name: string, fn: (e: any) => void, options?: AddEventListenerOptions): void {
  if (__QAT_DELEGATE__ && DELEGATED.test(name) && !options) {
    ;(el as any)['$$' + name] = fn
    R.delegate(name)
  } else
    __QAT_LISTEN__ &&
    R.listen(
      el,
      name,
      // a throw or an async handler's rejection goes to onError, as for delegated events
      function (this: any, e: Event) {
        handle(fn, this, e)
      },
      options,
    )
}
