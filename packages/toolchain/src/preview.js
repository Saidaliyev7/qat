// `qatjs preview` (Phase 4): serves dist/ as it will be deployed — hashed assets cached forever,
// a directory's own index.html (a prerendered page: dist/guide/index.html for /guide), index.html
// for any other path that is not a file (the router takes it from there), and gzip for text and
// .wasm when the browser accepts it, as a static host does. A build made with --base is served
// under it (read from its index.html): /shop/… are its files, / redirects there, the rest is a 404.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { pathOf } from '@qatjs/server/safe'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileOfURL } from './paths.js'
import { baseOfBuild } from './base.js'

/** @type {Record<string, string>} */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.map': 'application/json', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.txt': 'text/plain', '.xml': 'application/xml', '.webmanifest': 'application/manifest+json' }
const COMPRESSIBLE = /\.(html|js|css|json|svg|map|wasm|txt|xml|webmanifest)$/

/** @qatjs/core/sync's relay for a preview (12 B1, D312): rooms in node_modules/.qat/sync, as in qatjs dev */
async function syncRelay(/** @type {string} */ root) {
  const sync = await import('@qatjs/sync-server')
  return { sync, r: sync.relay({ store: sync.file(join(root, 'node_modules/.qat/sync')) }) }
}
/** does the server build use @qatjs/core/sync (its server-side `shared()`)? */
const usesSync = (/** @type {string} */ dir) => readdirSync(dir, { recursive: true }).some((f) => /\.m?js$/.test(String(f)) && readFileSync(join(dir, String(f)), 'utf8').includes('__qat_sync'))

/** @param {import('./types').PreviewOptions} [options] */
export async function preview({ root = process.cwd(), out = 'dist', port = 4173, log = console.log, target, host } = {}) {
  const dir = resolve(root, out)
  // (11b B2: does the build keep the earlier ones' chunks? QX-DEPLOY-NO-RETENTION)
  const retention = (await import('./versions.js')).retentionNotes(dir)
  for (const note of retention) log?.(`[qat] ${note.code} (${note.severity}) ${note.message}`)
  // --target edge: the edge adapter's generic build (dist/server/fetch.mjs, `edge` or
  // `edge-cloudflare`), with dist/ as its ASSETS, and a note for each cause of routes that build
  // leaves to the browser (QX-EDGE-NO-ALS, QX-EDGE-NO-EVAL)
  if (target === 'edge') {
    const file = join(dir, 'server', 'fetch.mjs')
    if (!existsSync(file)) throw new Error(`qatjs preview --target edge: no ${out}/server/fetch.mjs — set package.json#qat.adapter to "edge" or "edge-cloudflare" and run qatjs compress`)
    const { edgeLimits } = await import('./adapters/edge-limits.js')
    const { adapterOf } = await import('./adapters/index.js')
    const notes = edgeLimits(root, dir, adapterOf(root).adapter)
    for (const note of notes) log?.(`[qat] ${note.code} (info) ${note.message}`)
    const { pathToFileURL } = await import('node:url')
    const { fetch: edge } = await import(pathToFileURL(file).href)
    const { listen, serveStatic } = await import('@qatjs/server/node')
    const files = serveStatic(dir)
    const ASSETS = { fetch: async (/** @type {Request} */ r) => (await files(r)) ?? new Response('not found', { status: 404 }) }
    const s = await listen((/** @type {Request} */ request) => edge(request, { ...process.env, ASSETS }), port)
    log?.(`qatjs preview ${out}/ (edge build) on ${s.url}`)
    return Object.assign(s, { notes })
  }
  if (target && target !== 'node' && target !== 'static') throw new Error(`qatjs preview --target: node, edge or static (not ${target})`)
  // a build with server-rendered routes (Phase 7): its own server, over the same dist/
  if (existsSync(join(dir, 'server', 'entry.mjs'))) {
    const { pathToFileURL } = await import('node:url')
    const { handler } = await import(pathToFileURL(join(dir, 'server', 'entry.mjs')).href)
    const { listen } = await import('@qatjs/server/node')
    // (an app with shared documents, @qatjs/core/sync: its relay beside it, and its pages seeded from it —
    // 12 B1, D312)
    const relay = usesSync(join(dir, 'server')) ? await syncRelay(root) : null
    // (the app's live hub, server/live.js: its endpoint beside the app, and the server render's reads in process — 12 B2)
    const hub = await (await import('./live-server.js')).liveHub(root)
    let app = relay ? relay.sync.withSync(handler, relay.r) : handler
    if (hub) app = (await import('@qatjs/server/live')).withLive(app, hub)
    // (the vault's server copy beside the app, 13.2)
    const vaultHandler = await (await import('./vault-server.js')).vaultEndpoint(root)
    if (vaultHandler) {
      const inner = app
      app = async (/** @type {Request} */ r) => (await vaultHandler.handle(r)) ?? inner(r)
    }
    const s = await listen(app, port)
    if (relay || hub) (relay ?? (await syncRelay(root))).sync.attach(s.server, relay?.r ?? null, { onJoin: () => true, live: hub }) // (a local preview: anyone on this machine joins)
    log?.(`qatjs preview ${out}/ (server-rendered routes) on ${s.url}`)
    // (a close waits for no open stream: a live hub's, a relay socket)
    return { ...s, close: () => (s.server.closeAllConnections(), s.close()) }
  }
  if (!existsSync(join(dir, 'index.html')) && !existsSync(join(dir, 'qat.json'))) throw new Error(`qatjs preview: no ${out}/index.html — run qatjs compress first`)
  /** gzip once per file version */
  const zipped = new Map()
  const base = existsSync(join(dir, 'index.html')) ? baseOfBuild(readFileSync(join(dir, 'index.html'), 'utf8')) : '/'
  // a static adapter build (dist/static.json): any other path gets the shell it names (what a
  // route left to the browser needs), else its 404.html with a 404, as a static host does
  /** @type {{ shell?: string | null } | null} */
  let built = null
  try {
    built = JSON.parse(readFileSync(join(dir, 'static.json'), 'utf8'))
  } catch {
    // (not a --static build)
  }
  const fallback = built?.shell ?? (built && existsSync(join(dir, '404.html')) ? '404.html' : 'index.html')
  const live = await import('./live-server.js')
  const { fillEnv, runtimeEnv } = await import('./adapters/runtime.js')
  /** @type {string[]} the build's runtime variables (dist/env.json) */
  let runtimeNames = []
  try {
    const env = JSON.parse(readFileSync(join(dir, 'env.json'), 'utf8'))
    runtimeNames = Object.entries(env).filter(([, v]) => /** @type {any} */ (v)?.source === 'runtime').map(([k]) => k)
  } catch {}
  const answer = async (/** @type {any} */ req, /** @type {any} */ res) => {
    // (a malformed %-escape names no file: the path as written falls back to the page, whose
    // router shows its '*' route)
    let path = pathOf(req.url)
    // the app's live hub, server/live.js (12 B2, D313)
    if (path === '/__qat/live' && (await live.serveLive(root, req, res, `http://${req.headers.host}`))) return
    // the vault's server copy, server/vault.js (13.2, D319)
    if (path.startsWith('/__qat/vault/') && (await (await import('./vault-server.js')).serveVault(root, req, res, `http://${req.headers.host}`))) return
    if (base !== '/') {
      if (path === '/') return res.writeHead(302, { location: base }).end()
      if (!path.startsWith(base) && path + '/' !== base) return res.writeHead(404, { 'content-type': 'text/plain' }).end(`not found: this build is served under ${base}`)
      path = path.slice(base.length - 1) || '/'
    }
    let file = fileOfURL(dir, path)
    if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    let status = 200
    if (!file || !existsSync(file) || statSync(file).isDirectory()) (file = join(dir, fallback)), (status = fallback === '404.html' ? 404 : 200)
    // (a federation remote's files are loaded from other origins)
    const cors = { 'access-control-allow-origin': '*' }
    if (!existsSync(file)) return res.writeHead(404, cors).end('not found')
    const hashed = /-[\w-]{8}\.\w+$/.test(file)
    const headers = { ...cors, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache', vary: 'accept-encoding' }
    let body = readFileSync(file)
    // (a page's runtime variables, PUBLIC_X=runtime: filled from this process's environment —
    // PUBLIC_X or QAT_PUBLIC_X — as qatjs dev fills them and a deployment would, Phase 14 C)
    if (extname(file) === '.html' && runtimeNames.length) body = Buffer.from(fillEnv(body.toString('utf8'), runtimeEnv(runtimeNames, process.env)))
    if (COMPRESSIBLE.test(file) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
      const key = file + '\0' + statSync(file).mtimeMs + ':' + body.length // (and its size: a build within the clock's tick of the last, as the dev cache, D375)
      body = zipped.get(key) ?? zipped.set(key, gzipSync(body)).get(key)
      Object.assign(headers, { 'content-encoding': 'gzip' })
    }
    res.writeHead(status, headers)
    res.end(body)
  }
  // (a request that cannot be answered — a body past the limit, a hub that throws — is its status
  // or a 500, never the end of the server)
  const server = createServer((req, res) =>
    answer(req, res).catch((e) => {
      console.error(e)
      res.headersSent || res.writeHead(e?.status ?? 500, { 'content-type': 'text/plain' })
      res.end(e?.status ? e.message : 'internal error')
    }),
  )
  // (`host`: one address to bind and to name — tests use 127.0.0.1, since on Windows `localhost`
  // resolves to ::1 first; without it, every interface, named localhost)
  const relay = await syncRelay(root)
  relay.sync.attach(server, relay.r, { onJoin: () => true, live: () => live.liveHub(root) }) // (a local preview: anyone on this machine joins)
  await new Promise((r) => (host ? server.listen(port, host, () => r(undefined)) : server.listen(port, () => r(undefined))))
  const url = `http://${host ?? 'localhost'}:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  log?.(`qatjs preview ${out}/ on ${url}${base === '/' ? '' : base}`)
  return { url, server, notes: retention, close: () => new Promise((r) => (server.close(r), server.closeAllConnections())) }
}
