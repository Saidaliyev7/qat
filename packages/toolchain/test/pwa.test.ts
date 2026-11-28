// qatjs compress --pwa (additions §6.2): the shop built with the service worker, app.webmanifest and
// offline.html; the page's registration under SRI/CSP; without --pwa nothing of it. Then the
// generated worker itself, run in a VM against a fake Cache Storage: the precache, navigations
// (route-aware offline), assets (cache first, fetched with SRI) and load GETs (their stale).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { REGISTER, pwaPage, routeRegExp, worker, writePWA } from '../src/pwa.js'

const shop = join(process.cwd(), 'examples/shop')
const dist = join(shop, '.out/compress-pwa')
const plain = join(shop, '.out/compress-plain')
const read = (f: string) => readFileSync(join(dist, f), 'utf8')
let r: Awaited<ReturnType<typeof compress>>

beforeAll(async () => {
  r = await compress({ root: shop, out: '.out/compress-pwa', pwa: true, log: null })
  await compress({ root: shop, out: '.out/compress-plain', log: null })
}, 30_000)

describe('qatjs compress --pwa on examples/shop', () => {
  it('writes sw.js, app.webmanifest and offline.html; reports the worker', () => {
    for (const f of ['sw.js', 'app.webmanifest', 'offline.html']) expect(existsSync(join(dist, f))).toBe(true)
    expect(r.pwa).toMatchObject({ routes: r.routes!.length })
    expect(r.pwa!.gzip).toBeGreaterThan(500)
    expect(r.pwa!.gzip).toBeLessThan(6000)
  })

  it('the manifest comes from index.html: title, description, theme-color, lang, the <link rel=icon>s', () => {
    expect(JSON.parse(read('app.webmanifest'))).toEqual({
      name: 'Qat Shop',
      short_name: 'Qat Shop',
      description: 'A small shop built with Qat',
      lang: 'en',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#2b6cb0',
      background_color: '#2b6cb0',
      icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
    })
  })

  it('index.html links the manifest and registers the worker in an inline script that csp.json allows by hash and nonce', () => {
    const html = read('index.html')
    expect(html).toContain('<link rel="manifest" href="/app.webmanifest">')
    expect(html).toContain(`<script nonce="__QAT_CSP_NONCE__">${REGISTER}</script>`)
    const hash = `'sha256-${createHash('sha256').update(REGISTER).digest('base64')}'`
    const csp = JSON.parse(read('csp.json'))
    expect(csp.directives['script-src']).toContain(hash)
    expect(csp.policy).not.toContain('unsafe-')
    // SRI unchanged: every script and stylesheet still carries its hash
    for (const tag of html.match(/<(script|link)\b[^>]*(src|href)="\/assets\/[^"]+"[^>]*>/g) ?? []) expect(tag).toMatch(/integrity="sha384-/)
  })

  it('precaches the entry route set (shell, home, their CSS), not the other routes; every built file has its SRI', () => {
    const sw = read('sw.js')
    const pre: string[] = JSON.parse(/const PRECACHE = (\[.*?\])\.map\(at\)/.exec(sw)![1]) // (paths of dist/, under the worker's BASE)
    const home = r.routes!.find((x) => x.path === '/')!
    for (const f of home.files) expect(pre).toContain('/assets/' + f)
    expect(pre).toEqual(expect.arrayContaining(['/', '/offline.html', '/app.webmanifest', '/icon.svg', expect.stringMatching(/^\/assets\/home-.*\.css$/), expect.stringMatching(/^\/assets\/global-.*\.css$/)]))
    expect(pre.filter((u) => /\/assets\/(list|detail|catalog|cart|checkout|done|contact)-/.test(u))).toEqual([])
    const sri: Record<string, string> = JSON.parse(/const SRI = Object\.fromEntries\(Object\.entries\((\{.*?\})\)\.map/.exec(sw)![1])
    for (const [url, hash] of Object.entries(sri)) expect(hash).toBe('sha384-' + createHash('sha384').update(readFileSync(join(dist, url))).digest('base64'))
    expect(Object.keys(sri).filter((u) => u.endsWith('.js')).length).toBe(r.chunks.length)
    // the offline page: the app's title and stylesheet, no inline script or style (csp.json covers it)
    const offline = read('offline.html')
    expect(offline).toMatch(/<title>Offline · Qat Shop<\/title>/)
    expect(offline).toMatch(/<link rel="stylesheet" href="\/assets\/global-/)
    expect(offline).not.toMatch(/<script|<style/)
  })

  it('without --pwa nothing changes: no worker, manifest or offline page, no registration', () => {
    for (const f of ['sw.js', 'app.webmanifest', 'offline.html']) expect(existsSync(join(plain, f))).toBe(false)
    const html = readFileSync(join(plain, 'index.html'), 'utf8')
    expect(html).not.toContain('serviceWorker')
    expect(html).not.toContain('rel="manifest"')
    // the same page, but for the two additions — and its small global sheet, which is in the page
    // here and a file with --pwa (the offline page names it, and holds no inline style: D362)
    const sheets = (/** @type {string} */ page: string) => page.replace(/<link rel="stylesheet"[^>]*>|<style[^>]*>[\s\S]*?<\/style>/g, '')
    expect(sheets(read('index.html').replace('<link rel="manifest" href="/app.webmanifest">', '').replace(`<script nonce="__QAT_CSP_NONCE__">${REGISTER}</script>`, ''))).toBe(sheets(html))
    expect(html).not.toContain('rel="stylesheet"')
  })
})

describe('pwaPage / writePWA conventions', () => {
  const app = join(process.cwd(), 'packages/toolchain/test/.out/pwa-own')
  it('the app’s own <link rel=manifest> and offline.html win', () => {
    rmSync(app, { recursive: true, force: true })
    mkdirSync(join(app, 'dist'), { recursive: true })
    const html = '<!doctype html><html><head><title>Own</title><link rel="manifest" href="/my.webmanifest"></head><body></body></html>'
    writeFileSync(join(app, 'index.html'), html)
    writeFileSync(join(app, 'offline.html'), '<!doctype html><title>Mine</title><p>Offline, my way</p>')
    writeFileSync(join(app, 'dist/my.webmanifest'), '{}')
    const page = pwaPage(html)
    expect(page.match(/rel="manifest"/g)!.length).toBe(1)
    expect(page).toContain('<script>' + REGISTER + '</script></head>')
    writeFileSync(join(app, 'dist/index.html'), page)
    const w = writePWA({ root: app, outDir: join(app, 'dist'), routes: [], manifest: {} })
    expect(existsSync(join(app, 'dist/app.webmanifest'))).toBe(false)
    expect(readFileSync(join(app, 'dist/offline.html'), 'utf8')).toContain('Offline, my way')
    expect(w.precache).toEqual(['/', '/offline.html', '/my.webmanifest'])
  })
  it('route patterns match as the router does', () => {
    const re = (p: string) => new RegExp(routeRegExp(p))
    expect(re('/products/:id').test('/products/3')).toBe(true)
    expect(re('/products/:id').test('/products/3/x')).toBe(false)
    expect(re('/products').test('/products/')).toBe(true)
    expect(re('/pay/**').test('/pay/a/b')).toBe(true)
    expect(re('/').test('/x')).toBe(false)
  })
})

describe('the generated service worker', () => {
  const BASE = 'http://app.test'
  const abs = (u: string) => new URL(u, BASE).href
  const make = (fetcher: (req: Request) => Promise<Response>) => {
    const stores = new Map<string, Map<string, Response>>()
    const keyOf = (q: any) => abs(typeof q === 'string' ? q : q.url)
    const cache = (name: string) => {
      const m = stores.get(name) ?? stores.set(name, new Map()).get(name)!
      return {
        match: async (q: any) => m.get(keyOf(q))?.clone(),
        put: async (q: any, res: Response) => void m.set(keyOf(q), res),
        addAll: async (qs: Request[]) => {
          for (const q of qs) fetched.push(q), m.set(keyOf(q), await fetcher(q))
        },
      }
    }
    const listeners: Record<string, (e: any) => void> = {}
    const fetched: Request[] = []
    class Req extends Request {
      constructor(u: any, init?: RequestInit) {
        super(typeof u === 'string' ? abs(u) : u, init)
      }
    }
    const self = { addEventListener: (t: string, fn: any) => (listeners[t] = fn), registration: { active: null }, skipWaiting: async () => {}, clients: { claim: async () => {} }, navigator: {} }
    const sandbox = {
      self,
      location: { origin: BASE },
      caches: { open: async (n: string) => cache(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) },
      fetch: async (q: any, init?: RequestInit) => {
        const req = q instanceof Request && !init ? q : new Req(typeof q === 'string' ? q : q.url, init)
        fetched.push(req)
        return fetcher(req)
      },
      Request: Req,
      Response,
      Headers,
      URL,
      Date,
      Promise,
      Number,
      String,
      RegExp,
    }
    const code = worker({
      version: 'test',
      precache: ['/', '/offline.html', '/assets/main-a.js'],
      sri: { '/assets/main-a.js': 'sha384-main', '/assets/list-b.js': 'sha384-list' },
      routes: [
        [routeRegExp('/'), ['/assets/main-a.js']],
        [routeRegExp('/products'), ['/assets/main-a.js', '/assets/list-b.js']],
      ],
    })
    runInNewContext(code, sandbox)
    const dispatch = async (type: string, e: any) => {
      let res: Promise<any> | undefined
      listeners[type]({ ...e, waitUntil: (p: Promise<any>) => (res = p), respondWith: (p: Promise<any>) => (res = p) })
      return res && (await res)
    }
    const nav = (path: string) => dispatch('fetch', { request: { url: abs(path), method: 'GET', mode: 'navigate', headers: new Headers() } })
    const get = (path: string, headers: Record<string, string> = {}) => dispatch('fetch', { request: new Req(path, { headers }) })
    return { stores, fetched, dispatch, nav, get }
  }
  const page = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } })

  it('install precaches with each file’s SRI hash; offline, a route whose set is cached gets the shell, another the offline page', async () => {
    let online = true
    const sw = make(async (q) => {
      if (!online) throw new TypeError('offline')
      return new URL(q.url).pathname === '/offline.html' ? page('offline') : page('shell ' + new URL(q.url).pathname)
    })
    await sw.dispatch('install', {})
    expect(sw.fetched.map((q) => [new URL(q.url).pathname, q.integrity, q.cache])).toEqual([
      ['/', '', 'reload'],
      ['/offline.html', '', 'reload'],
      ['/assets/main-a.js', 'sha384-main', 'reload'],
    ])
    online = false
    expect(await (await sw.nav('/')).text()).toBe('shell /')
    expect(await (await sw.nav('/products')).text()).toBe('offline') // list-b.js not cached
    expect(await (await sw.nav('/nowhere')).text()).toBe('offline')
    // the products chunk fetched once online (cache first after that): the route opens offline
    online = true
    await sw.get('/assets/list-b.js')
    expect(sw.fetched.at(-1)!.integrity).toBe('sha384-list')
    online = false
    expect(await (await sw.nav('/products')).text()).toBe('shell /')
    const n = sw.fetched.length
    await sw.get('/assets/list-b.js')
    expect(sw.fetched.length).toBe(n) // from the cache
  })

  it('a load GET (x-qat-stale): fresh within stale from the cache, then the network, the cache when offline; the header never leaves', async () => {
    let online = true
    let version = 0
    const sw = make(async (q) => {
      if (!online) throw new TypeError('offline')
      return new Response(JSON.stringify({ version: ++version, header: q.headers.get('x-qat-stale') }))
    })
    const read = async (stale: string) => (await sw.get('/api/hours', { 'x-qat-stale': stale })).json()
    expect(await read('60000')).toEqual({ version: 1, header: null })
    expect(await read('60000')).toEqual({ version: 1, header: null }) // fresh: no request
    expect(await read('0')).toEqual({ version: 2, header: null }) // stale 0: always the network
    online = false
    expect(await read('0')).toEqual({ version: 2, header: null }) // offline: the cache
    expect(sw.fetched.length).toBe(3)
    // an untagged GET (not a load's) is not the worker's business
    expect(await sw.get('/api/other')).toBeUndefined()
  })
  it('a load GET the server marks no-store is never kept: each read is the network, and offline there is none', async () => {
    let online = true
    let version = 0
    const sw = make(async () => {
      if (!online) throw new TypeError('offline')
      return new Response(JSON.stringify({ version: ++version }), { headers: { 'cache-control': 'private, no-store' } })
    })
    const read = async () => (await sw.get('/api/me', { 'x-qat-stale': '60000' })).json()
    expect(await read()).toEqual({ version: 1 })
    expect(await read()).toEqual({ version: 2 })
    online = false
    await expect(read()).rejects.toThrow('offline')
  })
})
