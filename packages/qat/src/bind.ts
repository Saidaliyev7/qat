// SPDX-License-Identifier: MIT
// units `attr`, `prop`, `class`, `style`: node binders (compiled from attributes, `class:`, `style:`).
import { R } from './renderer'
import { renderEffect } from './reactive'


/** attribute/text string form: null/undefined/false → null, true → '' */
const str = (v: unknown) => (v == null || v === false ? null : v === true ? '' : '' + v)

/** initial "previous value" of binders: never equal to anything */
const NONE: unknown = {}

// Each binder is one render effect holding the last value; the DOM is written only on change.

/** a binder's value: the getter's result, or the plain value */
const val = (fn: unknown) => (typeof fn == 'function' ? fn() : fn)

/**
 * `fn` is a getter (one render effect holding the last value) or a value that cannot change
 * (written once, no effect). `write` reads `fn` itself, so a binder costs one closure.
 */
function bindValue(fn: unknown, write: (prev: any) => unknown): void {
  typeof fn == 'function' ? renderEffect(write, NONE) : write(NONE)
}

/**
 * Set an attribute reactively. `null`/`undefined`/`false` remove it, `true` sets it empty.
 * @example attr(a, 'href', () => url())
 */
export function attr(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setAttribute(el, name, str(v)), v))
}

/**
 * Set a DOM property reactively.
 * @example prop(input, 'value', () => name())
 */
export function prop(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setProperty(el, name, v), v))
}

/**
 * Toggle one class reactively. Compiled from `class:name={value}` (additions §5.2): a boolean
 * toggles `name`; a string sets the variant class `name-value` (replacing the previous one);
 * `null`/`undefined`/`false`/`''` set none.
 * @example toggleClass(li, 'done', () => todo.done); toggleClass(b, 'size', () => size)
 */
export function toggleClass(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v: any = val(fn)) => {
    v = v ? (typeof v == 'string' ? name + '-' + v : name) : ''
    // (prev[0]: a non-empty class name, not the initial sentinel)
    v !== prev && (prev[0] && R.setClass(el, prev, false), v && R.setClass(el, v as string, true))
    return v
  })
}

/**
 * Set one style property reactively. Compiled from `style:color={c}`.
 * @example style(div, 'color', () => color())
 */
export function style(el: Element, name: string, fn: unknown): void {
  bindValue(fn, (prev, v = val(fn)) => (v !== prev && R.setStyle(el, name, str(v)), v))
}
