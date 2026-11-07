// HMR across federation (Phase 4 addition), against `qatjs dev` for the shell and the payments
// remote (each on a port the system picks, ../ports.js): the shell's one client listens to both servers; a remote's update is two hops
// (remote server → shell page), applied by the same swap mechanism over the one shared runtime.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import { dev } from '../../../packages/toolchain/src/dev.js'
import { origin, port } from '../ports.js'

/** a remote's URL as it appears in ?__qat_remote= */
const param = (app) => encodeURIComponent(`payments=${origin(app)}/qat.json`)

const file = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url))
const originals = new Map()
function edit(f, change) {
  const path = file(f)
  if (!originals.has(path)) originals.set(path, readFileSync(path, 'utf8'))
  const t = Date.now()
  writeFileSync(path, change(originals.get(path)))
  return t
}
async function swap(page, f, change) {
  await page.waitForLoadState('networkidle')
  const t = edit(f, change)
  await page.waitForFunction((t) => globalThis.__qat_hmr?.sent >= t, t, { timeout: 5000 })
  const h = await page.evaluate(() => globalThis.__qat_hmr)
  expect(h.applied - t, `applied in < 100 ms over two hops (${h.kind})`).toBeLessThan(100)
  timings.push({ test: test.info().title, kind: h.kind, ms: h.applied - t })
  return h
}
const timings = []
test.afterAll(() => {
  if (!timings.length) return
  mkdirSync(file('test-results'), { recursive: true })
  writeFileSync(file('test-results/hmr-timings.json'), JSON.stringify(timings, null, 2))
})
test.afterEach(async () => {
  for (const [path, text] of originals) writeFileSync(path, text)
  originals.clear()
  await new Promise((r) => setTimeout(r, 300))
})

const openPay = async (page) => {
  await page.goto('/')
  await page.locator('header a', { hasText: 'Pay' }).click()
  await expect(page.locator('.payer')).toHaveText('Paying as Ada')
}

test('edit a component in the Qat remote: updated in the shell in < 100 ms, its state kept, the shell’s untouched', async ({ page }) => {
  await openPay(page)
  await page.locator('.switch').click() // shell state
  await page.getByRole('button', { name: 'Add tip' }).click()
  await page.getByRole('button', { name: 'Add tip' }).click() // remote state
  await expect(page.locator('.tips')).toHaveText('2')
  await page.evaluate(() => (globalThis.__header = document.querySelector('header')))
  const h = await swap(page, 'payments/src/pages/checkout.qx', (s) => s.replace('<h1>Checkout</h1>', '<h1>Checkout (edited)</h1>'))
  expect(h).toMatchObject({ remote: 'payments', kind: 'component', file: '/src/pages/checkout.qx' })
  await expect(page.locator('.checkout h1')).toHaveText('Checkout (edited)')
  await expect(page.locator('.tips')).toHaveText('2')
  await expect(page.locator('.payer')).toHaveText('Paying as Grace')
  await expect(page.locator('.who')).toHaveText('Signed in as Grace')
  expect(await page.evaluate(() => globalThis.__header === document.querySelector('header'))).toBe(true)
})

test('B10 keys carry the remote’s name', async ({ page }) => {
  await openPay(page)
  await page.getByRole('button', { name: 'Add tip' }).click()
  await swap(page, 'payments/src/pages/checkout.qx', (s) => s.replace('let tips = state(0)', 'let gratuity = state(0)').replaceAll('{tips}', '{gratuity}').replace('tips++', 'gratuity++'))
  await expect(page.locator('qat-toast')).toHaveText('state reset: gratuity')
})

test('edit the remote’s routes.js: the shell’s route table is updated, the current page kept', async ({ page }) => {
  await openPay(page)
  const mounts = await page.evaluate(() => ((globalThis.__checkout = document.querySelector('.checkout')), globalThis.__checkoutMounts))
  const h = await swap(page, 'payments/src/routes.js', (s) => s.replace("  '/:id':", "  '/help/faq': page('./pages/receipt.qx', { load: () => ({ id: 'faq', total: 0 }) }),\n  '/:id':"))
  expect(h).toMatchObject({ remote: 'payments', kind: 'routes' })
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => [globalThis.__checkout === document.querySelector('.checkout'), globalThis.__checkoutMounts])).toEqual([true, mounts])
  await page.evaluate(() => (history.pushState({}, '', '/pay/help/faq'), dispatchEvent(new PopStateEvent('popstate'))))
  await expect(page.locator('.receipt h1')).toHaveText('Receipt faq')
})

test('add an expose to the remote: a full reload, and the overlay says why', async ({ page }) => {
  await openPay(page)
  await page.waitForLoadState('networkidle')
  const reloaded = page.waitForEvent('load')
  edit('payments/qat.federate.js', (s) => s.replace("exposes: { './routes': { client: './src/routes.js', server: './src/routes.js' } }", "exposes: { './routes': { client: './src/routes.js', server: './src/routes.js' }, './receipt': './src/pages/receipt.qx' }"))
  await reloaded
  const overlay = page.locator('qat-overlay')
  await expect(overlay).toBeAttached()
  expect(await overlay.evaluate((o) => o.shadowRoot.textContent)).toContain('payments: qat.federate.js changed — exposes and shared packages are part of the import map, which cannot change in place')
  const map = await page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))
  expect(map.imports['payments/receipt']).toBe(`${origin('payments-dev')}/src/pages/receipt.qx`)
})

test.describe('qatjs dev --shell (a local remote inside the built shell)', () => {
  let remote
  test.beforeAll(async () => {
    remote = await dev({ root: file('payments'), port: port['payments-local'], shell: `${origin('shell')}/`, token: 'demo-override', log: null })
  })
  test.afterAll(() => remote?.close())
  const checkoutFrom = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('checkout')))

  test('with the shell’s token: the remote comes from the dev server', async ({ page }) => {
    expect(remote.shellURL).toBe(`${origin('shell')}/?__qat_override=demo-override&__qat_remote=${param('payments-local')}`)
    await page.goto(remote.shellURL)
    await page.locator('header a', { hasText: 'Pay' }).click()
    await expect(page.locator('.payer')).toHaveText('Paying as Ada')
    expect(await checkoutFrom(page)).toBe(`${origin('payments-local')}/src/pages/checkout.qx`)
    // kept for this browser (localStorage) until ?__qat_override=off
    await page.goto(`${origin('shell')}/pay`)
    await expect(page.locator('.payer')).toHaveText('Paying as Ada')
    expect(await checkoutFrom(page)).toBe(`${origin('payments-local')}/src/pages/checkout.qx`)
    await page.goto(`${origin('shell')}/pay?__qat_override=off`)
    await expect(page.locator('.payer')).toHaveText('Paying as Ada')
    expect(await checkoutFrom(page)).toMatch(new RegExp(`^${origin('payments')}/assets/`))
  })

  test('without the token (or a wrong one): ignored', async ({ page }) => {
    for (const q of [`?__qat_remote=${param('payments-local')}`, `?__qat_override=guess&__qat_remote=${param('payments-local')}`]) {
      await page.goto(`${origin('shell')}/pay` + q)
      await expect(page.locator('.payer')).toHaveText('Paying as Ada')
      expect(await checkoutFrom(page)).toMatch(new RegExp(`^${origin('payments')}/assets/`))
    }
  })
})

test('edit a Vue remote’s component (a bridged remote in qatjs dev): remounted with its props, the shell’s state kept, no reload (B3)', async ({ page }) => {
  await page.goto('/bridged')
  const stars = page.locator('vuewidgets-stars')
  await stars.locator('button').nth(3).click() // shell state, passed in as a prop
  await expect(page.locator('.vue-stars')).toHaveText('Vue: 4 of 5')
  await page.evaluate(() => (globalThis.__kept = document.querySelector('.vue-stars')))
  edit('vue-widgets/src/stars.vue', (s) => s.replace('<output>{{ value }} / {{ max ?? 5 }}</output>', '<output>{{ value }} of {{ max ?? 5 }} (edited)</output>'))
  await expect(stars.locator('output')).toHaveText('4 of 5 (edited)', { timeout: 5000 })
  await expect(stars.locator('button.on')).toHaveCount(4)
  expect(await page.evaluate(() => globalThis.__kept === document.querySelector('.vue-stars'))).toBe(true) // (the page was not reloaded)
  expect(await page.evaluate(() => globalThis.__qat_hmr?.remote)).toBe('vuewidgets')
  // (Vue is the remote dev server's, one copy, from the shell's import map)
  const map = await page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))
  expect(map.imports.vue).toMatch(new RegExp(`^${origin('vue-widgets-dev')}/@modules/vue/`))
})
