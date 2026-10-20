// A static server for dist/ with the single-page fallback: any path that is not a file is index.html.
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join } from 'node:path'

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
const port = Number(process.env.PORT ?? 4173)
createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = join('dist', path)
  if (!existsSync(file) || statSync(file).isDirectory()) file = 'dist/index.html'
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' })
  res.end(readFileSync(file))
}).listen(port, () => console.log(`shop on http://localhost:${port}`))
