// SPDX-License-Identifier: MIT
// The in-page drawer: what `qat dev --devtools` serves at /@qat/devtools.js (and `qat compress
// --devtools` copies into dist/). The agent first (it must wrap the platform before the app's
// modules run), then a toggle and a drawer at the bottom of the page holding the panel. The panel
// and the graph load when the drawer opens, never before (D198).
import './agent.js'
import { pageBridge } from './bridge.js'

const G = /** @type {any} */ (globalThis)
const KEY = 'qat:devtools'
// (the dev server serves the drawer at /@qat/devtools/; a build at <base>assets/qat-devtools/)
const BASE = new URL(import.meta.url).pathname.startsWith('/@qat/') ? '/' : new URL('../../', import.meta.url).pathname

/** the drawer's element: one per page, its own shadow root (the app's styles never reach it) */
class Drawer extends HTMLElement {
  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>
      :host { all: initial; position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483645; font: 12px ui-monospace, monospace; }
      .bar { position: fixed; right: 8px; bottom: 8px; }
      .bar button { all: unset; font: 12px ui-monospace, monospace; cursor: pointer; background: #1b1b1f; color: #7aa2f7; border: 1px solid #333; border-radius: 4px; padding: 3px 8px; }
      .drawer { display: none; height: 42vh; border-top: 2px solid #7aa2f7; background: #1b1b1f; resize: vertical; overflow: hidden; }
      :host([open]) .drawer { display: block; }
      :host([open]) .bar { bottom: calc(42vh + 10px); }
      .hl { position: fixed; pointer-events: none; outline: 2px solid #7aa2f7; background: rgba(122,162,247,.15); z-index: 2147483646; display: none; }
      .shield { position: fixed; inset: 0; z-index: 2147483646; cursor: crosshair; display: none; }
    </style><div class="bar"><button part="toggle" data-action="toggle" title="Qat devtools (Alt+Shift+D)">qat devtools</button></div><div class="hl"></div><div class="shield"></div><div class="drawer" part="drawer"></div>`
    /** @type {any} */ this.panel = null
    root.querySelector('button')?.addEventListener('click', () => this.toggle())
  }
  get drawer() {
    return /** @type {HTMLElement} */ (this.shadowRoot?.querySelector('.drawer'))
  }
  async open() {
    this.setAttribute('open', '')
    remember(true)
    if (this.panel) return this.panel.refresh()
    // (the panel's code and the graph load now)
    const { mountPanel } = await import('./panel.js')
    this.panel = mountPanel(this.drawer, pageBridge(G.__qat_devtools_agent, { pick: () => this.pick(), base: BASE }))
    this.dispatchEvent(new CustomEvent('qat-devtools-open'))
  }
  close() {
    this.removeAttribute('open')
    remember(false)
  }
  toggle() {
    this.hasAttribute('open') ? this.close() : this.open()
  }
  /** pick an element: a shield over the page takes the click (a disabled button takes none), the element under it is the one */
  pick() {
    const root = /** @type {ShadowRoot} */ (this.shadowRoot)
    const shield = /** @type {HTMLElement} */ (root.querySelector('.shield'))
    const hl = /** @type {HTMLElement} */ (root.querySelector('.hl'))
    const under = (/** @type {MouseEvent} */ e) => {
      shield.style.display = 'none'
      const el = document.elementFromPoint(e.clientX, e.clientY)
      shield.style.display = 'block'
      return el && el !== this ? el : null
    }
    return new Promise((resolve) => {
      shield.style.display = 'block'
      const move = (/** @type {MouseEvent} */ e) => {
        const el = under(e)
        const r = el?.getBoundingClientRect()
        if (!r) return void (hl.style.display = 'none')
        Object.assign(hl.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' })
      }
      const click = (/** @type {MouseEvent} */ e) => {
        e.preventDefault()
        e.stopPropagation()
        const el = under(e)
        shield.style.display = hl.style.display = 'none'
        shield.removeEventListener('mousemove', move)
        resolve(el)
      }
      shield.addEventListener('mousemove', move)
      shield.addEventListener('click', click, { once: true })
    })
  }
}

const remember = (/** @type {boolean} */ open) => {
  try {
    sessionStorage.setItem(KEY, open ? 'open' : 'closed')
  } catch {}
}

if (!customElements.get('qat-devtools')) customElements.define('qat-devtools', Drawer)

function start() {
  if (document.querySelector('qat-devtools')) return
  const d = /** @type {Drawer} */ (document.createElement('qat-devtools'))
  d.setAttribute('aria-label', 'Qat devtools')
  document.body.append(d)
  /** @type {string | null} */ let saved = null
  try {
    saved = sessionStorage.getItem(KEY)
  } catch {}
  // (`qat dev --devtools` opens it; closing it is remembered for the tab)
  if (saved !== 'closed') d.open()
  addEventListener('keydown', (e) => e.altKey && e.shiftKey && e.code === 'KeyD' && d.toggle())
  G.__qat_devtools = d
}
document.body ? start() : addEventListener('DOMContentLoaded', start)
