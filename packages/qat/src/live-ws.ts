// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/live/ws` (Phase 12 B2, D313): @qatjs/core/live over a WebSocket to `/__qat/live` instead of
 * Server-Sent Events — for a server that answers it there (`@qatjs/sync-server`'s `attach(…, { live })`).
 * Import it once, before the first live load; a socket that closes is opened again after a second.
 * @example import '@qatjs/core/live/ws'
 */
// (built apart: it shares no code with the core's split and must not move its bytes)
const G: any = globalThis
G.__qat_live_ws = (open: () => void) => {
  const w = new WebSocket(new URL('/__qat/live', location.href.replace('http', 'ws')))
  // (closed: stale, as an error is, and nothing more sent on it; then a new session)
  w.onclose = () => ((w.send = () => {}), w.onerror?.(new Event('error')), setTimeout(open, 1e3))
  return w
}
export {}
