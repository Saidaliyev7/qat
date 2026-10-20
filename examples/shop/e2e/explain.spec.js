// `window.__qat.explain()` (additions §6.1, D137): in `qat dev`, what rendered an element, its
// state with the last updates, its props and owners; with no argument, the route, the stores and
// the load cache. Nothing of it in a build.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'

test('dev: explain(element) and explain()', async ({ page }) => {
  test.skip(process.env.QAT_SERVER !== 'dev', 'the dev client provides it')
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.locator('.qty').fill('3')
  await page.locator('.qty').fill('4')
  const e = await page.evaluate(() => globalThis.__qat.explain(document.querySelector('.detail h1')))
  expect(e).toMatchObject({ component: expect.any(String), file: '/src/pages/products/detail.qx', line: expect.any(Number) })
  const qty = e.signals.find((s) => s.name === 'qty')
  expect(qty.value).toBe(4)
  expect(qty.lastUpdates.map((u) => u.value)).toEqual([3, 4])
  expect(e.props).toHaveProperty('data')
  expect(e.owners[0]).toMatch(/^\w+ \(\/src\/pages\/products\/detail\.qx:\d+\)$/)
  expect(e.owners.length).toBeGreaterThanOrEqual(1)
  const all = await page.evaluate(() => globalThis.__qat.explain())
  expect(all.route).toEqual({ path: '/products/:id', params: { id: '1' } })
  expect(all.components).toBeGreaterThan(1)
  expect(all.state['/src/stores/cart.js#cart']).toMatchObject({ items: expect.any(Array) })
  expect(Object.values(all.loads)[0]).toMatchObject({ loading: expect.any(Boolean) })
  // (an element nothing rendered)
  expect(await page.evaluate(() => globalThis.__qat.explain(document.documentElement))).toBeNull()
})

test('build: no __qat, and no trace of explain in dist/', async ({ page }) => {
  test.skip(process.env.QAT_SERVER !== 'preview' && !process.env.QAT_MODE, 'what qat compress wrote')
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  expect(await page.evaluate(() => typeof globalThis.__qat)).toBe('undefined')
  const dir = join(import.meta.dirname, '../dist/assets')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/__qat_dev|explain/)
})
