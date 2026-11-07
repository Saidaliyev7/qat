// The edge build in Vercel's Edge Runtime (11b B4, D304). examples/ssr is copied into .out/ with
// `package.json#qat.adapter: "edge"` (the generic target: no Node API), built by `qatjs compress`, and
// its dist/server/fetch.mjs bundled into one script and run in edge-runtime — the runtime `vercel
// dev` runs Edge Functions in, with their globals and nothing more (no `process`, no `require`, no
// Node built-ins). In front of it, dist/'s files are served as they are, as Vercel's CDN serves a
// deployment's static files; every other request goes to the function.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { build } from 'esbuild'
import { EdgeRuntime, runServer } from 'edge-runtime'
import { port } from './ports.js'

const here = import.meta.dirname
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const ssr = join(here, '../ssr')
const root = join(here, '.out/ssr-edge')
rmSync(root, { recursive: true, force: true })
mkdirSync(root, { recursive: true })
for (const f of ['src', 'index.html', 'env.d.ts']) if (existsSync(join(ssr, f))) cpSync(join(ssr, f), join(root, f), { recursive: true })
const pkg = JSON.parse(readFileSync(join(ssr, 'package.json'), 'utf8'))
writeFileSync(join(root, 'package.json'), JSON.stringify({ ...pkg, qat: { ...pkg.qat, adapter: 'edge' } }, null, 2))
execFileSync(process.execPath, [qat, 'compress', root], { stdio: ['ignore', 'inherit', 'inherit'] })
const dist = join(root, 'dist')

// the function: fetch.mjs and what it imports, one script (an Edge Function is one bundle)
const bundled = await build({ entryPoints: [join(dist, 'server/fetch.mjs')], bundle: true, format: 'iife', globalName: '__qat_fn', platform: 'neutral', mainFields: ['module', 'main'], write: false, logLevel: 'error' })
const initialCode = `${bundled.outputFiles[0].text}
const handler = __qat_fn.default ?? __qat_fn
addEventListener('fetch', (event) => event.respondWith(handler.fetch(event.request, {})))`
const runtime = new EdgeRuntime({ initialCode })
const fn = await runServer({ runtime, port: 0 })
console.log(`vercel-edge: the edge build's function in edge-runtime on ${fn.url}`)

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain' }
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const file = join(dist, path)
  // (static files first, as Vercel's CDN; never the build's own server files)
  if (file.startsWith(dist) && !file.startsWith(join(dist, 'server')) && path !== '/' && existsSync(file) && statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' })
    return res.end(readFileSync(file))
  }
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))) })
  const answer = await fetch(new URL(req.url, fn.url), { method: req.method, headers: req.headers, body, redirect: 'manual' })
  res.writeHead(answer.status, Object.fromEntries(answer.headers))
  // (streamed as it comes: Vercel streams an Edge Function's response)
  if (!answer.body) return res.end()
  for await (const chunk of answer.body) res.write(chunk)
  res.end()
}).listen(port, () => console.log(`vercel-edge: dist/ and the function on http://localhost:${port}`))
