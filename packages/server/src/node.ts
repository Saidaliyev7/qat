// SPDX-License-Identifier: MIT
/**
 * The node adapter: static files of a directory as `(request) => Promise<Response | null>`, and
 * `listen(handler, port)` — a `node:http` server around any `(request: Request) => Promise<Response>`.
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Handler } from './handler'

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
    let path: string
    try {
      path = decodeURIComponent(new URL(request.url).pathname)
    } catch {
      return null
    }
    if (exclude(path)) return null
    const file = normalize(join(dir, path))
    if (!file.startsWith(normalize(dir + sep).replace(/[\\/]+$/, '') + sep)) return null
    const s = await stat(file).catch(() => null)
    if (!s?.isFile()) return null
    const headers: Record<string, string> = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': /-[\w-]{8}\.\w+$/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding', 'access-control-allow-origin': '*' }
    let body: Uint8Array = await readFile(file)
    if (ZIP.test(file) && /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '')) {
      const key = file + '\0' + s.mtimeMs
      body = zipped.get(key) ?? zipped.set(key, gzipSync(body)).get(key)!
      headers['content-encoding'] = 'gzip'
    }
    return new Response(request.method === 'HEAD' ? null : (body as BodyInit), { headers })
  }
}

/** Serve `handler` on `port` with node:http; resolves once listening. */
export function listen(handler: Handler, port = Number(process.env.PORT ?? 3000)) {
  const server = createServer(async (req, res) => {
    try {
      const url = `http://${req.headers.host ?? 'localhost'}${req.url}`
      const ctrl = new AbortController()
      res.on('close', () => ctrl.abort())
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await new Promise<Buffer>((r) => {
        const parts: Buffer[] = []
        req.on('data', (b) => parts.push(b)).on('end', () => r(Buffer.concat(parts)))
      })
      const response = await handler(new Request(url, { method: req.method, headers: req.headers as Record<string, string>, body: body as any, signal: ctrl.signal, ...(body ? { duplex: 'half' } : {}) } as RequestInit))
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (!response.body) return res.end()
      const reader = response.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        res.write(value)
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
