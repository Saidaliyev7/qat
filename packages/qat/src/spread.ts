// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/spread` (D344): props spread onto an element — `<button {...rest}>`, the wrapper
 * components of a design system. Imported only where the compiler emits it; nothing of it is in
 * the core. Each key is the binding it would be if it were written out:
 *
 *   on:click / onClick     a listener (the handler read when the event comes: it may change)
 *   class, style           the class attribute; a style text or object
 *   ref                    called with the element
 *   children               the element's content, when the markup gave it none
 *   value, checked, …      properties
 *   anything else          an attribute (a boolean of `aria-pressed`, `draggable`, … as its word)
 *
 * The keys are those the object has when the element is made; their values stay live.
 */
import { attr, flag, insert, on, prop, untrack } from '@qatjs/core'

type Props = Record<string, any>

const PROPS = /^(value|checked|selected|muted|indeterminate|innerHTML|textContent)$/
const FLAG = /^(allowfullscreen|async|autofocus|autoplay|controls|default|defer|disabled|formnovalidate|hidden|inert|ismap|itemscope|loop|multiple|nomodule|novalidate|open|playsinline|readonly|required|reversed)$/
const WORDED = /^(aria-(atomic|busy|checked|current|disabled|expanded|grabbed|haspopup|hidden|invalid|modal|multiline|multiselectable|pressed|readonly|required|selected)|draggable|spellcheck|contenteditable)$/
const css = (s: unknown) =>
  s && typeof s == 'object'
    ? Object.entries(s)
        .map(([k, v]) => (k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())) + ': ' + v)
        .join('; ')
    : (s ?? '')

/**
 * Bind every key of `props` to `el`, except those in `skip` (the attributes written after the
 * spread, which win). Compiled from `<div {...props}>`.
 * @example spread(button, () => rest, ['type'])
 */
export function spread(el: Element, props: Props | (() => Props | null | undefined), skip: string[] = []): void {
  const all = () => (typeof props == 'function' ? props() : props) || {}
  for (const k of untrack(() => Object.keys(all()))) {
    if (skip.includes(k) || k == 'key') continue
    const v = () => all()[k]
    const event = /^on:(.+)$/.exec(k)?.[1] ?? /^on([A-Z].*)$/.exec(k)?.[1].toLowerCase()
    if (event) on(el, event, (e) => untrack(v)?.(e))
    else if (k == 'ref') untrack(v)?.(el)
    else if (k == 'children') el.firstChild || insert(el, v)
    else if (k == 'class' || k == 'className') attr(el, 'class', v)
    else if (k == 'style') prop((el as HTMLElement).style as unknown as Element, 'cssText', () => css(v()))
    else if (PROPS.test(k)) prop(el, k, v)
    // (there or not: 0 and '' are "not", as where the attribute is written out, D355)
    else if (FLAG.test(k)) flag(el, k, v)
    else
      attr(el, k, () => {
        const x = v()
        return typeof x == 'boolean' && WORDED.test(k) ? '' + x : x
      })
  }
}
