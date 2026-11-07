// `qatjs compress --pwa` (additions §6.2): the shop built into dist-pwa/ with the route-aware service
// worker, served by `qatjs preview`. Offline: the precached entry route and a route visited online
// open, an unvisited one gets the offline page; a load's GET is answered from the worker's cache
// within its `stale`; the manifest comes from index.html; SRI and the strict CSP keep working; the
// offline form cases replay through the worker's Background Sync as well as the `online` event.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { at, BASE, expect, test, under } from './test.js'
import { compress } from '../../../packages/toolchain/src/compress.js'
import { preview } from '../../../packages/toolchain/src/preview.js'
import { conflict, open, queueAndReplay, send, server } from './offline-form.cases.js'

test.skip(process.env.QAT_SERVER !== 'preview', 'the --pwa build is what qatjs compress writes')

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist-pwa')
const PORT = 4176
let previewed
test.beforeAll(async () => {
  await compress({ root, out: 'dist-pwa', pwa: true, base: BASE, log: null })
  previewed = await preview({ root, out: 'dist-pwa', port: PORT, log: null })
})
test.afterAll(() => previewed?.close())
test.use({ baseURL: `http://localhost:${PORT}` })

/** the worker is installed and controls the page */
async function controlled(page) {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
}
const sw = () => readFileSync(join(dist, 'sw.js'), 'utf8')
// (the paths of dist/: the worker puts them under its base)
const precache = () => JSON.parse(/const PRECACHE = (\[.*?\])/.exec(sw())[1])

test('--pwa offline: the precached route and a runtime-cached one open, an uncached one gets the offline page', async ({ page, context }) => {
  // the precache is the entry route's set: the shell, the home page, their CSS; not the catalog
  expect(precache()).toEqual(expect.arrayContaining(['/', '/offline.html', '/app.webmanifest', '/icon.svg', expect.stringMatching(/^\/assets\/home-.*\.js$/), expect.stringMatching(/^\/assets\/shell-.*\.js$/)]))
  expect(precache().filter((u) => /\/assets\/(list|catalog|done)-/.test(u))).toEqual([])
  await page.goto('/')
  await expect(page.locator('.featured li').first()).toBeVisible()
  await controlled(page)
  // a route visited online: its chunks and CSS go into the runtime cache
  await page.locator('header a', { hasText: 'Products' }).click()
  await expect(page.locator('.products .product').first()).toBeVisible()

  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.products .product').first()).toBeVisible()
  await page.goto('/')
  await expect(page.locator('.featured li').first()).toBeVisible()
  await expect(page.locator('header')).toHaveCSS('display', 'flex') // (the global stylesheet, precached)
  await page.goto('/products')
  await expect(page.locator('.products .product')).toHaveCount(5)
  // never visited, its chunk not cached: the offline page, with the app's stylesheet
  await page.goto('/done')
  await expect(page.locator('h1')).toHaveText('You are offline')
  await expect(page).toHaveTitle('Offline · Qat Shop')
  // back online, the same URL is the app again
  await context.setOffline(false)
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.locator('.done, .shell')).not.toHaveCount(0)
  await expect(page.locator('h1')).not.toHaveText('You are offline')
})

test('--pwa: a load’s GET is answered from the worker’s cache within its stale, and offline', async ({ page, context }) => {
  let requests = 0
  await context.route('**/hours.json', (route) => (requests++, route.continue()))
  await page.goto('/')
  await controlled(page)
  await page.goto('/contact')
  await expect(page.locator('.hours')).toContainText('Monday to Friday')
  expect(requests).toBe(1)
  // a new page (the in-memory load cache is gone): within stale (60 s), no request
  await page.reload()
  await expect(page.locator('.hours')).toContainText('Monday to Friday')
  expect(requests).toBe(1)
  // the header the page's fetch carried to the worker never reaches the server
  const headers = []
  await context.unroute('**/hours.json')
  await context.route('**/hours.json', (route) => (headers.push(route.request().headers()), route.continue()))
  await page.evaluate(() => caches.delete('qat-data'))
  await page.reload()
  await expect(page.locator('.hours')).toContainText('Monday to Friday')
  expect(headers.length).toBe(1)
  expect(Object.keys(headers[0])).not.toContain('x-qat-stale')
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.hours')).toContainText('Monday to Friday')
})

test('--pwa: app.webmanifest from index.html (title, description, theme-color, icons)', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('link[rel=manifest]')).toHaveAttribute('href', at('/app.webmanifest'))
  const manifest = await (await page.request.get(at('/app.webmanifest'))).json()
  expect(manifest).toMatchObject({ name: 'Qat Shop', description: 'A small shop built with Qat', theme_color: '#2b6cb0', start_url: BASE, scope: BASE, display: 'standalone', icons: [{ src: at('/icon.svg'), sizes: 'any', type: 'image/svg+xml' }] })
})

test('--pwa: under the strict csp.json, no violation; a changed chunk is refused by the worker as by the page', async ({ page, context }) => {
  const { policy } = JSON.parse(readFileSync(join(dist, 'csp.json'), 'utf8'))
  expect(policy).not.toContain('unsafe-')
  await page.route(
    (url) => url.pathname === '/' || !/\.\w+$/.test(url.pathname),
    async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': policy } })
    },
  )
  // a lazy chunk changed on its way to the page and to the worker (the worker fetches with its SRI hash)
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  const list = Object.keys(JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)[1]).integrity).find((u) => /\/assets\/list-/.test(u))
  await context.route('**' + list, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()) + '\n;globalThis.__tampered = true' })
  })
  const violations = []
  await page.exposeFunction('__violation', (v) => violations.push(v))
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => globalThis.__violation(`${e.violatedDirective} ${e.blockedURI}`)))
  await page.goto('/')
  await expect(page.locator('.featured li').first()).toBeVisible()
  await controlled(page)
  expect(violations).toEqual([])
  // every script and stylesheet still carries its hash
  for (const tag of html.match(new RegExp(`<(script|link)\\b[^>]*(src|href)="${BASE}assets/[^"]+"[^>]*>`, 'g')) ?? []) expect(tag).toMatch(/integrity="sha384-[\w+/=]+"/)
  // the changed chunk: refused, never run, never cached
  await page.locator('header a', { hasText: 'Products' }).click()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => globalThis.__tampered)).toBeUndefined()
  expect(await page.evaluate(async (u) => !!(await (await caches.keys()).reduce(async (hit, k) => (await hit) || (await caches.open(k)).match(u), null)), list)).toBe(false)
})

test('--pwa offline form: two submissions queued, survive a reload, replayed in order (Background Sync or online)', async ({ page, context }) => {
  await page.goto('/')
  await controlled(page)
  await queueAndReplay(page, context, { reload: true })
})

test('--pwa offline form: a replayed 409 is the form error with the server’s message', async ({ page, context }) => {
  await page.goto('/')
  await controlled(page)
  await conflict(page, context)
})

test('--pwa offline form: Background Sync — the worker replays the queue in order with no page open', async ({ page, context }) => {
  const got = await server(context)
  await page.goto('/')
  await controlled(page)
  await open(page)
  await context.setOffline(true)
  await send(page, 'ann@example.com', 'First')
  await send(page, 'ann@example.com', 'Second')
  await expect(page.locator('.queued')).toHaveText(/^2 queued/)
  expect(await page.evaluate(async () => (await navigator.serviceWorker.ready).sync.getTags())).toEqual(['qat-form'])
  await page.close() // (no page left to hear `online`)
  await context.setOffline(false)
  await expect.poll(() => got, { timeout: 15_000 }).toEqual(['First', 'Second'])
  const next = under(await context.newPage())
  await open(next)
  await expect(next.locator('.queued')).toHaveCount(0)
  expect(got).toEqual(['First', 'Second'])
})
