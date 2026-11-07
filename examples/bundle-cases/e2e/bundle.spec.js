// Phase 7b's bundler mechanisms in a browser (additions §6.2.1): locale-split message chunks are
// fetched per route and per active locale; an audience build has no trace of the routes it removed;
// the shaken date formatter still formats.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { freePort } from '../../../scripts/test/free-port.mjs'

const dist = new URL('../dist/', import.meta.url)
const i18n = () => JSON.parse(readFileSync(new URL('i18n.json', dist), 'utf8'))
/** the message files a page fetches, as dist/ paths ('assets/i18n/home.en-….json') */
function messageRequests(page) {
  const seen = []
  page.on('request', (r) => {
    const p = new URL(r.url()).pathname
    if (p.startsWith('/assets/i18n/')) seen.push(p.slice(1))
  })
  return seen
}

test('a route downloads only its own keys, for the active locale; switching locale loads the other chunks', async ({ page }) => {
  const { routes } = i18n()
  // (the router preloads the modules of links in view, and with them their messages: see the next test)
  await page.addInitScript(() => delete globalThis.IntersectionObserver)
  const seen = messageRequests(page)
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Welcome')
  await expect(page.getByRole('link', { name: 'About' })).toBeVisible()
  // the shell's and the home page's English files, nothing else (no about, no az)
  expect(seen.sort()).toEqual([...routes['/'].en].sort())
  expect(seen.every((f) => /\.en-/.test(f))).toBe(true)
  const home = JSON.parse(readFileSync(new URL(routes['/'].en.find((f) => f.includes('/home.')), dist), 'utf8'))
  expect(Object.keys(home.messages).sort()).toEqual(['home.title', 'home.today'].sort())

  // switching: the az files of the chunks loaded so far, and the text follows
  seen.length = 0
  await page.getByRole('button', { name: 'Azərbaycanca' }).click()
  await expect(page.locator('h1')).toHaveText('Xoş gəlmisiniz')
  await expect(page.getByRole('link', { name: 'Haqqımızda' })).toBeVisible()
  expect(seen.sort()).toEqual([...routes['/'].az].sort())

  // a new route: its own az file only (the shell's is already in)
  seen.length = 0
  await page.getByRole('link', { name: 'Haqqımızda' }).click()
  await expect(page.locator('h1')).toHaveText('Biz kimik')
  expect(seen).toEqual(routes['/about'].az.filter((f) => f.includes('/about.')))
  // the shaken formatter kept the az month names this page asks for
  await expect(page.getByTestId('founded')).toHaveText('1 Yanvar 2026')
})

test('links in view preload their routes, messages included: still the active locale only', async ({ page }) => {
  const { routes } = i18n()
  const seen = messageRequests(page)
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Welcome')
  const inView = new Set([...routes['/'].en, ...routes['/about'].en, ...routes['/reports'].en])
  await expect.poll(() => seen.length).toBeGreaterThan(routes['/'].en.length)
  expect(seen.every((f) => inView.has(f))).toBe(true)
  expect(seen.some((f) => f.includes('/admin.'))).toBe(false) // (no link to /admin on this page)
})

test('the message files are fetched with their SRI hash: a tampered one is refused', async ({ page }) => {
  const { routes } = i18n()
  const target = routes['/'].en.find((f) => f.includes('/home.'))
  await page.route('**/' + target, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ messages: { 'home.title': 'tampered' } }) }))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await expect.poll(() => errors.join('\n')).toMatch(/integrity|SRI|digest/i)
  await expect(page.getByText('tampered')).toHaveCount(0)
})

test('the officer build: /reports is there, /admin is a page it does not have', async ({ page }) => {
  await page.goto(`http://localhost:${freePort('bundle-officer')}/reports`)
  await expect(page.locator('h1')).toHaveText('Reports')
  await page.goto(`http://localhost:${freePort('bundle-officer')}/admin`)
  await expect(page.locator('h1')).toHaveText('Not found')
  // and the full build has it
  await page.goto('/admin')
  await expect(page.locator('h1')).toHaveText('Administration')
  await expect(page.getByRole('row')).toHaveCount(2)
})

test('qatjs dev has no chunks: the helper reads the whole dictionary, the text is the same', async ({ page }) => {
  const seen = []
  page.on('request', (r) => seen.push(new URL(r.url()).pathname))
  await page.goto(`http://localhost:${freePort('bundle-dev')}/about`)
  await expect(page.locator('h1')).toHaveText('About us')
  await page.getByRole('button', { name: 'Azərbaycanca' }).click()
  await expect(page.locator('h1')).toHaveText('Biz kimik')
  expect(seen.filter((p) => p.startsWith('/locales/'))).toEqual(['/locales/en.json', '/locales/az.json'])
  // (unbuilt, tiny-date has every table)
  await expect(page.getByTestId('founded')).toHaveText('1 Yanvar 2026')
})
