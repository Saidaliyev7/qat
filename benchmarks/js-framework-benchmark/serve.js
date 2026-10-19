// Tiny static server for build/ (used by bench.js and heap.js).
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
export function serve() {
  const server = createServer((req, res) => {
    let file = join('build', decodeURIComponent(new URL(req.url, 'http://x').pathname))
    if (file.endsWith('/')) file += 'index.html'
    let body
    try {
      body = readFileSync(file)
    } catch {
      return res.writeHead(404).end()
    }
    // cross-origin isolation gives performance.now() ~5µs resolution instead of 100µs
    res.writeHead(200, {
      'content-type': types[extname(file)] || 'application/octet-stream',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
    })
    res.end(body)
  }).listen(0)
  return { server, base: `http://localhost:${server.address().port}` }
}
