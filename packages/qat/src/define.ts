import { type Signal, component, signal } from './reactive'
import { type Content, render } from './dom'

export interface DefineOptions {
  /** Render into an open shadow root instead of light DOM. */
  shadow?: boolean
  /** Prop names exposed as properties and (kebab-cased) observed attributes. Defaults to `Comp.props`. */
  props?: string[]
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

/**
 * Register a component as a Custom Element. Props map to properties and attributes; calling a
 * prop named `onX(detail)` dispatches a bubbling, composed `CustomEvent('x', { detail })`.
 * In light DOM the element's initial children are passed as `props.children`.
 * @example define('user-card', UserCard, { props: ['name'] })  // <user-card name="Ada">
 */
export function define(tag: string, Comp: ((props: any) => unknown) & { props?: string[] }, opts: DefineOptions = {}) {
  const names = opts.props || Comp.props || []
  const attrs = new Map(names.map((n) => [kebab(n), n]))
  class QatElement extends HTMLElement {
    static observedAttributes = [...attrs.keys()]
    _s: Record<string, Signal<unknown>> = {}
    _d: (() => void) | null = null
    constructor() {
      super()
      for (const n of names)
        if (Object.prototype.hasOwnProperty.call(this, n)) {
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
      const children = opts.shadow ? undefined : [...this.childNodes]
      if (children) this.replaceChildren()
      const props = new Proxy({} as Record<string, unknown>, {
        get: (_, k) => {
          if (typeof k !== 'string') return
          if (k === 'children') return children
          if (/^on[A-Z]/.test(k) && !(k in this._s))
            return (detail: unknown) =>
              this.dispatchEvent(new CustomEvent(k[2].toLowerCase() + k.slice(3), { detail, bubbles: true, composed: true }))
          return this._sig(k)()
        },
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
