// `qatjs compress --base` (7b §9): every URL the build writes is under the base (or relative), so
// the app serves from a subdirectory; `qatjs preview` serves it there. The router side is
// base-router.test.ts; the shop's e2e suite runs under /shop/ (QAT_BASE=/shop/, examples/shop).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { baseOf, baseOfBuild, cssURLs, fileOf, publicURLs, urlOf } from '../src/base.js'
import { compress } from '../src/compress.js'
import { preview } from '../src/preview.js'

const shop = join(process.cwd(), 'examples/shop')
const tmp = join(process.cwd(), 'packages/toolchain/test/.out/base')
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
/** every src/href of a page */
const urls = (html: string) => [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map((m) => m[1])

describe('the base', () => {
  it('--base, else package.json#qat.base, else /; normalized to a path with a trailing slash', () => {
    mkdirSync(tmp, { recursive: true })
    writeFileSync(join(tmp, 'package.json'), JSON.stringify({ qat: { base: '/docs' } }))
    expect(baseOf(tmp)).toBe('/docs/')
    expect(baseOf(tmp, '/shop')).toBe('/shop/')
    expect(baseOf(shop)).toBe('/')
    expect(['', '.', './'].map((b) => baseOf(tmp, b))).toEqual(['./', './', './'])
    expect(baseOf(tmp, '/a//b')).toBe('/a/b/')
  })
  it('a URL, a path without its slash, `..` or a quote is refused, with the fix', () => {
    expect(() => baseOf(tmp, 'https://cdn.example/app/')).toThrow(/a path on the page's own origin/)
    expect(() => baseOf(tmp, '//cdn.example/app/')).toThrow(/not a URL/)
    expect(() => baseOf(tmp, 'shop')).toThrow(/start it with \/ \("\/shop"\)/)
    expect(() => baseOf(tmp, '/a/../b')).toThrow(/only path segments/)
    expect(() => baseOf(tmp, '/a"b')).toThrow(/only path segments/)
    writeFileSync(join(tmp, 'package.json'), JSON.stringify({ qat: { base: 1 } }))
    expect(() => baseOf(tmp)).toThrow(/must be a string/)
  })
  it('URLs of dist/ files, and back', () => {
    expect([urlOf('/', 'assets/a.js'), urlOf('/shop/', 'assets/a.js'), urlOf('./', '/icon.svg')]).toEqual(['/assets/a.js', '/shop/assets/a.js', './icon.svg'])
    expect([fileOf('/shop/', '/shop/assets/a.js?x'), fileOf('/shop/', '/assets/a.js'), fileOf('/', '//cdn/a.js'), fileOf('./', './assets/a.js')]).toEqual(['assets/a.js', null, null, 'assets/a.js'])
    expect([baseOfBuild('<script type="module" src="/shop/assets/main-x.js"></script>'), baseOfBuild('<script type="module" src="./assets/main-x.js">'), baseOfBuild('<p>')]).toEqual(['/shop/', '/', '/'])
  })
  it('index.html and CSS: root-absolute URLs of public/ files get the base; any other URL is left as written', () => {
    const pub = join(tmp, 'public')
    mkdirSync(join(pub, 'fonts'), { recursive: true })
    writeFileSync(join(pub, 'icon.svg'), '<svg/>')
    writeFileSync(join(pub, 'fonts/a.woff2'), '')
    const html = '<link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/css/server.css"><a href="/api/x">x</a><img src=\'/icon.svg?v=2\'>'
    expect(publicURLs(html, '/shop/', pub)).toBe('<link rel="icon" href="/shop/icon.svg"><link rel="stylesheet" href="/css/server.css"><a href="/api/x">x</a><img src=\'/shop/icon.svg?v=2\'>')
    expect(publicURLs(html, '/', pub)).toBe(html)
    const css = '@font-face{src:url(/fonts/a.woff2)}a{background:url("/icon.svg")}b{background:url(/api/img)}c{background:url(//cdn/x.png)}'
    expect(cssURLs(css, '/shop/', pub)).toBe('@font-face{src:url(/shop/fonts/a.woff2)}a{background:url("/shop/icon.svg")}b{background:url(/api/img)}c{background:url(//cdn/x.png)}')
    // (relative: from the stylesheet's own directory — a file in assets/, or index.html's inline style)
    expect(cssURLs(css, './', pub)).toContain('url(../fonts/a.woff2)')
    expect(cssURLs(css, './', pub, '')).toContain('url(./fonts/a.woff2)')
  })
})

describe('qatjs compress --base /shop/ (examples/shop, with --pwa)', () => {
  const out = '.out/compress-shop-base'
  const dist = join(shop, out)
  let server: Awaited<ReturnType<typeof preview>>
  beforeAll(async () => {
    await compress({ root: shop, out, base: '/shop/', pwa: true, log: null })
    server = await preview({ root: shop, out, port: 0, log: null })
  }, 30_000)
  afterAll(async () => {
    await server?.close()
    rmSync(dist, { recursive: true, force: true })
  })

  it('index.html: every script, preload, stylesheet, icon and the manifest are under the base, and each names a built file', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
    expect(html).toMatch(/<script type="module" src="\/shop\/assets\/main-[\w-]{8}\.js" integrity="sha384-/)
    expect(html).toMatch(/<link rel="modulepreload" href="\/shop\/assets\/qat-[\w-]{8}\.js" integrity="sha384-/)
    expect(html).toMatch(/<link rel="stylesheet" href="\/shop\/assets\/global-[\w-]{8}\.css" integrity="sha384-/)
    expect(html).toContain('<link rel="icon" href="/shop/icon.svg"')
    expect(html).toContain('<link rel="manifest" href="/shop/app.webmanifest">')
    expect(html).toContain('register("/shop/sw.js")')
    for (const u of urls(html)) expect(existsSync(join(dist, fileOf('/shop/', u) ?? 'missing:' + u)), `${u} (dist/: ${readdirSync(dist).join(', ')}; public/: ${existsSync(join(shop, 'public')) ? readdirSync(join(shop, 'public')).join(', ') : 'none'})`).toBe(true)
    expect(html).not.toMatch(/"\/(assets|icon|app\.webmanifest|sw\.js)/)
  })
  it('the import map: an integrity entry under the base for every lazy chunk', () => {
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
    const keys = Object.keys(JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)![1]).integrity)
    expect(keys.length).toBeGreaterThan(5)
    for (const k of keys) expect(k).toMatch(/^\/shop\/assets\/[\w-]+\.js$/)
  })
  it('the route table, to.* links, redirects and import.meta.env.BASE_URL carry the base; chunks import each other relatively', () => {
    const js = files(join(dist, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(js).toContain('"/shop/"') // the table's top-level key (and BASE_URL)
    expect(js).toContain('/shop/products')
    expect(js).toContain('/shop/cart') // the guard's redirect
    expect(js).not.toMatch(/from"\/assets|import\("\/assets/)
  })
  it('--pwa: the worker is the base’s, its manifest starts there', () => {
    const sw = readFileSync(join(dist, 'sw.js'), 'utf8')
    expect(sw).toContain('const BASE = "/shop/"')
    const manifest = JSON.parse(readFileSync(join(dist, 'app.webmanifest'), 'utf8'))
    expect(manifest).toMatchObject({ start_url: '/shop/', scope: '/shop/', icons: [{ src: '/shop/icon.svg' }] })
    expect(readFileSync(join(dist, 'offline.html'), 'utf8')).toContain('<a href="/shop/">Home</a>')
  })
  it('qatjs preview serves the build under its base: / redirects there, a path outside it is a 404', async () => {
    const main = /src="\/shop\/(assets\/main-[^"]+)"/.exec(readFileSync(join(dist, 'index.html'), 'utf8'))![1]
    const get = (p: string) => fetch(server.url + p, { redirect: 'manual' })
    expect((await get('/shop/products/3')).headers.get('content-type')).toMatch(/text\/html/)
    expect(await (await get('/shop')).text()).toContain('<div id="app">')
    expect((await get('/shop/' + main)).headers.get('content-type')).toBe('text/javascript')
    const root = await get('/')
    expect([root.status, root.headers.get('location')]).toEqual([302, '/shop/'])
    expect((await get('/' + main)).status).toBe(404)
  })
})

describe('qatjs compress --base ./ (relative URLs)', () => {
  const out = '.out/compress-shop-relative'
  const dist = join(shop, out)
  afterAll(() => rmSync(dist, { recursive: true, force: true }))

  it('the page references ./assets/…; the route prefix is read in the browser from the routes chunk', async () => {
    await compress({ root: shop, out, base: './', log: null })
    const html = readFileSync(join(dist, 'index.html'), 'utf8')
    expect(html).toMatch(/<script type="module" src="\.\/assets\/main-[\w-]{8}\.js" integrity="sha384-/)
    expect(html).toContain('href="./icon.svg"')
    for (const k of Object.keys(JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)![1]).integrity)) expect(k).toMatch(/^\.\/assets\//)
    const js = files(join(dist, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(js).toMatch(/new URL\([`"]\.\.[`"],import\.meta\.url\)\.pathname\.slice\(0,-1\)/)
  }, 30_000)
  it('server-rendered routes need an absolute base', async () => {
    process.env.QAT_MODE = 'server'
    try {
      await expect(compress({ root: shop, out, base: './', log: null })).rejects.toThrow(/relative base \(\.\/\) cannot serve server-rendered routes/)
    } finally {
      delete process.env.QAT_MODE
    }
  }, 30_000)
})
