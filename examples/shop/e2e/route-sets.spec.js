// Exact per-route sets (additions §6.2.1), checked against the network: on each route, opened
// directly, the browser loads exactly the chunks dist/report.json lists for it — nothing outside the
// set — and every chunk of the set is preloaded (a <link rel=modulepreload>, from index.html or
// added by the preload helper when the route's page is imported), not found one import at a time.
// The router's viewport prefetch loads other routes' sets on purpose, so it is turned off here
// (no IntersectionObserver); a navigation then adds only the next route's chunks. And no file is
// requested twice (a preload the import does not reuse would be).
// Runs against `qatjs compress` + `qatjs preview` (QAT_SERVER=preview), at the root or under a base
// (QAT_BASE=/shop/: report.json's files are dist/-relative, the browser asks for them under the base).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BASE, expect, test } from './test.js'

test.skip(process.env.QAT_SERVER !== 'preview', 'the route sets are what qatjs compress writes')

const dist = join(import.meta.dirname, '../dist')
const report = () => JSON.parse(readFileSync(join(dist, 'report.json'), 'utf8'))
/** a route's chunk files, as the browser requests them */
const setOf = (/** @type {any} */ r, /** @type {string} */ path) => {
  const files = new Map(r.chunks.map((/** @type {any} */ c) => [c.name, BASE + c.file]))
  const route = r.routes.find((/** @type {any} */ x) => x.path === path)
  expect(route, `report.json has ${path}`).toBeTruthy()
  return new Set(route.chunks.map((/** @type {string} */ c) => files.get(c)))
}

async function open(/** @type {import('@playwright/test').Page} */ page) {
  /** @type {string[]} */ const requested = []
  await page.addInitScript(() => {
    // (no viewport prefetch: it loads the sets of the links in view, by design)
    // @ts-ignore
    delete window.IntersectionObserver
  })
  page.on('request', (req) => {
    const u = new URL(req.url())
    // (every script of the origin: one asked for outside the base is not in the set either)
    if (u.hostname === 'localhost' && u.pathname.endsWith('.js')) requested.push(u.pathname)
  })
  return requested
}
const preloaded = (/** @type {import('@playwright/test').Page} */ page) =>
  page.evaluate(() => [...document.querySelectorAll('link[rel=modulepreload], script[type=module][src]')].map((l) => new URL(/** @type {any} */ (l).href ?? /** @type {any} */ (l).src).pathname))

const ROUTES = /** @type {[string, string, string][]} */ ([
  ['/', '/', '.home'],
  ['/products', '/products', 'h1'],
  ['/products/:id', '/products/3', 'h1'],
  ['/cart', '/cart', 'h1'],
  ['/contact', '/contact', 'h1'],
])

for (const [path, url, ready] of ROUTES)
  test(`${path}: the network loads exactly its set, and every chunk of it is preloaded`, async ({ page }) => {
    const requested = await open(page)
    await page.goto(url)
    await page.locator(ready).first().waitFor()
    await page.waitForLoadState('networkidle')
    const set = setOf(report(), path)
    const got = new Set(requested)
    expect(requested.filter((f, i) => requested.indexOf(f) !== i), 'requested twice (a preload the import did not reuse)').toEqual([])
    expect([...got].filter((f) => !set.has(f)), 'loaded, not in the route set').toEqual([])
    expect([...set].filter((f) => !got.has(f)), 'in the route set, never loaded').toEqual([])
    const pre = new Set(await preloaded(page))
    expect([...set].filter((f) => !pre.has(f)), 'in the route set, not preloaded').toEqual([])
  })

test('a navigation loads only what the next route needs, and preloads it', async ({ page }) => {
  const requested = await open(page)
  await page.goto('/')
  await page.locator('.home').first().waitFor()
  await page.waitForLoadState('networkidle')
  const r = report()
  const first = setOf(r, '/')
  requested.length = 0
  await page.getByRole('link', { name: /products/i }).first().click()
  await expect(page).toHaveURL(/\/products$/)
  await page.locator('h1').first().waitFor()
  await page.waitForLoadState('networkidle')
  const next = setOf(r, '/products')
  expect(requested.filter((f) => !next.has(f)), 'loaded, not in /products’s set').toEqual([])
  expect([...next].filter((f) => !first.has(f) && !requested.includes(f)), 'in /products’s set, never loaded').toEqual([])
  const pre = new Set(await preloaded(page))
  expect([...next].filter((f) => !pre.has(f)), 'not preloaded').toEqual([])
})
