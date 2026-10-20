// Serves the playground page and the browser compiler (packages/compiler/dist/browser).
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const port = Number(process.argv[2] ?? 4190)
const files = { '/': join(import.meta.dirname, 'index.html'), '/qat-compiler.js': join(import.meta.dirname, '../../packages/compiler/dist/browser/qat-compiler.js') }
createServer((req, res) => {
  const f = files[req.url.split('?')[0]]
  if (!f || !existsSync(f)) return res.writeHead(404).end('not found')
  res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }).end(readFileSync(f))
}).listen(port, () => console.log(`playground on http://localhost:${port}`))
