// The app's live hub (Phase 12 B2, D313), by convention: `server/live.js`, whose default export is a
// hub from `@qatjs/server/live`. `qatjs dev` and `qatjs preview` serve it at `/__qat/live` (Server-Sent
// Events, and a WebSocket beside @qatjs/core/sync's relay); a server build's handler is wrapped with
// `withLive`, so the server render reads a key in process. An app without the file has none.
import { existsSync, statSync } from 'node:fs'
import { MAX_BODY, bodyOf } from '@qatjs/server/node'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** @type {Map<string, { at: number, hub: any }>} the hub of each app, imported again when its file changes */
const hubs = new Map()

/** the app's hub, or null */
export async function liveHub(/** @type {string} */ root) {
  const file = join(root, 'server/live.js')
  if (!existsSync(file)) return null
  const at = statSync(file).mtimeMs
  const had = hubs.get(file)
  if (had?.at === at) return had.hub
  const hub = (await import(pathToFileURL(file).href + '?t=' + at)).default
  if (!hub || typeof hub.handle !== 'function') throw new Error(`server/live.js: its default export must be a hub, live({ resolve }) from @qatjs/server/live`)
  hubs.set(file, { at, hub })
  return hub
}

/** a Node request as a fetch Request (its body read when it has one) */
export async function toRequest(/** @type {any} */ req, /** @type {string} */ origin) {
  const ctrl = new AbortController()
  req.on('close', () => ctrl.abort())
  // (a body within the limit, read as every server of Qat's reads one: larger is refused)
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await bodyOf(req, MAX_BODY)
  if (body === null) throw Object.assign(new Error('Payload Too Large'), { status: 413 })
  /** @type {Record<string, string>} */ const headers = {}
  for (const [k, v] of Object.entries(req.headers)) if (!k.startsWith(':') && v != null) headers[k] = Array.isArray(v) ? v.join(', ') : String(v)
  return new Request(origin + req.url, { method: req.method, headers, body: /** @type {any} */ (body), signal: ctrl.signal, ...(body ? { duplex: 'half' } : {}) })
}

/** a fetch Response onto a Node response, streamed (a Server-Sent Events stream stays open) */
export async function fromResponse(/** @type {Response} */ r, /** @type {any} */ res) {
  res.writeHead(r.status, Object.fromEntries(r.headers))
  if (!r.body) return res.end()
  const reader = r.body.getReader()
  res.on('close', () => reader.cancel().catch(() => {}))
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
    if (done) break
    res.write(value)
  }
  res.end()
}

/** serve `/__qat/live` from the app's hub; false when the app has none */
export async function serveLive(/** @type {string} */ root, /** @type {any} */ req, /** @type {any} */ res, /** @type {string} */ origin) {
  const hub = await liveHub(root)
  if (!hub) return false
  const r = await hub.handle(await toRequest(req, origin))
  if (!r) return false
  await fromResponse(r, res)
  return true
}
