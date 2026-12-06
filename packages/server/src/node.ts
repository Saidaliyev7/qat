// SPDX-License-Identifier: MIT
/**
 * The node adapter: static files of a directory as `(request) => Promise<Response | null>`, and
 * `listen(handler, port)` — a `node:http` server around any `(request: Request) => Promise<Response>`.
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Handler } from './handler'
import { MAX_BODY, bodyOf, fileUnder, hidden, pathOf, servedAs } from './safe'

export * from './safe'

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon', '.map': 'application/json', '.txt': 'text/plain', '.xml': 'application/xml', '.wasm': 'application/wasm' }
const ZIP = /\.(html|m?js|css|json|svg|map|txt|xml|wasm)$/

/**
 * Serve the files under `dir` (hashed names cached for a year, gzip when accepted); null for any
 * other path, a directory, or what `exclude` names (the server's own files, the shell).
 */
export function serveStatic(dir: string, exclude: (path: string) => boolean = (p) => p === '/index.html' || p.startsWith('/server/')) {
  const zipped = new Map<string, Uint8Array>()
  return async (request: Request): Promise<Response | null> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return null
    const path = pathOf(request.url)
    const file = fileUnder(dir, path)
    // (the file's own path decides, not the request's spelling of it: `//server/x`, `/%2Fserver/x`
    // and `/a%2F..%2Fserver/x` all name `/server/x`)
    if (!file || hidden(path) || exclude(path) || exclude(servedAs(dir, file))) return null
    const s = await stat(file).catch(() => null)
    if (!s?.isFile()) return null
    const headers: Record<string, string> = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': /-[\w-]{8}\.\w+$/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding', 'access-control-allow-origin': '*' }
    let body: Uint8Array = await readFile(file)
    if (ZIP.test(file) && /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')) {
      const key = file + '\0' + s.mtimeMs + ':' + body.length // (and its size: a deploy within the clock's tick of the last)
      body = zipped.get(key) ?? zipped.set(key, gzipSync(body)).get(key)!
      headers['content-encoding'] = 'gzip'
    }
    return new Response(request.method === 'HEAD' ? null : (body as BodyInit), { headers })
  }
}

/**
 * Serve `handler` on `port` with node:http; resolves once listening. A request body larger than
 * `maxBody` bytes (10 MiB by default) is refused with 413 before the handler sees it.
 */
export function listen(handler: Handler, port = Number(process.env.PORT ?? 3000), options: { maxBody?: number } = {}) {
  const max = options.maxBody ?? MAX_BODY
  const server = createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host ?? 'localhost'}${req.url}`
      const ctrl = new AbortController()
      res.on('close', () => ctrl.abort())
      // (null: too large)
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await bodyOf(req, max)
      if (body === null) return void res.writeHead(413, { 'content-type': 'text/plain', connection: 'close' }).end('Payload Too Large')
      // (a request the platform makes no Request of — TRACE, CONNECT, a header it refuses — is
      // the client's error, not the server's: it was a 500, with the stack on the console, D355)
      let request: Request
      try {
        request = new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: body as any, signal: ctrl.signal, ...(body ? { duplex: 'half' } : {}) } as RequestInit)
      } catch {
        return void res.writeHead(/^(TRACE|CONNECT|TRACK)$/i.test(req.method ?? '') ? 405 : 400, { 'content-type': 'text/plain', connection: 'close' }).end()
      }
      const response = await handler(request)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (!response.body) return res.end()
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        // (a slow reader is waited for: the stream is not buffered whole in memory)
        res.write(value) || (await new Promise((r) => (res.once('drain', r), res.once('close', r))))
      }
      res.end()
    } catch (e) {
      console.error(e)
      res.headersSent || res.writeHead(500, { 'content-type': 'text/plain' })
      res.end('Internal Server Error')
    }
  })
  return new Promise<{ server: typeof server; url: string; close: () => Promise<void> }>((r) =>
    server.listen(port, () => {
      const a = server.address() as { port: number }
      r({ server, url: `http://localhost:${a.port}`, close: () => new Promise((d) => server.close(() => d())) })
    }),
  )
}
