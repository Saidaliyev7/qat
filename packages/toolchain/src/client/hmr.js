// The qat dev client (served at /@qat/hmr.js, never in dist/): the error overlay and the HMR
// socket. Swaps are added by the update kinds; this file is dev-only.
const HMR = __QAT_HMR__
let box

/** show diagnostics with their source location */
export function overlay({ file, diagnostics }) {
  box?.remove()
  box = document.createElement('qat-overlay')
  box.attachShadow({ mode: 'open' }).innerHTML = `<style>
  :host { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.65); font: 14px/1.5 ui-monospace, monospace; }
  .card { margin: 10vh auto; max-width: 52rem; background: #1e1e1e; color: #eee; padding: 1.25rem 1.5rem; border-top: 4px solid #e5484d; }
  .loc { color: #8ab4f8; } .code { color: #e5484d; } button { float: right; }
  </style><div class="card"><button>×</button>${diagnostics
    .map((d) => `<p><span class="loc">${esc(file)}:${d.line}:${d.col}</span> <span class="code">${esc(d.code)}</span><br>${esc(d.message)}</p>`)
    .join('')}</div>`
  box.shadowRoot.querySelector('button').onclick = () => (box.remove(), (box = null), afterDismiss?.())
  document.body.append(box)
}
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c])
let afterDismiss = null

const ws = new WebSocket(`ws://${location.host}/__qat`)
ws.onmessage = async (e) => {
  const msg = JSON.parse(e.data)
  if (msg.kind === 'error') return overlay(msg)
  if (!HMR || msg.kind === 'reload') return location.reload()
}
