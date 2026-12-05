// `qatjs compress --pwa` (additions §6.2): an installable, offline-capable build, generated from what
// compress already knows — no config, no runtime package.
// - dist/sw.js, a route-aware service worker:
//   · precache: the shell (index.html), the offline page, the manifest and its icons, and the entry
//     route's set — every chunk and stylesheet `/` needs (the same closure as its route budget);
//   · navigations: network first; offline, a route whose whole set is cached gets the shell (the
//     router renders it), any other the offline page;
//   · /assets/ (hashed, immutable): cache first, fetched with their SRI hash, so the cache never
//     holds a file the page would refuse;
//   · `load` GET responses (tagged by @qatjs/load's signal, see REGISTER): fresh within the load's
//     `stale` from the cache, else network first with the cache as the offline fallback;
//   · Background Sync `qat-form`: replays @qatjs/form/offline's queue (the same protocol).
// - dist/app.webmanifest from index.html (title, description, theme-color, <link rel=icon>s),
//   unless the page links its own; dist/offline.html (the app's own offline.html wins).
// The page gains a <link rel=manifest> and one inline classic script; both go through the same SRI,
// nonce and csp.json steps as the rest of index.html.
// Under a base (--base, base.js) the worker is registered at <base>sw.js, so its scope is the base;
// inside it every URL is the base + a path of dist/ (BASE: the worker's own directory when relative).
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileOf, RELATIVE, urlOf } from './base.js'
import { gzipSync } from 'node:zlib'

const sha = (/** @type {string} */ alg, /** @type {string | Buffer} */ data) => `${alg}-${createHash(alg).update(data).digest('base64')}`
const attr = (/** @type {string} */ tag, /** @type {string} */ name) => new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined)
const meta = (/** @type {string} */ html, /** @type {string} */ name) => {
  const tag = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]).find((t) => attr(t, 'name')?.toLowerCase() === name)
  return tag ? attr(tag, 'content') : undefined
}
const TYPES = /** @type {Record<string, string>} */ ({ '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.avif': 'image/avif' })
const escape = (/** @type {string} */ s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * The registration, and the one runtime hook: a GET whose signal is a `load`'s (`qatStale`, set
 * by @qatjs/load) carries that `stale` to the service worker in `x-qat-stale`, which the worker
 * removes before the request leaves. Only while a worker controls the page: without one the
 * header would reach the server (and make a cross-origin request preflight).
 */
export const REGISTER = `if('serviceWorker'in navigator){navigator.serviceWorker.register('/sw.js').catch(function(){});const f=fetch;globalThis.fetch=function(r,o){const s=o&&o.signal&&o.signal.qatStale;if(s!=null&&navigator.serviceWorker.controller&&String((o&&o.method)||r.method||'GET').toUpperCase()==='GET'){const h=new Headers(o.headers||(r instanceof Request?r.headers:void 0));h.set('x-qat-stale',String(s));o=Object.assign({},o,{headers:h})}return f(r,o)}}`

/** index.html for a --pwa build: the manifest link (unless the page has one) and the registration */
export function pwaPage(/** @type {string} */ html, base = '/') {
  const link = /<link\b[^>]*\brel=["']?manifest\b/i.test(html) ? '' : `<link rel="manifest" href="${urlOf(base, 'app.webmanifest')}">`
  const add = `${link}<script>${base === '/' ? REGISTER : REGISTER.replace(`register('/sw.js')`, `register(${JSON.stringify(urlOf(base, 'sw.js'))})`)}</script>`
  return /<\/head>/i.test(html) ? html.replace(/<\/head>/i, add + '</head>') : add + html
}

/** a route pattern as the router matches it (`:id`, a trailing `/**`) */
export const routeRegExp = (/** @type {string} */ path) => '^' + path.replace(/:(\w+)|\/\*\*$|^\*$/g, (_, k) => (k ? '([^/]+)' : '(?:/(.*))?')) + '/?$'

/**
 * Write sw.js, app.webmanifest and offline.html into `outDir` (after index.html and public/).
 * @param {{ root: string, outDir: string, routes: { path: string, files: string[] }[], manifest: Record<string, { file: string, css?: string }>, base?: string }} build
 *   `routes`: compress's route sets (chunk files, relative to assets/); `manifest`: its manifest.json;
 *   `base`: the build's (the paths below are of dist/, `/assets/x.js`; the worker puts them under it)
 * @returns {{ precache: string[], routes: number, bytes: number, gzip: number }}
 */
export function writePWA({ root, outDir, routes, manifest, base = '/' }) {
  const html = readFileSync(join(outDir, 'index.html'), 'utf8')
  // (the metadata comes from the app's own index.html: the built one has the generated manifest link)
  const source = readFileSync(join(root, 'index.html'), 'utf8')
  const exists = (/** @type {string} */ url) => url.startsWith('/') && !url.startsWith('//') && existsSync(join(outDir, url.slice(1)))
  const links = [...source.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0])
  const rel = (/** @type {string} */ t, /** @type {string} */ name) => (attr(t, 'rel') ?? '').toLowerCase().split(/\s+/).includes(name)
  // the app's metadata → the web app manifest (unless the page links its own: then that one is precached)
  const own = links.find((t) => rel(t, 'manifest'))
  const icons = links
    .filter((t) => rel(t, 'icon'))
    .map((t) => {
      const src = /** @type {string} */ (attr(t, 'href'))
      const type = attr(t, 'type') ?? TYPES[extname(src.split('?')[0]).toLowerCase()]
      return { src, sizes: attr(t, 'sizes') ?? (type === 'image/svg+xml' ? 'any' : undefined), ...(type ? { type } : {}) }
    })
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(source)?.[1].trim() || 'App'
  const theme = meta(source, 'theme-color')
  const description = meta(source, 'description')
  const lang = /<html\b[^>]*\slang=["']?([\w-]+)/i.exec(source)?.[1]
  if (!own) {
    const app = {
      name: title,
      short_name: meta(source, 'application-name') ?? title,
      ...(description ? { description } : {}),
      ...(lang ? { lang } : {}),
      start_url: base,
      scope: base,
      display: 'standalone',
      ...(theme ? { theme_color: theme, background_color: theme } : {}),
      icons: icons.map((i) => (/^\/(?!\/)/.test(i.src) ? { ...i, src: urlOf(base, i.src) } : i)),
    }
    writeFileSync(join(outDir, 'app.webmanifest'), JSON.stringify(app, null, 2) + '\n')
  }
  // the offline page: the app's own (offline.html next to index.html), else a plain one in the
  // app's language, title and stylesheets — no inline script or style, so csp.json covers it as it is
  if (existsSync(join(root, 'offline.html'))) copyFileSync(join(root, 'offline.html'), join(outDir, 'offline.html'))
  else {
    const sheets = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/gi)].map((m) => m[0]).join('')
    writeFileSync(
      join(outDir, 'offline.html'),
      `<!doctype html>\n<html lang="${lang ?? 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · ${escape(title)}</title>${theme ? `<meta name="theme-color" content="${escape(theme)}">` : ''}${sheets}</head>` +
        `<body><main class="offline"><h1>You are offline</h1><p>This page has not been saved for offline use. It opens when you are back online.</p><p><a href="">Try again</a> · <a href="${base}">Home</a></p></main></body></html>\n`,
    )
  }

  // what each route needs: its chunks (the closure compress computed for its budget) and their CSS
  const cssOf = new Map(Object.values(manifest).map((m) => [m.file, m.css && m.css !== 'inline' ? '/' + m.css : null]))
  const set = (/** @type {string[]} */ files) => [...new Set(files.flatMap((f) => ['/assets/' + f, cssOf.get('assets/' + f)]).filter((u) => u != null))]
  const table = routes.map((r) => [routeRegExp(r.path), set(r.files)])
  const entry = routes.find((r) => r.path === '/')
  // (no route table: the entry's chunks, from the page itself)
  const pageAssets = [...html.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => fileOf(base, m[1])).filter((f) => f?.startsWith('assets/')).map((f) => '/' + f)
  const precache = /** @type {string[]} */ ([
    ...new Set(['/', '/offline.html', own ? attr(own, 'href') : '/app.webmanifest', ...icons.map((i) => i.src), ...pageAssets, ...(entry ? set(entry.files) : [])].filter((u) => u && exists(u))),
  ])
  // every built JS and CSS file's sha384: the worker fetches with it (the page checks it again)
  /** @type {Record<string, string>} */
  const sri = {}
  for (const m of Object.values(manifest)) for (const f of [m.file, m.css && m.css !== 'inline' ? m.css : null]) if (f && existsSync(join(outDir, f))) sri['/' + f] = sha('sha384', readFileSync(join(outDir, f)))
  for (const u of pageAssets) if (exists(u) && /\.(js|css)$/.test(u)) sri[u] ??= sha('sha384', readFileSync(join(outDir, u.slice(1))))
  const version = createHash('sha256').update(JSON.stringify([precache, sri, table, readFileSync(join(outDir, 'index.html'))])).digest('base64url').slice(0, 10)
  const code = worker({ version, precache, sri, routes: table, base })
  writeFileSync(join(outDir, 'sw.js'), code)
  return { precache, routes: table.length, bytes: Buffer.byteLength(code), gzip: gzipSync(code).length }
}

/**
 * The service worker's source: plain, readable, no dependencies. (The queue part must match
 * packages/form/src/offline.ts: database `qat-form` v1, store `queue`, lock and channel `qat-form`.)
 * @param {{ version: string, precache: string[], sri: Record<string, string>, routes: (string | string[])[][], base?: string }} data
 */
export function worker({ version, precache, sri, routes, base = '/' }) {
  return `// generated by qatjs compress --pwa
const VERSION = 'qat-${version}' // this build: precache and assets
const DATA = 'qat-data' // load responses (kept across builds)
// the app's base: a file of dist/ (\`/assets/x.js\`) is at BASE + its path
const BASE = ${base === RELATIVE ? `new URL('./', location).pathname` : JSON.stringify(base)}
const at = (p) => BASE + p.slice(1)
const PRECACHE = ${JSON.stringify(precache)}.map(at)
const SRI = Object.fromEntries(Object.entries(${JSON.stringify(sri)}).map(([u, h]) => [at(u), h]))
// [pattern, the files the route needs]: the router's own matching, on the path below the base
const ROUTES = ${JSON.stringify(routes)}.map(([p, files]) => [new RegExp(p), files.map(at)])
const appPath = (p) => (p.startsWith(BASE) ? p.slice(BASE.length - 1) : p + '/' === BASE ? '/' : null)

const get = (url) => new Request(url, { integrity: SRI[url] || '', cache: 'reload' })
self.addEventListener('install', (e) =>
  // (the first worker takes over at once; a later one waits until the old build's pages are closed)
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE.map(get))).then(() => self.registration.active || self.skipWaiting())),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('qat-') && k !== VERSION && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim())),
)

self.addEventListener('fetch', (e) => {
  const r = e.request
  const url = new URL(r.url)
  if (r.method !== 'GET') return
  if (r.mode === 'navigate') return e.respondWith(page(r, url))
  const stale = r.headers.get('x-qat-stale')
  if (stale !== null) return e.respondWith(data(r, Number(stale) || 0))
  if (url.origin === location.origin && (url.pathname.startsWith(BASE + 'assets/') || PRECACHE.includes(url.pathname))) e.respondWith(asset(url.pathname))
})

// (a cached response, without the redirect flag a navigation may not be answered with)
const plain = (res) => res && new Response(res.body, res)
async function page(r, url) {
  const c = await caches.open(VERSION)
  try {
    const res = await fetch(r)
    if (res.ok && !res.redirected) c.put(url.pathname, res.clone())
    return res
  } catch {
    const path = appPath(url.pathname)
    const route = path !== null && ROUTES.find(([re]) => re.test(path))
    if (route) {
      const have = await Promise.all(route[1].map((f) => c.match(f)))
      if (have.every(Boolean)) return plain((await c.match(url.pathname)) || (await c.match(BASE)))
    } else {
      const own = await c.match(url.pathname)
      if (own) return plain(own)
    }
    return plain(await c.match(at('/offline.html')))
  }
}

async function asset(path) {
  const c = await caches.open(VERSION)
  const hit = await c.match(path)
  if (hit) return hit
  const res = await fetch(path, { integrity: SRI[path] || '' })
  if (res.ok) c.put(path, res.clone())
  return res
}

// a load's GET: fresh within its stale (no request), else the network, else the cache (offline)
async function data(r, stale) {
  const headers = new Headers(r.headers)
  headers.delete('x-qat-stale')
  const req = new Request(r, { headers })
  const c = await caches.open(DATA)
  const hit = await c.match(req)
  if (hit && Date.now() - Number(hit.headers.get('x-qat-time')) < stale) return hit
  try {
    const res = await fetch(req)
    // (what the server says must not be stored is not: \`cache-control: no-store\`, a user's own data)
    if (res.ok && !/no-store/i.test(res.headers.get('cache-control') || '')) {
      const h = new Headers(res.headers)
      h.set('x-qat-time', String(Date.now()))
      await c.put(req, new Response(await res.clone().blob(), { status: res.status, statusText: res.statusText, headers: h }))
    }
    return res
  } catch (x) {
    if (hit) return hit
    throw x
  }
}

// @qatjs/form/offline's queue, replayed in order on Background Sync; a network failure rejects, so
// the browser tries again later (pages replay on \`online\` too: the lock keeps one replayer)
const req = (q) => new Promise((ok, ko) => ((q.onsuccess = () => ok(q.result)), (q.onerror = () => ko(q.error))))
const db = () => {
  const open = indexedDB.open('qat-form', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('queue', { keyPath: 'id', autoIncrement: true })
  return req(open)
}
async function replay() {
  const d = await db()
  const channel = new BroadcastChannel('qat-form')
  try {
    for (const item of await req(d.transaction('queue').objectStore('queue').getAll())) {
      const res = await fetch(item.url, item) // (offline: throws, the sync is retried)
      if (res.status > 499) throw new Error('qat-form: ' + res.status) // (a server that is down: kept, and the sync retried — @qatjs/form/offline's rule)
      await req(d.transaction('queue', 'readwrite').objectStore('queue').delete(item.id))
      channel.postMessage({ form: item.form, status: res.status, text: await res.text(), body: item.body })
    }
  } finally {
    channel.close()
    d.close()
  }
}
self.addEventListener('sync', (e) => {
  if (e.tag === 'qat-form') e.waitUntil(self.navigator.locks ? self.navigator.locks.request('qat-form', replay) : replay())
})
`
}
