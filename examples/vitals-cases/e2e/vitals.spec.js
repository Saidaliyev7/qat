// @qatjs/vitals in Chrome (Phase 7a): the beacons a two-route visit sends, their shape, and the
// same-origin rule.
import { expect, test } from '@playwright/test'

/** every beacon to /vitals, parsed; the endpoint answers 204 */
async function beacons(page) {
  const seen = []
  await page.route('**/vitals', (route) => {
    const r = route.request()
    seen.push({ method: r.method(), type: r.headers()['content-type'], body: JSON.parse(r.postData()) })
    return route.fulfill({ status: 204 })
  })
  return seen
}
/** what a tab switch does: the page becomes hidden */
const hide = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  })
const METRICS = ['TTFB', 'LCP', 'CLS', 'INP']

test('two routes produce two entries keyed by route pattern, identifier-free', async ({ page }) => {
  const seen = await beacons(page)
  await page.goto('/?utm=campaign')
  await expect(page.locator('h1')).toHaveText('Home')
  // the largest paint is reported once the page has painted
  await page.evaluate(() => new Promise((r) => new PerformanceObserver(r).observe({ type: 'largest-contentful-paint', buffered: true })))
  await page.getByRole('link', { name: 'Product 7' }).click()
  await expect(page.locator('h1')).toHaveText('Product')
  // the route changed: the previous route's entry is sent
  await expect.poll(() => seen.length).toBe(1)
  await page.getByRole('button', { name: /Slow/ }).click()
  await expect(page.getByRole('button')).toHaveText('Slow (1)')
  // (the interaction's timing entry arrives after the next paint)
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 100))))
  await hide(page)
  await expect.poll(() => seen.length).toBe(2)

  for (const b of seen) {
    expect(b.method).toBe('POST')
    expect(b.type).toMatch(/^text\/plain/)
    expect([b.body.$schema, b.body.version]).toEqual(['https://qat.dev/schema/vitals/v1.json', 1])
    for (const k of Object.keys(b.body)) expect(['$schema', 'version', 'route', ...METRICS]).toContain(k)
    for (const m of METRICS) if (m in b.body) expect(typeof b.body[m]).toBe('number')
  }
  expect(seen.map((b) => b.body.route)).toEqual(['/', '/products/:id'])
  // the first route has the page load's metrics; the second the slow interaction
  expect(seen[0].body.TTFB).toBeGreaterThan(0)
  expect(seen[0].body.LCP).toBeGreaterThan(0)
  expect(seen[1].body.INP).toBeGreaterThanOrEqual(100)
  expect(seen[1].body).not.toHaveProperty('TTFB')
  // no URL, query or id anywhere
  expect(JSON.stringify(seen)).not.toMatch(/utm|campaign|ref=|mail|\/7|localhost/)
})

test('a cross-origin endpoint throws at setup; a same-origin URL does not', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Home')
  const tryEndpoint = (endpoint) =>
    page.evaluate((endpoint) => {
      try {
        globalThis.__vitals({ endpoint })
        return 'ok'
      } catch (e) {
        return e.message
      }
    }, endpoint)
  expect(await tryEndpoint('https://collector.example/vitals')).toBe('@qatjs/vitals: the endpoint must be same-origin: https://collector.example/vitals')
  expect(await tryEndpoint('//collector.example/vitals')).toMatch(/must be same-origin/)
  expect(await tryEndpoint(new URL('/vitals', page.url()).href)).toBe('ok')
})
