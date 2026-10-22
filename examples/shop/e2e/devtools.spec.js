// The devtools panel (Phase 8 B5) on the shop in `qat dev --devtools` (playwright.devtools.config.js):
// each tab against the running app, and the resource count across repeated navigation.
import { expect, test } from '@playwright/test'

test.skip(!process.env.QAT_DEVTOOLS, 'run with playwright.devtools.config.js (QAT_DEVTOOLS=1)')

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
})

const panel = (page) => page.locator('qat-devtools [data-qat-devtools]')
/** open a tab and wait for its first render */
async function tab(page, name) {
  await panel(page).locator(`[data-tab="${name}"]`).click()
  await expect(panel(page).locator(`main[data-ready="${name}"]`)).toBeVisible()
  return panel(page).locator('main')
}
const call = (page, method, ...args) => page.evaluate(([m, a]) => globalThis.__qat_devtools_agent.call(m, ...a), [method, args])

test('the drawer opens with the page, the graph loads when it opens', async ({ page }) => {
  const graph = page.waitForRequest((r) => r.url().endsWith('/.qat/graph.json'))
  await page.goto('/products/1')
  await expect(panel(page)).toBeVisible()
  await graph
  await expect(panel(page).locator('nav [data-tab]')).toHaveText(['Signals', 'Explain', 'Resources', 'Stores', 'Loads', 'Federation', 'Routes'])
  // (the shop has @qat/devtools: the action log is its, not the panel's stand-in)
  await expect(panel(page)).toContainText('log: @qat/devtools')
})

test('Signals: the live graph, subscriber counts, which effect reads each signal', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  const main = await tab(page, 'signals')
  const qty = main.locator('[data-table="signals"] tr', { hasText: 'Detail.qty' })
  await expect(qty).toContainText('state')
  // (the quantity input's value binding reads it: a DOM subscriber, named by element and property)
  await expect(qty).toContainText('dom <input.qty> prop:value')
  await expect(main.locator('[data-table="signals"] tr', { hasText: 'cart.items' })).toContainText('store state')
  await expect(main.locator('svg[data-graph] text', { hasText: 'Detail.qty' })).toHaveCount(1)
  // live: a write shows without reopening the tab
  await page.locator('.qty').fill('7')
  await expect(qty).toContainText('7')
  // a signal nothing reads now is marked cold
  const list = await call(page, 'signals')
  for (const s of list) expect(s.cold).toBe(s.subscribers === 0)
})

test('Explain: element → bindings → signals → last writer → source span', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.locator('.qty').fill('3')
  const main = await tab(page, 'explain')
  await main.locator('[data-input="selector"]').fill('.qty')
  await main.locator('[data-input="selector"]').press('Enter')
  const binding = main.locator('[data-binding="prop:value"]')
  await expect(binding).toContainText('written by an effect of Detail')
  const node = binding.locator('[data-node="src/pages/products/detail.qx#Detail.qty"]')
  await expect(node).toContainText('= 3')
  // the source span of the signal, from the graph
  await expect(node).toContainText(/src\/pages\/products\/detail\.qx:\d+:\d+/)
  // the last writer: the input event on the quantity field (the action log)
  await expect(node.locator('[data-last-writer]').first()).toContainText('on input of')
  // the picker: a click on the page explains what is under it
  await main.locator('[data-action="pick"]').click()
  // (the picker's shield takes the click: a click at the element's place, not on it)
  const box = await page.locator('.cart-link').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(main.locator('h3').first()).toContainText('<a.cart-link>')
  await expect(main.locator('[data-node="src/stores/cart.js#cart.count"]').first()).toBeVisible()
})

test('Resources: per owner, what mount and effect left open', async ({ page }) => {
  await expect(page.locator('.likes')).toBeVisible()
  const main = await tab(page, 'resources')
  // Likes adds a window resize listener in mount and removes it in its cleanup
  await expect(main.locator('[data-owner="src/components/likes.qx#Likes"]')).toContainText('window resize')
  await page.locator('header a', { hasText: 'Products' }).click()
  await expect(page.locator('.products li a')).toHaveCount(5)
  await expect(main.locator('[data-owner^="src/components/likes.qx#Likes"]')).toHaveCount(0)
})

test('Resources: the count does not grow across repeated navigation', async ({ page }) => {
  const warnings = []
  page.on('console', (m) => m.type() === 'warning' && m.text().includes('QX-RESOURCE-GROWTH') && warnings.push(m.text()))
  const totals = []
  for (let i = 0; i < 6; i++) {
    await page.locator('header a', { hasText: 'Products' }).click()
    await expect(page.locator('.products li a')).toHaveCount(5)
    await page.locator('.products li a', { hasText: 'Kettle' }).click()
    await expect(page.locator('.detail h1')).toHaveText('Kettle')
    await page.locator('header a.cart-link').click()
    await expect(page.locator('h1', { hasText: 'Cart' })).toBeVisible()
    await page.locator('header a', { hasText: 'Contact' }).click()
    await expect(page.locator('h1', { hasText: 'Contact' })).toBeVisible()
    await page.locator('header a.brand').click()
    await expect(page.locator('.likes')).toBeVisible()
    await page.waitForLoadState('networkidle')
    totals.push((await call(page, 'resources')).total)
  }
  // (the first round may open what lives for the app: the router's listeners, a kept page's)
  expect(new Set(totals.slice(1)).size, `open resources after each round: ${totals.join(', ')}`).toBe(1)
  // (tracking is on: at least the home page's Likes listener and the router's are open)
  expect(totals.at(-1)).toBeGreaterThan(1)
  expect(warnings).toEqual([])
  expect((await call(page, 'resources')).warnings).toEqual([])
})

test('Stores: the action log, time travel over it, a value edited through a snapshot patch', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  const main = await tab(page, 'stores')
  await expect(main.locator('[data-store="src/stores/cart.js#cart"]')).toContainText('items')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.locator('.cart-link')).toHaveText('Cart (2)')
  const log = main.locator('[data-table="actions"] tbody tr')
  // (the handler: the store action in the panel's stand-in log; with @qat/devtools, the graph id of
  // the handler that ran — the button's — which is what the action log records, Phase 8 B3)
  await expect(log.filter({ hasText: /src\/stores\/cart\.js#cart\.add|src\/pages\/products\/detail\.qx#Detail\.on:click<button>/ })).toHaveCount(2)
  await expect(log.first()).toContainText('src/stores/cart.js#cart.items')
  // back to before the first action, then forward again
  const travel = main.locator('[data-input="travel"]')
  await expect(travel).toBeVisible()
  await travel.fill('0')
  await expect(page.locator('.cart-link')).toHaveText('Cart (0)')
  await travel.fill('2')
  await expect(page.locator('.cart-link')).toHaveText('Cart (2)')
  // edit: one line of three
  const edit = main.locator('[data-edit="src/stores/cart.js#cart.items"]')
  await edit.fill(JSON.stringify([{ id: '1', name: 'Kettle', price: 40, qty: 3 }]))
  await edit.press('Enter')
  await expect(page.locator('.cart-link')).toHaveText('Cart (3)')
})

test('Loads: the cache by key, with age, pending and stale', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  const main = await tab(page, 'loads')
  const row = main.locator('[data-table="loads"] tr[data-row=\'["reviews","1"]\']')
  await expect(row).toBeVisible()
  await expect(row).toContainText(/fresh|stale/)
  const [e] = (await call(page, 'loads')).filter((x) => x.key === '["reviews","1"]')
  expect(e).toMatchObject({ pending: false, subscribers: 1, stale: 0 })
  expect(e.age).toBeGreaterThanOrEqual(0)
})

test('Federation: an app with no remotes says so', async ({ page }) => {
  const main = await tab(page, 'federation')
  await expect(main).toContainText('loaded no federation remotes')
})

test('Routes: the route table from the graph, each route’s chunks with sizes, the budget table', async ({ page }) => {
  const main = await tab(page, 'routes')
  const routes = main.locator('[data-table="routes"]')
  await expect(routes.locator('tr[data-row="/products/:id"]')).toContainText('Detail')
  await expect(routes.locator('tr[data-row="/products/:id"]')).toContainText(/\d+\.\d kB/)
  await expect(routes.locator('tr[data-row="/done"]')).toContainText('client')
  const budget = main.locator('[data-table="budget"]')
  await expect(budget.locator('tr[data-row="/products/:id"]')).toContainText(/\d+\.\d kB/)
  // (qat budget's table when the toolchain has it, D204; the production view's numbers otherwise)
  await expect(main).toContainText(/from (qat budget|dev production view)/)
})
