// Serves the playground page — with the sample's output compiled in (the Node build of the same
// compiler) — and the browser compiler with its parser (packages/compiler/dist/browser).
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { compile } from '@qatjs/compiler'

const port = Number(process.argv[2] ?? 4190)
const dist = join(import.meta.dirname, '../../packages/compiler/dist/browser')
const page = () => {
  const html = readFileSync(join(import.meta.dirname, 'index.html'), 'utf8')
  const sample = /<textarea[^>]*>([\s\S]*?)<\/textarea>/.exec(html)[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&')
  const out = compile(sample, { filename: 'playground.qx' }).code.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return html.replace('<!--sample-output-->', out)
}
const files = { '/qat-compiler.js': [join(dist, 'qat-compiler.js'), 'text/javascript'], '/oxc-parser.wasm': [join(dist, 'oxc-parser.wasm'), 'application/wasm'] }
const zipped = {}
createServer((req, res) => {
  const path = req.url.split('?')[0]
  if (path === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page())
  const f = files[path]
  if (!f || !existsSync(f[0])) return res.writeHead(404).end('not found')
  // gzip, as any real host would (the .wasm too: 1.47 MB → 485 kB)
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
  const body = readFileSync(f[0])
  res.writeHead(200, { 'content-type': f[1], 'cache-control': 'max-age=3600', ...(gzip ? { 'content-encoding': 'gzip' } : {}) }).end(gzip ? (zipped[path] ??= gzipSync(body, { level: 9 })) : body)
}).listen(port, () => console.log(`playground on http://localhost:${port}`))
