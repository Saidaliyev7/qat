// The HMR matrix (additions §2.4, fix prompt B10/B11) against `qatjs dev` (QAT_SERVER=dev): each test
// edits a source file, waits for the update the page applied (`__qat_hmr`), checks what survived,
// and restores the file. Latency is measured from the file write to the applied update.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

test.skip(process.env.QAT_SERVER !== 'dev', 'HMR runs against qatjs dev')

const src = (f) => fileURLToPath(new URL(`../src/${f}`, import.meta.url))
const originals = new Map()
/** write a new version of `file` (edit: the original → the new text); resolves to the write time */
function edit(file, change) {
  const path = src(file)
  if (!originals.has(path)) originals.set(path, readFileSync(path, 'utf8'))
  const t = Date.now()
  writeFileSync(path, change(originals.get(path)))
  return t
}
/**
 * edit `file` and wait for the update the page applied. The page is first let settle (network
 * idle): right after a load the router's viewport prefetch is still evaluating page modules on the
 * main thread, which would be measured as update latency.
 */
async function swap(page, file, change) {
  await page.waitForLoadState('networkidle')
  return applied(page, edit(file, change))
}
/** the update the page applied after `t` */
async function applied(page, t) {
  await page.waitForFunction((t) => globalThis.__qat_hmr?.sent >= t, t, { timeout: 5000 })
  const h = await page.evaluate(() => globalThis.__qat_hmr)
  expect(h.applied - t, `update applied in < 50 ms (${h.kind})`).toBeLessThan(50)
  timings.push({ test: test.info().title, kind: h.kind, ms: h.applied - t, watch: h.sent - t, server: h.server, wire: h.received - h.sent - h.server, client: h.applied - h.received })
  return h
}
const timings = []
test.afterAll(() => {
  mkdirSync(fileURLToPath(new URL('../test-results', import.meta.url)), { recursive: true })
  writeFileSync(fileURLToPath(new URL('../test-results/hmr-timings.json', import.meta.url)), JSON.stringify(timings, null, 2))
})

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.goto('/')
  // a full reload would drop this
  await page.evaluate(() => (globalThis.__alive = true))
})
test.afterEach(async () => {
  for (const [path, text] of originals) writeFileSync(path, text)
  originals.clear()
  await new Promise((r) => setTimeout(r, 200)) // let the restoring update pass
})

const likes = (page) => page.locator('.likes .count')
const like = async (page, n) => {
  for (let i = 0; i < n; i++) await page.locator('.likes button').click()
  await expect(likes(page)).toHaveText(String(n))
}

test('edit a component’s JSX: the DOM updates, its counter keeps its value, the parent is untouched', async ({ page }) => {
  await like(page, 3)
  await page.evaluate(() => (globalThis.__home = document.querySelector('.home')))
  const h = await swap(page, 'components/likes.qx', (s) => s.replace('<span class="count">', '<span class="count" data-edited="yes">'))
  expect(h.kind).toBe('component')
  await expect(likes(page)).toHaveAttribute('data-edited', 'yes')
  await expect(likes(page)).toHaveText('3')
  expect(await page.evaluate(() => globalThis.__home === document.querySelector('.home') && globalThis.__alive)).toBe(true)
})

test('edit only <style>: the sheet is replaced, nothing re-renders', async ({ page }) => {
  await like(page, 1)
  const mounts = await page.evaluate(() => globalThis.__likes.mounts)
  const h = await swap(page, 'components/likes.qx', (s) => s.replace('font-weight: 600', 'font-weight: 800'))
  expect(h.kind).toBe('style')
  await expect(likes(page)).toHaveCSS('font-weight', '800')
  expect(await page.evaluate(() => globalThis.__likes.mounts)).toBe(mounts)
})

test('edit a store action: cart items are preserved and the new action is live', async ({ page }) => {
  await page.goto('/products/1')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  const count = page.getByRole('link', { name: /^Cart/ })
  await expect(count).toHaveText('Cart (1)')
  const h = await swap(page, 'stores/cart.js', (s) => s.replace('if (line) line.qty += qty', 'if (line) line.qty += qty * 10'))
  expect(h.kind).toBe('module')
  await expect(count).toHaveText('Cart (1)')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(count).toHaveText('Cart (11)')
})

test('rename a state variable: it resets with a toast, the others are preserved', async ({ page }) => {
  await like(page, 2)
  await swap(page, 'components/likes.qx', (s) => s.replaceAll('label', 'caption').replace("state('Like')", "state('Like it')"))
  await expect(page.locator('qat-toast')).toHaveText('state reset: caption')
  await expect(page.locator('.likes button')).toHaveText('Like it')
  await expect(likes(page)).toHaveText('2')
})

test('a syntax error shows the overlay, the app stays interactive; the fix applies without a reload', async ({ page }) => {
  await like(page, 1)
  const t = edit('components/likes.qx', (s) => s.replace('</p>', '</div>'))
  await expect(page.locator('qat-overlay')).toBeAttached()
  expect(await page.locator('qat-overlay').evaluate((o) => o.shadowRoot.textContent)).toContain('/src/components/likes.qx:')
  void t
  await page.locator('.likes button').click()
  await expect(likes(page)).toHaveText('2')
  const h = await swap(page, 'components/likes.qx', (s) => s.replace('<span class="count">', '<span class="count" data-fixed="yes">'))
  expect(h.kind).toBe('component')
  await expect(page.locator('qat-overlay')).toHaveCount(0)
  await expect(likes(page)).toHaveAttribute('data-fixed', 'yes')
  await expect(likes(page)).toHaveText('2')
  expect(await page.evaluate(() => globalThis.__alive)).toBe(true)
})

test('change routes.js: the current page instance is preserved', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.evaluate(() => ((globalThis.__detail = document.querySelector('.detail')), (globalThis.__alive = true)))
  const h = await swap(page, 'routes.js', (s) => s.replace("'/done': page('./pages/done.qx', { mode: 'client' }),", "'/done': page('./pages/done.qx', { mode: 'client' }),\n      '/thanks': page('./pages/done.qx'),"))
  expect(h.kind).toBe('routes')
  await page.waitForTimeout(300) // the re-match navigation
  expect(await page.evaluate(() => globalThis.__detail === document.querySelector('.detail') && globalThis.__alive)).toBe(true)
  await page.evaluate(() => history.pushState({}, '', '/thanks') || dispatchEvent(new PopStateEvent('popstate')))
  await expect(page.locator('main')).toContainText(/thank/i)
})

test('edit a layout: its outlet is filled again, the page inside is the same route', async ({ page }) => {
  await page.goto('/products')
  await expect(page.locator('.products .product a')).toHaveCount(5)
  const h = await swap(page, 'layouts/catalog.qx', (s) => s.replace('<aside', '<aside data-edited="yes"'))
  expect(h.kind).toBe('component')
  await expect(page.locator('aside[data-edited=yes]')).toBeAttached()
  await expect(page.locator('.products .product a')).toHaveCount(5)
})

test('ten consecutive swaps leave exactly one effect and one listener', async ({ page }) => {
  await like(page, 1)
  let text = null
  for (let i = 0; i < 10; i++) {
    await swap(page, 'components/likes.qx', (s) => s.replace('<span class="count">', `<span class="count" data-swap="${i}">`))
    await expect(likes(page)).toHaveAttribute('data-swap', String(i))
    text = await likes(page).textContent()
  }
  expect(text).toBe('1')
  expect(await page.evaluate(() => ({ effects: globalThis.__likes.effects, listeners: globalThis.__likes.listeners, mounts: globalThis.__likes.mounts }))).toEqual({ effects: 1, listeners: 1, mounts: 11 })
  // the button's (delegated) handler fires once per click
  await page.locator('.likes button').click()
  await expect(likes(page)).toHaveText('2')
})

test('a kept page swapped while hidden shows the new version when shown again, its state kept', async ({ page }) => {
  await page.goto('/products')
  await page.evaluate(() => (globalThis.__alive = true))
  await page.locator('.products .product a', { hasText: 'Kettle' }).click()
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.locator('.qty').fill('3')
  await page.locator('header a', { hasText: 'Products' }).click()
  await page.locator('.products .product a', { hasText: 'Teapot' }).click()
  await expect(page.locator('.detail h1')).toHaveText('Teapot')
  // Kettle's page is kept (hidden); Teapot's is shown
  const h = await swap(page, 'pages/products/detail.qx', (s) => s.replace('<h1>', '<h1 data-v="2">'))
  expect(h.kind).toBe('component')
  await expect(page.locator('.detail h1')).toHaveAttribute('data-v', '2')
  await page.goBack()
  await page.goBack()
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await expect(page.locator('.detail h1')).toHaveAttribute('data-v', '2')
  await expect(page.locator('.qty')).toHaveValue('3')
  // shown again later, still the new version
  await page.locator('header a', { hasText: 'Products' }).click()
  await page.locator('.products .product a', { hasText: 'Kettle' }).click()
  await expect(page.locator('.detail h1')).toHaveAttribute('data-v', '2')
  expect(await page.evaluate(() => globalThis.__alive)).toBe(true)
})

test('a route page’s signature change re-renders at the outlet, not a full reload', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.evaluate(() => (globalThis.__alive = true))
  await page.evaluate(() => (globalThis.__shell = document.querySelector('header')))
  const h = await swap(page, 'pages/products/detail.qx', (s) => s.replace(/export default function (\w+)\(\{ data \}/, 'export default function $1({ data, note = "" }').replace('<h1>', '<h1 data-sig="new">'))
  expect(h.kind).toBe('component')
  await expect(page.locator('.detail h1')).toHaveAttribute('data-sig', 'new')
  await expect(page.locator('qat-toast')).toContainText('signature changed')
  expect(await page.evaluate(() => globalThis.__alive && globalThis.__shell === document.querySelector('header'))).toBe(true)
})
