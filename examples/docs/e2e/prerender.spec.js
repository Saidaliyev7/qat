// Every prerendered route serves meaningful HTML without JavaScript, and becomes the app with it
// (verify-prerender.mjs checks the same in depth: no layout shift, no errors, live navigation).
import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { SITE, fileOf, routes } from '../prerender.mjs'
import { COMPONENTS } from '../src/data/components.js'

/** the sidebar's links: every docs/*.md, qat/ui's index (its pages too, on a qat/ui page), the two playgrounds, the benchmark and the agents pages */
const LINKS = readdirSync(new URL('../../../docs/', import.meta.url)).filter((f) => f.endsWith('.md')).length + 1 + 4

const list = routes()

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })
  for (const route of list)
    test(`${route} is a page`, async ({ page }) => {
      const res = await page.goto(route)
      expect(res.status()).toBe(200)
      const h1 = await page.locator('h1').first().textContent()
      expect(h1.trim().length).toBeGreaterThan(1)
      expect((await page.locator('main').first().innerText()).length).toBeGreaterThan(200)
      expect(await page.title()).toMatch(/Qat/)
      expect(await page.locator('meta[name="description"]').getAttribute('content')).toMatch(/\w{4}/)
      // the navigation works as plain links (the landing page has the top bar's instead)
      if (route === '/') expect(await page.locator('.top-nav a').count()).toBe(5)
      else expect(await page.locator('nav.sidebar a').count()).toBe(LINKS + (route.startsWith('/ui') ? COMPONENTS.length : 0))
      const html = readFileSync(fileOf(route), 'utf8')
      expect(html).toContain('<h1')
    })
})

test('a docs page names its canonical address in the server’s HTML: one link, chosen by {if} in <Head> (Phase 12 A5, D308)', async ({ request }) => {
  for (const [route, canonical] of [['/docs', '/docs'], ['/state', '/state'], ['/v/0.9/state', '/state']]) {
    const html = await (await request.get(route)).text()
    const links = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1])
    expect(links, route).toEqual([canonical])
  }
})

test('sitemap.xml lists every route, each one a page; robots.txt points at it', async ({ request }) => {
  const xml = await (await request.get('/sitemap.xml')).text()
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname)
  expect(locs.sort()).toEqual([...list].sort())
  for (const path of locs) expect((await request.get(path)).status(), path).toBe(200)
  expect(await (await request.get('/robots.txt')).text()).toContain(`Sitemap: ${SITE}/sitemap.xml`)
})

test('an unknown address is the 404 page with a 404 status (dist/404.html)', async ({ request }) => {
  const res = await request.get('/no-such/page')
  expect(res.status()).toBe(404)
  expect(await res.text()).toContain('<meta name="robots" content="noindex"')
})

test('with JavaScript, a prerendered page becomes the app in place (one copy, no shift)', async ({ page }) => {
  await page.addInitScript(() => {
    globalThis.__cls = 0
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (globalThis.__cls += e.value))).observe({ type: 'layout-shift', buffered: true })
  })
  await page.goto('/federation#developing-a-remote')
  await page.waitForFunction(() => document.querySelectorAll('h1').length === 1 && document.querySelectorAll('header.top').length === 1)
  await page.waitForLoadState('networkidle')
  expect(await page.evaluate(() => globalThis.__cls)).toBeLessThan(0.01)
  await expect(page.locator('#developing-a-remote')).toBeAttached()
  await page.locator('button[data-theme-mode]').click() // live
  await expect(page.locator('button[data-theme-mode]')).toHaveAttribute('data-theme-mode', 'light')
})
