// SPDX-License-Identifier: MIT
/**
 * `@qatjs/resume/element`: a custom element defined with `{ shadow: true }` whose shadow root the
 * server wrote (Declarative Shadow DOM, attached by the browser's parser) claims it when it upgrades.
 * A resumable build imports it with `@qatjs/core/element`.
 */
import { S, pass } from './claim'

if (S) {
  const define = customElements.define.bind(customElements)
  customElements.define = (tag, C, o) => {
    const cb = C.prototype.connectedCallback
    if (cb)
      C.prototype.connectedCallback = function (this: any) {
        const sr = this.shadowRoot
        if (!sr?.firstChild || sr.q) return cb.call(this)
        sr.q = 1
        pass([...sr.childNodes], 1e9, () => cb.call(this))
      }
    return define(tag, C, o)
  }
}
