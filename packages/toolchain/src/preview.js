// `qat preview` (Phase 4): serves dist/ as it will be deployed — hashed assets cached forever,
// index.html for any path that is not a file (the router takes it from there).
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileOfURL } from './paths.js'

/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.map': 'application/json', '.ico': 'image/x-icon' }

/** @param {import('./types').PreviewOptions} [options] */
export async function preview({ root = process.cwd(), out = 'dist', port = 4173, log = console.log } = {}) {
  const dir = resolve(root, out)
  if (!existsSync(join(dir, 'index.html')) && !existsSync(join(dir, 'qat.json'))) throw new Error(`qat preview: no ${out}/index.html — run qat compress first`)
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    let file = fileOfURL(dir, path)
    if (!file || !existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html')
    // (a federation remote's files are loaded from other origins)
    const cors = { 'access-control-allow-origin': '*' }
    if (!existsSync(file)) return res.writeHead(404, cors).end('not found')
    const hashed = /-[\w-]{8}\.\w+$/.test(file)
    res.writeHead(200, { ...cors, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' })
    res.end(readFileSync(file))
  })
  await new Promise((r) => server.listen(port, () => r(undefined)))
  const url = `http://localhost:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  log?.(`qat preview ${out}/ on ${url}`)
  return { url, server, close: () => new Promise((r) => server.close(r)) }
}
