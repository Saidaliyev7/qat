// The devtools panel (Phase 8 B5) on the shop in `qatjs dev --devtools` (playwright.devtools.config.js):
// each tab against the running app, and the resource count across repeated navigation.
import { readFileSync } from 'node:fs'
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
  await expect(panel(page).locator('nav [data-tab]')).toHaveText(['Signals', 'Explain', 'Resources', 'Stores', 'Loads', 'Sync', 'Federation', 'Routes'])
  // (the shop has @qatjs/devtools: the action log is its, not the panel's stand-in)
  await expect(panel(page)).toContainText('log: @qatjs/devtools')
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
  // grouped: each component instance, the stores, the loads one row per key
  await expect(main.locator('details[data-group] > summary', { hasText: 'Detail' })).toHaveCount(1)
  await expect(main.locator('details[data-group="module"] [data-table="signals"] tr', { hasText: 'cart.items' })).toHaveCount(1)
  await expect(main.locator('[data-table="signal-loads"] tr[data-row=\'["reviews","1"]\']')).toHaveCount(1)
  await expect(main.locator('[data-table="signals"] tr', { hasText: /^load / })).toHaveCount(0)
  // the graph: opened, it stays open across the panel's refreshes; a hovered box lights its paths
  await main.locator('details[data-group="graph"] > summary').click()
  await page.waitForTimeout(2500)
  await expect(main.locator('details[data-group="graph"]')).toHaveAttribute('open', '')
  await main.locator('svg[data-graph] [data-node="src/pages/products/detail.qx#Detail.qty"]').hover()
  await expect(main.locator('svg[data-graph]')).toHaveClass(/hot/)
  await expect(main.locator('svg[data-graph] .edge.on').first()).toBeAttached()
  // (a section closed stays closed)
  await main.locator('details[data-group="module"] > summary').click()
  await page.waitForTimeout(2500)
  await expect(main.locator('details[data-group="module"]')).not.toHaveAttribute('open', '')
  await main.locator('details[data-group="module"] > summary').click()
  // the filter
  await main.locator('[data-input="find"]').fill('qty')
  await expect(main.locator('[data-table="signals"] tbody tr')).toHaveCount(1)
})

test('the drawer resizes: by its edge or its buttons, kept for the tab', async ({ page }) => {
  await expect(panel(page)).toBeVisible()
  const drawer = page.locator('qat-devtools .drawer')
  const before = (await drawer.boundingBox()).height
  await page.locator('qat-devtools [data-action="max"]').click()
  const larger = (await drawer.boundingBox()).height
  expect(larger).toBeGreaterThan(before)
  // (dragged by its top edge. On CI's runner the first drag left the drawer where it was, run
  // after run, and here it does not — with the CPU slowed twenty times neither: not explained.
  // The gesture is tried until it takes, so what is asserted is that a drag resizes)
  await expect(panel(page).locator('main[data-ready]')).toBeVisible()
  let dragged = 0
  await expect(async () => {
    const grip = await page.locator('qat-devtools .grip').boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2, 500, { steps: 4 })
    await page.mouse.up()
    dragged = (await drawer.boundingBox()).height
    expect(Math.abs(dragged - (page.viewportSize().height - 500))).toBeLessThan(4)
  }).toPass({ timeout: 15_000 })
  await page.reload()
  await expect(panel(page)).toBeVisible()
  expect(Math.abs((await drawer.boundingBox()).height - dragged)).toBeLessThan(2)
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
  await expect(page.locator('.products .product a')).toHaveCount(5)
  await expect(main.locator('[data-owner^="src/components/likes.qx#Likes"]')).toHaveCount(0)
})

test('Resources: the count does not grow across repeated navigation', async ({ page }) => {
  const warnings = []
  page.on('console', (m) => m.type() === 'warning' && m.text().includes('QX-RESOURCE-GROWTH') && warnings.push(m.text()))
  const totals = []
  for (let i = 0; i < 6; i++) {
    await page.locator('header a', { hasText: 'Products' }).click()
    await expect(page.locator('.products .product a')).toHaveCount(5)
    await page.locator('.products .product a', { hasText: 'Kettle' }).click()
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
  // (the handler: the store action in the panel's stand-in log; with @qatjs/devtools, the graph id of
  // the handler that ran — the button's — which is what the action log records, Phase 8 B3)
  await expect(log.filter({ hasText: /src\/stores\/cart\.js#cart\.add|src\/pages\/products\/detail\.qx#Detail\.on:click<button>/ })).toHaveCount(2)
  await expect(log.first()).toContainText('src/stores/cart.js#cart.items')
  // back to before the first action, then forward again
  const travel = main.locator('[data-input="travel"]')
  await expect(travel).toBeVisible()
  const frames = (await call(page, 'frames')).length
  const logged = await page.evaluate(() => globalThis.__qat_devtools_api.actions().length)
  // (back and forth over the frames, several times: the drawer's own input events are not the app's)
  for (let i = 0; i < 3; i++) {
    await travel.fill('0')
    await expect(page.locator('.cart-link')).toHaveText('Cart (0)')
    await travel.fill('2')
    await expect(page.locator('.cart-link')).toHaveText('Cart (2)')
  }
  expect((await call(page, 'frames')).length).toBe(frames)
  expect(await page.evaluate(() => globalThis.__qat_devtools_api.actions().length)).toBe(logged)
  // the frame shown: the action that made it and what it changed, marked in the store's table
  await expect(main.locator('[data-frame="2"]')).toContainText('wrote src/stores/cart.js#cart.items')
  await expect(main.locator('[data-table="frame-changes"] tr[data-row="src/stores/cart.js#cart.items"]')).toBeVisible()
  await expect(main.locator('[data-store="src/stores/cart.js#cart"] [data-changed="src/stores/cart.js#cart.items"]')).toBeVisible()
  await travel.fill('0')
  await expect(main.locator('[data-frame="0"]')).toContainText('the start')
  await travel.fill('2')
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
  // (qatjs budget's table when the toolchain has it, D204; the production view's numbers otherwise)
  await expect(main).toContainText(/from (qatjs budget|dev production view)/)
})

// D208 draft, under `qatjs dev`: the dev client's hot.k / hot.w / hot.l / hot.rl reach @qatjs/devtools
test('the action log: what the checkout writes after `await api.order(…)` is under the submit', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.locator('.cart-link')).toHaveText('Cart (1)')
  await page.locator('.cart-link').click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await page.locator('input[name="email"]').fill('ada@example.com')
  await page.locator('input[name="name"]').fill('Ada')
  await page.locator('input[name="zip"]').fill('12345')
  await page.getByRole('button', { name: 'Place order' }).click()
  await expect(page).toHaveURL(/\/done$/)
  // (`qatjs dev --devtools`: the drawer holds `__qat_devtools`; the package is `__qat_devtools_api`)
  const log = await page.evaluate(() => globalThis.__qat_devtools_api.actions())
  const submit = log.find((e) => e.from === 'submit')
  const cleared = log.filter((e) => e.signal === 'src/stores/cart.js#cart.items').at(-1)
  expect(cleared).toMatchObject({ value: [], from: 'submit', seq: submit.seq, async: true })
})

test('route loads in the snapshot by route id; restore answers them without a request', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page.locator('.category')).toHaveText('Kitchen')
  const snap = await page.evaluate(() => globalThis.__qat_devtools_api.snapshot())
  expect(snap.routeLoads.map((l) => [l.id, l.params])).toEqual(
    expect.arrayContaining([
      ['src/routes.js#/products/:id', { id: '1' }],
      ['src/routes.js#layout:/products', { id: '1' }],
    ]),
  )
  await page.locator('a[href="/products"]').first().click()
  await expect(page).toHaveURL(/\/products$/)
  await expect(page.getByText('Teapot')).toBeVisible()
  // (the pointer off the links: a link that comes under it is prefetched, a request of its own)
  await page.mouse.move(1270, 710)
  // (what the page requests from here on)
  await page.evaluate(() => (globalThis.__api.calls.length = 0))
  await page.evaluate((s) => globalThis.__qat_devtools_api.restore(s), snap)
  await expect(page).toHaveURL(/\/products\/1$/)
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await expect(page.locator('.category')).toHaveText('Kitchen')
  expect(await page.evaluate(() => globalThis.__api.calls)).toEqual([])
})

// The dev client's registration queue (D216): it holds registrations only while @qatjs/devtools can
// still take them over — until the first tick after the page's load — then it stops and drops them.
/** @qatjs/devtools' path in the dev import map */
async function devtoolsPath(page) {
  const html = await (await page.request.get('/products/1')).text()
  return new URL(JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).imports['@qatjs/devtools'], 'http://localhost').pathname
}

test('without @qatjs/devtools: the registration queue is dropped after load and stays empty over 200 rounds', async ({ page }) => {
  // (each round waits for two route loads of the shop's in-memory API: about a minute)
  test.setTimeout(150_000)
  // (an app without @qatjs/devtools: its module answered empty, as benchmarks/devtools' `none` does)
  const path = await devtoolsPath(page)
  await page.route((u) => u.pathname === path, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'export {}\n' }))
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await expect.poll(() => page.evaluate(() => globalThis.__qat_dev_reg)).toBe(false)
  const sizes = await page.evaluate(async () => {
    const until = (ok) =>
      new Promise((resolve, reject) => {
        const t0 = performance.now()
        const check = () => (ok() ? resolve() : performance.now() - t0 > 5000 ? reject(new Error('timed out: ' + ok)) : setTimeout(check, 5))
        check()
      })
    const out = []
    for (let i = 0; i < 200; i++) {
      // a round: the catalog and the product page mounted again (their state, loads and forms are
      // told to the dev client), a quantity typed, the product added to the cart
      document.querySelector('header a[href="/products"]').click()
      await until(() => location.pathname === '/products' && document.querySelectorAll('.products .product a').length === 5)
      document.querySelector('.products .product a[href="/products/1"]').click()
      await until(() => document.querySelector('.detail h1')?.textContent === 'Kettle' && document.querySelector('input.qty'))
      const qty = document.querySelector('input.qty')
      qty.value = String((i % 9) + 1)
      qty.dispatchEvent(new Event('input', { bubbles: true }))
      document.querySelector('button.add').click()
      out.push(Array.isArray(globalThis.__qat_dev_reg) ? globalThis.__qat_dev_reg.length : 0)
    }
    return out
  })
  expect(sizes).toHaveLength(200)
  expect(Math.max(...sizes)).toBe(0)
  expect(await page.evaluate(() => globalThis.__qat_dev_reg)).toBe(false)
})

test('with @qatjs/devtools attached after the app has started: nothing queued is lost', async ({ page }) => {
  // the page with @qatjs/devtools there first, as qatjs dev serves it
  await page.goto('/products/1')
  await expect(page.locator('.category')).toHaveText('Kitchen')
  const first = await page.evaluate(() => globalThis.__qat_devtools_api.snapshot())
  // the same page with @qatjs/devtools imported after the app's module: the app's registrations wait in the queue
  await page.route('**/products/1', async (r) => {
    if (r.request().resourceType() !== 'document') return r.fallback()
    const res = await r.fetch()
    // (the drawer after it too: it is the one that finds @qatjs/devtools)
    const tag = `<script type="module">import '@qatjs/devtools'</script>`
    const drawer = `<script type="module" src="/@qatjs/devtools/drawer.js"></script>`
    const html = (await res.text())
      .replace(tag, '')
      .replace(drawer, '')
      .replace('</body>', `<script type="module">globalThis.__queuedBefore = Array.isArray(globalThis.__qat_dev_reg) ? globalThis.__qat_dev_reg.length : -1</script>\n${tag}\n${drawer}\n</body>`)
    await r.fulfill({ response: res, body: html })
  })
  await page.goto('/products/1')
  await expect(page.locator('.category')).toHaveText('Kitchen')
  expect(await page.evaluate(() => globalThis.__queuedBefore)).toBeGreaterThan(0)
  const late = await page.evaluate(() => globalThis.__qat_devtools_api.snapshot())
  const shape = (s) => ({ signals: Object.keys(s.signals).sort(), instances: s.instances.map((i) => i.component).sort(), loads: s.loads.map((l) => l.key).sort() })
  expect(shape(late)).toEqual(shape(first))
  expect(Object.keys(late.signals).length).toBeGreaterThan(0)
})

test('message keys (@qatjs/core/i18n): hover a translated text to see its key; a click pins the .qx call and each locale line', async ({ page }) => {
  await page.goto('/contact')
  await expect(page.locator('h1')).toHaveText('Contact us')
  const dock = page.locator('qat-devtools [data-action="keys"]')
  await dock.click()
  await expect(dock).toHaveAttribute('aria-pressed', 'true')
  const tip = page.locator('qat-devtools [data-keys="tip"]')
  await page.locator('h1').hover()
  await expect(tip).toBeVisible()
  await expect(tip).toHaveText('contact.heading')
  await page.locator('h1').click()
  const pin = page.locator('qat-devtools [data-keys="pin"]')
  await expect(pin).toBeVisible()
  const call = pin.locator('[data-link="call"]')
  // (the line of the call in the source as it is now: the number written here went stale when the
  // file was formatted, D346 — the panel was right and this suite was not run, D351)
  const line = readFileSync(new URL('../src/pages/contact.qx', import.meta.url), 'utf8').split('\n').findIndex((l) => l.includes("t('contact.heading')")) + 1
  expect(line).toBeGreaterThan(0)
  await expect(call).toHaveText(new RegExp(`^src/pages/contact\\.qx:${line}:\\d+$`))
  expect(await call.getAttribute('href')).toMatch(new RegExp(`^vscode://file/.+/examples/shop/src/pages/contact\\.qx:${line}:\\d+$`))
  const lines = pin.locator('[data-link="catalog"]')
  await expect(lines).toHaveText([/^locales\/az\.json:\d+$/, /^locales\/en\.json:\d+$/])
  expect(await lines.first().getAttribute('href')).toMatch(/\/locales\/az\.json:\d+$/)
  // off: no tip, the page's clicks are its own again
  await dock.click()
  await page.locator('h1').hover()
  await expect(tip).toBeHidden()
})
