// `window.__qat.explain()` (additions §6.1, D137): in `qatjs dev`, what rendered an element, its
// state with the last updates, its props and owners; with no argument, the route, the stores and
// the load cache. Nothing of it in a build.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from './test.js'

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
  // (the program graph's ids, B1: the runtime view and .qat/graph.json join by them)
  expect(e.id).toBe(`src/pages/products/detail.qx#${e.component}`)
  expect(qty.id).toBe(`${e.id}.qty`)
  expect(e.ownerIds[0]).toBe(e.id)
  // (.qat/graph.json is written a moment after the transforms)
  const has = async () => {
    const r = await page.request.get('/.qat/graph.json')
    if (!r.ok()) return false
    const ids = new Set((await r.json()).nodes.map((n) => n.id))
    return ids.has(e.id) && ids.has(qty.id) && ids.has('src/stores/cart.js#cart')
  }
  await expect.poll(has).toBe(true)
  const all = await page.evaluate(() => globalThis.__qat.explain())
  expect(all.route).toEqual({ path: '/products/:id', params: { id: '1' } })
  expect(all.components).toBeGreaterThan(1)
  expect(all.state['/src/stores/cart.js#cart']).toMatchObject({ items: expect.any(Array) })
  expect(all.ids['/src/stores/cart.js#cart']).toBe('src/stores/cart.js#cart')
  expect(Object.values(all.loads)[0]).toMatchObject({ loading: expect.any(Boolean) })
  // (an element nothing rendered)
  expect(await page.evaluate(() => globalThis.__qat.explain(document.documentElement))).toBeNull()
})

test('build: no __qat, and no trace of explain in dist/', async ({ page }) => {
  test.skip(process.env.QAT_SERVER !== 'preview' && !process.env.QAT_MODE, 'what qatjs compress wrote')
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  expect(await page.evaluate(() => typeof globalThis.__qat)).toBe('undefined')
  const dir = join(import.meta.dirname, '../dist/assets')
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/__qat_dev|explain/)
})

test('dev: the route’s production size in the overlay and in explain(), again after a hot update', async ({ page }) => {
  test.skip(process.env.QAT_SERVER !== 'dev', 'the dev client provides it')
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  const badge = page.locator('qat-dev-size')
  await expect(badge).toHaveText(/^this route: \d+\.\d kB in production, \d+ chunks$/)
  const before = await page.evaluate(() => globalThis.__qat.explain().production)
  expect(before).toMatchObject({ path: '/products/:id', gzip: expect.any(Number), chunks: expect.any(Number) })
  expect(before.chunks).toBeGreaterThan(3)
  // a hot update that adds text to the page: the size follows
  const file = join(import.meta.dirname, '../src/pages/products/detail.qx')
  const text = readFileSync(file, 'utf8')
  const filler = Array.from({ length: 60 }, (_, i) => `word${i * 7919}`).join(' ')
  try {
    writeFileSync(file, text.replace('</h1>', `</h1><p class="filler">${filler}</p>`))
    await expect(page.locator('.filler')).toBeVisible()
    await expect.poll(() => page.evaluate(() => globalThis.__qat.explain().production.gzip)).toBeGreaterThan(before.gzip)
  } finally {
    writeFileSync(file, text)
  }
  // a navigation: the next route's view
  await page.goto('/cart')
  await expect.poll(() => page.evaluate(() => globalThis.__qat.explain().production?.path)).toBe('/cart')
})
