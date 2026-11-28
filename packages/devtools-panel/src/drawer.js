// SPDX-License-Identifier: MIT
// The in-page drawer: what `qatjs dev --devtools` serves at /@qatjs/devtools.js (and `qatjs compress
// --devtools` copies into dist/). The agent first (it must wrap the platform before the app's
// modules run), then a toggle and a drawer at the bottom of the page holding the panel. The panel
// and the graph load when the drawer opens, never before (D198).
import './agent.js'
import { pageBridge } from './bridge.js'

const G = /** @type {any} */ (globalThis)
const KEY = 'qat:devtools'
/** the drawer's smallest height (px): its tabs and a few rows */
const MIN = 120
// (the dev server serves the drawer at /@qatjs/devtools/; a build at <base>assets/qat-devtools/)
const BASE = new URL(import.meta.url).pathname.startsWith('/@qatjs/') ? '/' : new URL('../../', import.meta.url).pathname

/** the drawer's element: one per page, its own shadow root (the app's styles never reach it) */
class Drawer extends HTMLElement {
  constructor() {
    super()
    const root = this.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>
      :host { all: initial; position: fixed; left: 0; right: 0; bottom: 0; z-index: 2147483645; font: 12px system-ui, sans-serif; --h: 42vh; }
      .dock { position: fixed; right: 10px; bottom: 10px; display: flex; gap: 4px; }
      .dock button { all: unset; font: 500 12px system-ui, -apple-system, sans-serif; cursor: pointer; background: #1c1e26; color: #7aa2f7; border: 1px solid #2a2d3a; border-radius: 6px; padding: 4px 10px; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
      .dock button:hover { border-color: #7aa2f7; }
      .dock button:focus-visible { outline: 2px solid #7aa2f7; outline-offset: 2px; }
      .dock .size { display: none; color: #8a90a2; padding: 4px 9px; font-size: 14px; line-height: 14px; }
      :host([open]) .dock .size { display: inline-block; }
      .drawer { display: none; position: relative; height: var(--h); background: #15161c; border-top: 1px solid #2a2d3a; box-shadow: 0 -6px 18px rgba(0,0,0,.35); overflow: hidden; }
      :host([open]) .drawer { display: block; }
      :host([open]) .dock { bottom: calc(var(--h) + 10px); }
      .grip { position: absolute; left: 0; right: 0; top: 0; height: 6px; cursor: ns-resize; z-index: 2; touch-action: none; }
      .grip::after { content: ''; position: absolute; left: 50%; top: 2px; width: 36px; height: 3px; margin-left: -18px; border-radius: 2px; background: #3a3e4d; }
      .grip:hover::after, .grip.drag::after { background: #7aa2f7; }
      .hl { position: fixed; pointer-events: none; outline: 2px solid #7aa2f7; background: rgba(122,162,247,.15); z-index: 2147483646; display: none; }
      .shield { position: fixed; inset: 0; z-index: 2147483646; cursor: crosshair; display: none; }
      .dock .keys[aria-pressed=true] { color: #1c1e26; background: #7aa2f7; }
      .tip, .pin { position: fixed; z-index: 2147483647; font: 12px/1.45 ui-monospace, monospace; background: #1c1e26; color: #d8dbe3; border: 1px solid #7aa2f7; border-radius: 6px; padding: 6px 9px; box-shadow: 0 4px 14px rgba(0,0,0,.4); display: none; max-width: 420px; }
      .tip { pointer-events: none; }
      .pin a { color: #7dcfff; display: block; }
      .pin .k, .tip .k { color: #9ece6a; font-weight: 600; }
      .pin button { all: unset; cursor: pointer; float: right; color: #8a90a2; margin-left: 8px; }
    </style><div class="dock"><button class="size keys" data-action="keys" aria-pressed="false" title="Message keys (@qatjs/core/i18n): hover a text to see its key, click to pin its links" aria-label="Message keys">Aa</button><button class="size" data-action="min" title="Smaller" aria-label="Smaller">–</button><button class="size" data-action="max" title="Larger" aria-label="Larger">+</button><button part="toggle" data-action="toggle" title="Qat devtools (Alt+Shift+D)">qat devtools</button></div><div class="hl"></div><div class="shield"></div><div class="tip" data-keys="tip"></div><div class="pin" data-keys="pin"></div><div class="drawer" part="drawer"><div class="grip" data-action="resize" title="Drag to resize"></div></div>`
    /** @type {any} */ this.panel = null
    /** the panel's code is on its way */
    this.loading = false
    /** the message-key overlay: on, and its window listeners */
    this.keysOn = false
    /** @type {[string, (e: any) => void][]} */ this.keyListeners = []
    root.querySelector('[data-action="toggle"]')?.addEventListener('click', () => this.toggle())
    root.querySelector('[data-action="keys"]')?.addEventListener('click', () => this.keys(!this.keysOn))
    root.querySelector('[data-action="min"]')?.addEventListener('click', () => this.resize(this.height() > innerHeight * 0.3 ? 0.25 * innerHeight : MIN))
    root.querySelector('[data-action="max"]')?.addEventListener('click', () => this.resize(this.height() < innerHeight * 0.6 ? 0.8 * innerHeight : innerHeight - 40))
    // (the drawer's top edge: drag it to resize; the height is kept for the tab)
    const grip = /** @type {HTMLElement} */ (root.querySelector('.grip'))
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      grip.setPointerCapture(e.pointerId)
      grip.classList.add('drag')
      const move = (/** @type {PointerEvent} */ m) => this.resize(innerHeight - m.clientY)
      const up = () => (grip.classList.remove('drag'), grip.removeEventListener('pointermove', move), grip.removeEventListener('pointerup', up))
      grip.addEventListener('pointermove', move)
      grip.addEventListener('pointerup', up)
    })
  }
  connectedCallback() {
    // (the height kept for the tab: set once in the document, as a constructor may not add attributes)
    let h = 0
    try {
      h = Number(sessionStorage.getItem(KEY + ':height')) || 0
    } catch {}
    if (h) this.resize(h, false)
  }
  /**
   * The message-key overlay (@qatjs/core/i18n, dev only): over a text t() returned, its key (the dev
   * client's index of `hot.tk` calls); a click pins its links — the call in the .qx file and the
   * key's line in each locale's catalog (`vscode://file/…`).
   */
  keys(on = true) {
    const root = /** @type {ShadowRoot} */ (this.shadowRoot)
    const button = /** @type {HTMLElement} */ (root.querySelector('[data-action="keys"]'))
    const tip = /** @type {HTMLElement} */ (root.querySelector('.tip'))
    const pin = /** @type {HTMLElement} */ (root.querySelector('.pin'))
    const hl = /** @type {HTMLElement} */ (root.querySelector('.hl'))
    this.keysOn = on
    button.setAttribute('aria-pressed', String(on))
    for (const [t, f] of this.keyListeners ?? []) removeEventListener(t, f, true)
    this.keyListeners = []
    tip.style.display = pin.style.display = hl.style.display = 'none'
    if (!on) return
    // (the catalogs' lines, for the pinned links: fetched now, awaited by a click)
    /** @type {Promise<any>} */ const loaded = fetch(BASE + '@qatjs/i18n-index').then((r) => r.json(), () => null)
    const words = /** @type {Map<string, Map<string, string>> | undefined} */ (G.__qat_hmr_client?.dev?.words)
    /** the t() calls whose text an element shows: its own text nodes, then its whole text */
    const callsOf = (/** @type {Element} */ el) => {
      for (const n of [...[...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue ?? ''), el.textContent ?? '']) {
        const hit = words?.get(n) ?? words?.get(n.trim())
        if (hit) return [...hit]
      }
      return null
    }
    const vs = (/** @type {string} */ place) => 'vscode://file' + (place.startsWith('/') ? '' : '/') + place
    const under = (/** @type {MouseEvent} */ e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)
      return el && el !== this && !this.contains(el) ? el : null
    }
    const move = (/** @type {MouseEvent} */ e) => {
      const el = under(e)
      const calls = el && callsOf(el)
      if (!el || !calls) return void (tip.style.display = hl.style.display = 'none')
      const r = el.getBoundingClientRect()
      Object.assign(hl.style, { display: 'block', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' })
      tip.innerHTML = calls.map(([, key]) => `<div class="k">${key.replace(/</g, '&lt;')}</div>`).join('')
      Object.assign(tip.style, { display: 'block', left: Math.min(e.clientX + 12, innerWidth - 260) + 'px', top: e.clientY + 14 + 'px' })
    }
    const click = async (/** @type {MouseEvent} */ e) => {
      const el = under(e)
      const calls = el && callsOf(el)
      if (!calls) return
      e.preventDefault()
      e.stopPropagation()
      const index = await loaded
      const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
      pin.innerHTML =
        '<button data-action="unpin" aria-label="Close">×</button>' +
        calls
          .map(([at, key]) => {
            const lines = Object.entries(index?.locales ?? {}).map(([l, c]) => (c.lines[key] ? `<a data-link="catalog" href="${esc(vs(c.file + ':' + c.lines[key]))}">locales/${l}.json:${c.lines[key]}</a>` : `<span>locales/${l}.json: missing</span>`))
            return `<div class="k">${esc(key)}</div><a data-link="call" href="${esc(vs(at))}">${esc(at.replace(index?.root ? index.root + '/' : '', ''))}</a>${lines.join('')}`
          })
          .join('')
      pin.querySelector('[data-action="unpin"]')?.addEventListener('click', () => (pin.style.display = 'none'))
      Object.assign(pin.style, { display: 'block', left: Math.min(e.clientX + 12, innerWidth - 440) + 'px', top: Math.min(e.clientY + 14, innerHeight - 160) + 'px' })
    }
    this.keyListeners = [
      ['mousemove', move],
      ['click', click],
    ]
    for (const [t, f] of this.keyListeners) addEventListener(t, /** @type {any} */ (f), true)
  }
  /** the drawer's height now (px) */
  height() {
    return this.drawer.getBoundingClientRect().height || innerHeight * 0.42
  }
  /** set the drawer's height (px), between a strip and the page less a margin */
  resize(/** @type {number} */ px, save = true) {
    const v = Math.round(Math.min(Math.max(px, MIN), innerHeight - 40))
    this.style.setProperty('--h', v + 'px')
    if (save)
      try {
        sessionStorage.setItem(KEY + ':height', String(v))
      } catch {}
  }
  get drawer() {
    return /** @type {HTMLElement} */ (this.shadowRoot?.querySelector('.drawer'))
  }
  async open() {
    this.setAttribute('open', '')
    remember(true)
    if (this.panel) return this.panel.refresh()
    // (the panel's code and the graph load now — once: opened again while they load, Alt+Shift+D
    // twice, the drawer held two panels, D356)
    if (this.loading) return
    this.loading = true
    try {
      const { mountPanel } = await import('./panel.js')
      this.panel = mountPanel(this.drawer, pageBridge(G.__qat_devtools_agent, { pick: () => this.pick(), base: BASE }))
    } finally {
      this.loading = false
    }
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
  // (`qatjs dev --devtools` opens it; closing it is remembered for the tab)
  if (saved !== 'closed') d.open()
  addEventListener('keydown', (e) => e.altKey && e.shiftKey && e.code === 'KeyD' && d.toggle())
  G.__qat_devtools = d
}
document.body ? start() : addEventListener('DOMContentLoaded', start)
