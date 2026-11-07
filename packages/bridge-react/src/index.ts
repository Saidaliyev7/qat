// SPDX-License-Identifier: MIT
/**
 * The shell side of `@qatjs/bridge-react` (main spec §8). `federate()` imports this module for a
 * remote with `framework: 'react'` and calls `define(remote)`: every expose becomes a Custom Element
 * named `<remote>-<expose>` (`widgets` + `./Rating` → `<widgets-rating>`). It imports no React: the
 * remote's module carries its own copy, behind the contract in ./remote.ts.
 *
 * - Props: the expose's declared `props` are properties (any value) and kebab-case attributes
 *   (strings); `.qx` sets properties on custom elements, so `<widgets-rating value={n} />` passes a number.
 * - Events: each declared event is a `CustomEvent` on the element (`detail` = the callback's first
 *   argument), so `on:rate={(e) => …}` works.
 */
import type { Mounted, RemoteModule } from './remote'

interface Expose {
  file: string
  props?: string[]
  events?: string[]
}
interface Remote {
  name: string
  exposes: Record<string, string | Expose>
}

const kebab = (s: string) =>
  s
    .replace(/^\.\//, '')
    .replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
/** the element name of an expose: `widgets` + `./Rating` → `widgets-rating` */
export const tagOf = (remote: string, path: string) => `${remote}-${kebab(path)}`

/** define the remote's exposes as Custom Elements (`load` imports an expose, by its mapped name) */
export function define(remote: Remote, load: (spec: string) => Promise<{ default: RemoteModule }> = (s) => import(/* @vite-ignore */ s)) {
  for (const [path, e] of Object.entries(remote.exposes)) {
    const tag = tagOf(remote.name, path)
    if (customElements.get(tag)) continue
    const { props = [], events = [] } = typeof e === 'string' ? {} : e
    const attrs = new Map(props.map((p) => [kebab(p), p]))
    class ReactElement extends HTMLElement {
      static observedAttributes = [...attrs.keys()]
      _p: Record<string, unknown> = {}
      _m: Mounted | null = null
      _on = false
      constructor() {
        super()
        // properties set before the element was defined
        for (const p of props)
          if (Object.hasOwn(this, p)) {
            const v = (this as any)[p]
            delete (this as any)[p]
            this._p[p] = v
          }
      }
      _set(p: string, v: unknown) {
        this._p[p] = v
        this._m?.update({ ...this._p })
      }
      async connectedCallback() {
        this._on = true
        if (this._m) return
        const mod = (await load(remote.name + path.slice(1))).default
        if (!this._on || this._m) return
        const emit = (type: string, detail: unknown) => this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }))
        this._m = mod.mount(this, { ...this._p }, emit, events)
        this.dispatchEvent(new Event('mount'))
      }
      disconnectedCallback() {
        this._on = false
        // a move (disconnect + connect in one task) keeps the React root
        queueMicrotask(() => !this.isConnected && this._m && (this._m.unmount(), (this._m = null)))
      }
      attributeChangedCallback(name: string, _: string | null, v: string | null) {
        const p = attrs.get(name)!
        const now = this._p[p]
        // (the attribute a template writes beside a number or a boolean it set as the property: not a new value)
        if (now === undefined || typeof now == 'string' || (now === true ? v !== '' : String(now) !== v)) this._set(p, v)
      }
    }
    for (const p of props)
      Object.defineProperty(ReactElement.prototype, p, {
        get(this: ReactElement) {
          return this._p[p]
        },
        set(this: ReactElement, v) {
          this._set(p, v)
        },
      })
    customElements.define(tag, ReactElement)
  }
}
