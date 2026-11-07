// An Angular Material table in a Qat page (Phase 10 B1): Angular renders it inside the Qat tree,
// zoneless; Qat's state is its inputs, its output reaches Qat, Qat content is projected into it, the
// host's a11y attributes are its own, and axe finds nothing on the page.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const watch = (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return errors
}
const rows = (page) => page.locator('orders-table tr[mat-row]')

test('the table renders in the page; the host has the a11y attributes it was given', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/')
  await expect(rows(page)).toHaveCount(2)
  const host = page.locator('orders-table')
  await expect(host).toHaveAttribute('role', 'region')
  await expect(host).toHaveAttribute('aria-label', 'Orders')
  await expect(host.locator('footer .count')).toHaveText('2 orders')
  expect(errors).toEqual([])
})

test('Angular → Qat: a row clicked is the Qat state; Qat → Angular: the picked row is marked', async ({ page }) => {
  await page.goto('/')
  await rows(page).nth(1).click()
  await expect(page.locator('main > p.picked')).toHaveText('Picked: 10481')
  await expect(rows(page).nth(1)).toHaveClass(/picked/)
  await expect(rows(page).nth(0)).not.toHaveClass(/picked/)
})

test('a Qat change of the rows: Angular shows the new one; the projected count follows', async ({ page }) => {
  await page.goto('/')
  await expect(rows(page)).toHaveCount(2)
  await page.locator('button.add').click()
  await expect(rows(page)).toHaveCount(3)
  await expect(page.locator('orders-table footer .count')).toHaveText('3 orders')
})

test('axe: no violation on the page', async ({ page }) => {
  await page.goto('/')
  await expect(rows(page)).toHaveCount(2)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test.describe('server-rendered: the host in the server’s HTML, Angular in the browser', () => {
  test('without JavaScript: the host, its role and label, busy', async ({ browser }) => {
    test.skip(process.env.QAT_SERVER === 'dev', 'qatjs dev renders in the browser')
    const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
    await page.goto('/')
    const host = page.locator('orders-table[data-qat-island="angular"]')
    await expect(host).toHaveAttribute('role', 'region')
    await expect(host).toHaveAttribute('aria-label', 'Orders')
    await expect(host).toHaveAttribute('aria-busy', 'true')
  })
  test('resumed: one table, no longer busy, and it works', async ({ page }) => {
    await page.goto('/')
    await expect(rows(page)).toHaveCount(2)
    await expect(page.locator('orders-table')).toHaveCount(1)
    await expect(page.locator('orders-table')).not.toHaveAttribute('aria-busy', 'true')
    await rows(page).nth(0).click()
    await expect(page.locator('main > p.picked')).toHaveText('Picked: 10482')
  })
})

test('HMR through the bridge: an edit of the Angular component swaps the island, not the page; Qat’s state stays', async ({ page }) => {
  test.skip(process.env.QAT_SERVER !== 'dev', 'qatjs dev only')
  const { readFileSync, writeFileSync } = await import('node:fs')
  const file = new URL('../src/orders-table.component.ts', import.meta.url)
  const source = readFileSync(file, 'utf8')
  try {
    await page.goto('/')
    await expect(rows(page)).toHaveCount(2)
    await rows(page).nth(1).click()
    await expect(page.locator('main > p.picked')).toHaveText('Picked: 10481')
    await page.evaluate(() => (window.__kept = true))
    writeFileSync(file, source.replace('>Customer</th>', '>Client</th>'))
    await expect(page.locator('orders-table th').nth(1)).toHaveText('Client')
    expect(await page.evaluate(() => window.__kept)).toBe(true) // (not reloaded)
    await expect(page.locator('main > p.picked')).toHaveText('Picked: 10481') // (Qat's state kept)
    await expect(rows(page).nth(1)).toHaveClass(/picked/)
  } finally {
    writeFileSync(file, source)
  }
})
