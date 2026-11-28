// The one server every implementation is served by: its built files (with the usual fallback to
// index.html for a route of the app), and the API. Compressed as a CDN would (brotli, else gzip).
//   node shared/serve.mjs <dist> <port> [--delay <ms>] [--h2 <dir with key.pem and cert.pem>]
// --h2: over HTTP/2 (TLS, a certificate of this machine's own), as a CDN serves files: many small
// files then come down one connection together. Over HTTP/1.1 a browser opens six connections to
// a host and the rest wait their turn — a build of many small files paid a round trip for it that
// no real host would charge.
import { createServer } from 'node:http'
import { createSecureServer } from 'node:http2'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'
import { brotliCompressSync, gzipSync, constants } from 'node:zlib'
import { items } from './data.mjs'

const [dist, port = '4100'] = process.argv.slice(2)
const delay = process.argv.includes('--delay') ? Number(process.argv[process.argv.indexOf('--delay') + 1]) : 0
const root = resolve(dist)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain', '.map': 'application/json', '.webmanifest': 'application/manifest+json' }
const cache = new Map()
const packed = (file, enc) => {
  const k = file + enc
  if (!cache.has(k)) {
    const raw = readFileSync(file)
    cache.set(k, enc === 'br' ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }) : enc === 'gzip' ? gzipSync(raw, { level: 9 }) : raw)
  }
  return cache.get(k)
}
// (any origin may read the API: a build that renders pages ahead of time asks it from its own — SvelteKit's refuses an answer that does not say so)
const json = (res, status, body) => res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' }).end(JSON.stringify(body))
const used = new Set(['taken@example.com'])
let orders = 0
const h2 = process.argv.includes('--h2') ? process.argv[process.argv.indexOf('--h2') + 1] : null
const listen = (handler) => (h2 ? createSecureServer({ key: readFileSync(join(h2, 'key.pem')), cert: readFileSync(join(h2, 'cert.pem')), allowHTTP1: true }, handler) : createServer(handler))
listen(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  if (url.pathname.startsWith('/api/')) {
    if (delay) await new Promise((r) => setTimeout(r, delay))
    if (url.pathname === '/api/items') return json(res, 200, items.map(({ about, ...row }) => row))
    const one = /^\/api\/items\/(\d+)$/.exec(url.pathname)
    if (one) {
      const item = items.find((x) => x.id === +one[1])
      return item ? json(res, 200, item) : json(res, 404, { error: 'no such item' })
    }
    if (url.pathname === '/api/orders' && req.method === 'POST') {
      let text = ''
      for await (const c of req) text += c
      const body = JSON.parse(text || '{}')
      if (used.has(String(body.email).toLowerCase())) return json(res, 422, { errors: { email: 'This address has an order already' } })
      return json(res, 201, { id: ++orders })
    }
    return json(res, 404, { error: 'not found' })
  }
  let file = join(root, decodeURIComponent(url.pathname))
  if (!file.startsWith(root)) return res.writeHead(403).end()
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  // (a route of the app: its page — a prerendered one if the build wrote it, else the build's
  // fallback: 200.html, a static site's 404.html, or the shell)
  if (!existsSync(file)) file = existsSync(join(root, url.pathname + '.html')) ? join(root, url.pathname + '.html') : extname(url.pathname) ? '' : join(root, ['200.html', '__spa-fallback.html', '404.html', 'index.html'].find((f) => existsSync(join(root, f))))
  if (!file || !existsSync(file)) return res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
  const type = TYPES[extname(file)] ?? 'application/octet-stream'
  const accepts = String(req.headers['accept-encoding'] ?? '')
  const enc = /\.(html|js|mjs|css|json|svg|txt)$/.test(file) ? (accepts.includes('br') ? 'br' : accepts.includes('gzip') ? 'gzip' : '') : ''
  res.writeHead(200, { 'content-type': type, ...(enc ? { 'content-encoding': enc } : {}), 'cache-control': /\/assets\/|\/build\/|\/_app\/|-[\w-]{8}\./.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache' })
  res.end(packed(file, enc))
}).listen(+port, () => console.log(`serving ${dist} on ${h2 ? 'https' : 'http'}://localhost:${port}`))
