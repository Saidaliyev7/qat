// SPDX-License-Identifier: MIT
import { type Content, render } from './dom'
import { type Signal, component, signal } from './reactive'

export interface DefineOptions {
  /** Render into an open shadow root instead of light DOM. */
  shadow?: boolean
  /** Prop names exposed as properties and (kebab-cased) observed attributes. Defaults to `Comp.props`. */
  props?: string[]
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

/**
 * Register a component as a Custom Element.
 * - Props ↔ properties and kebab-case attributes (`Comp.props`, set by the compiler, or `opts.props`).
 * - Events (fix prompt A2): `emit('name', …)` dispatches `CustomEvent('name', { detail, composed: true })`,
 *   non-bubbling unless emitted with `{ bubbles: true }`.
 * - `expose({…})` (A7): exposed members become methods/getters of the element.
 * - Light DOM (A1): the element's initial children become `children`, those with `slot="x"` become
 *   `slots.x` (projected once, not reactive). With `shadow: true`, use native `<slot>`.
 * @example define('user-card', UserCard)  // <user-card name="Ada">
 */
export function define(tag: string, Comp: ((props: any) => unknown) & { props?: string[] }, opts: DefineOptions = {}) {
  const names = opts.props || Comp.props || []
  const attrs = new Map(names.map((n) => [kebab(n), n]))
  class QatElement extends HTMLElement {
    static observedAttributes = [...attrs.keys()]
    _s: Record<string, Signal<unknown>> = {}
    declare _d?: (() => void) | null
    /** its light-DOM children by slot: still its own when it is put back (what it holds then is added) */
    declare _p?: Record<string, Node[]>
    constructor() {
      super()
      // properties set before the element was upgraded
      for (const n of names)
        if (Object.hasOwn(this, n)) {
          const v = (this as any)[n]
          delete (this as any)[n]
          ;(this as any)[n] = v
        }
    }
    _sig(n: string) {
      return (this._s[n] ||= signal<unknown>(undefined))
    }
    connectedCallback() {
      if (this._d) return
      const host = opts.shadow ? this.shadowRoot || this.attachShadow({ mode: 'open' }) : this
      const el = this
      // light DOM: project the initial children once — by `slot`, default children under ''
      const parts = (this._p ||= {})
      if (!opts.shadow) {
        for (const c of [...el.childNodes]) {
          const s = (c as Element).getAttribute?.('slot') || ''
          s && (c as Element).removeAttribute('slot')
          ;(parts[s] ||= []).push(c)
        }
        el.replaceChildren()
      }
      const props = new Proxy({} as Record<string, unknown>, {
        get: (_, k) =>
          typeof k !== 'string'
            ? undefined
            : k === 'children'
              ? parts[''] && (() => parts[''])
              : k === 'slots'
                ? new Proxy(parts, { get: (p, s: string) => p[s] && (() => p[s]) })
                : // expose({…}): its members (methods, getters) become the element's
                  k === 'ref'
                  ? (exposed: object) => Object.defineProperties(el, Object.getOwnPropertyDescriptors(exposed))
                  : k.startsWith('on:')
                    ? function (this: { bubbles?: boolean } | undefined, ...args: unknown[]) {
                        el.dispatchEvent(new CustomEvent(k.slice(3), { detail: args.length > 1 ? args : args[0], bubbles: !!this?.bubbles, composed: true }))
                      }
                    : this._sig(k)(),
      })
      this._d = render(() => component(Comp, props) as Content, host)
    }
    disconnectedCallback() {
      queueMicrotask(() => {
        if (!this.isConnected && this._d) this._d(), (this._d = null)
      })
    }
    attributeChangedCallback(name: string, _: string | null, v: string | null) {
      this._sig(attrs.get(name)!).set(v)
    }
  }
  for (const n of names)
    Object.defineProperty(QatElement.prototype, n, {
      get(this: QatElement) {
        return this._sig(n)()
      },
      set(this: QatElement, v) {
        this._sig(n).set(v)
      },
    })
  customElements.define(tag, QatElement)
  return QatElement
}
