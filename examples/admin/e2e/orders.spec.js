// Kassa's orders page (9b B5, design "UI Orders Page"), from the server build: rendered on the server
// as the URL asks, resumed in place; the whole flow on a desktop and a phone; axe clean in each state.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const WCAG21AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
/** axe's violations, readable in a failure (once the entrances have played) */
async function violations(page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))))
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG21AA).analyze()
  return violations.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}
/** the page has resumed: one table, its rows, no errors so far */
async function ready(page, errors) {
  await page.waitForLoadState('networkidle')
  await expect(page.locator('table')).toHaveCount(1)
  expect(errors).toEqual([])
}
const rows = (page) => page.locator('tbody tr')
const watch = (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return errors
}

test.describe('without JavaScript: the server renders the list the URL asks for', () => {
  test.use({ javaScriptEnabled: false })
  test('every order; filtered by ?status= and ?q=', async ({ page }) => {
    const res = await page.goto('/orders')
    expect(res.status()).toBe(200)
    await expect(page.locator('h1')).toHaveText('Orders')
    await expect(rows(page)).toHaveCount(8)
    await expect(page.locator('.summary')).toHaveText('8 orders this month, 2 on the way')
    await page.goto('/orders?status=Delivered')
    await expect(rows(page)).toHaveCount(4)
    await page.goto('/orders?q=r%C9%99%C5%9Fad')
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText('Rəşad Əliyev')
    await expect(page).toHaveTitle('Orders (1) · Kassa')
    // / is the orders page
    await page.goto('/')
    await expect(page).toHaveURL(/\/orders$/)
  })
})

test('desktop: search, the status filter, selection, the side sheet with a note, cancel behind a confirm, undo', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/orders')
  await ready(page, errors)
  // search: the list and the URL
  await page.getByRole('searchbox', { name: 'Search orders' }).fill('rəşad')
  await expect(rows(page)).toHaveCount(1)
  await expect(page).toHaveURL(/\?q=r%C9%99%C5%9Fad$/)
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await expect(rows(page)).toHaveCount(8)
  // the status filter
  await page.getByRole('combobox', { name: 'Status' }).click()
  await page.getByRole('option', { name: 'Delivered' }).click()
  await expect(rows(page)).toHaveCount(4)
  await expect(page).toHaveURL(/status=Delivered/)
  await expect(page.locator('.foot')).toHaveText('1–4 of 4 matching')
  // nothing matches: the empty state clears
  await page.getByRole('searchbox', { name: 'Search orders' }).fill('zzz')
  await expect(page.getByText('No orders match')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(rows(page)).toHaveCount(8)
  // selection: its bar, then deselect
  await page.getByRole('checkbox', { name: /10482/ }).check()
  await page.getByRole('checkbox', { name: /10479/ }).check()
  await expect(page.getByRole('region', { name: 'Selection' })).toContainText('2 selected')
  await page.getByRole('button', { name: 'Deselect' }).click()
  await expect(page.getByRole('region', { name: 'Selection' })).toHaveCount(0)
  // the side sheet: the order's details, a note saved with a toast
  await page.getByRole('button', { name: '10481', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Order 10481' })
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText('Füzuli küç. 3, Bakı')
  const save = sheet.getByRole('button', { name: 'Save note' })
  await expect(save).toBeDisabled()
  await sheet.getByRole('textbox', { name: 'Visible to the team, not the customer' }).fill('Called, no answer.')
  await save.click()
  await expect(page.getByRole('status').filter({ hasText: 'Note added to order 10481.' })).toBeVisible()
  // cancel: from the sheet, behind a confirm whose safe answer has the focus
  await sheet.getByRole('button', { name: 'Cancel order' }).click()
  const confirm = page.getByRole('alertdialog', { name: 'Cancel order 10481?' })
  await expect(confirm).toContainText('Rəşad Əliyev is refunded 212.50 ₼ within three days')
  await expect(confirm.getByRole('button', { name: 'Keep order' })).toBeFocused()
  await confirm.getByRole('button', { name: 'Cancel order' }).click()
  await expect(confirm).toBeHidden()
  await expect(sheet).toBeHidden()
  const row = rows(page).filter({ hasText: '10481' })
  await expect(row).toContainText('Cancelled')
  // the toast's Undo puts it back
  const toast = page.getByRole('status').filter({ hasText: 'Order 10481 cancelled. Refund started.' })
  await toast.getByRole('button', { name: 'Undo' }).click()
  await expect(row).toContainText('On the way')
  // a row's own cancel action, kept this time
  await page.getByRole('button', { name: 'Cancel order 10479' }).click({ force: true })
  await page.getByRole('alertdialog', { name: 'Cancel order 10479?' }).getByRole('button', { name: 'Keep order' }).click()
  await expect(rows(page).filter({ hasText: '10479' })).toContainText('New')
  expect(errors).toEqual([])
})

test('phone: the rows are cards, the navigation a sheet behind Menu, the order a sheet from the bottom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors = watch(page)
  await page.goto('/orders')
  await ready(page, errors)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await expect(page.locator('.desktop-only')).toBeHidden()
  await page.getByRole('button', { name: 'Menu' }).click()
  const nav = page.getByRole('dialog', { name: 'Kassa' })
  await expect(nav.getByRole('link', { name: /Orders/ })).toHaveAttribute('aria-current', 'page')
  await page.keyboard.press('Escape')
  await expect(nav).toBeHidden()
  await page.getByRole('button', { name: '10476', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Order 10476' })
  await expect(sheet).toBeVisible()
  // (from the bottom: its top edge below the top of the screen, its bottom at the screen's)
  const box = await sheet.boundingBox()
  expect(box.y).toBeGreaterThan(0)
  expect(Math.round(box.y + box.height)).toBe(844)
  await sheet.locator('.ui-dialog-actions').getByRole('button', { name: 'Close' }).click()
  await expect(sheet).toBeHidden()
  expect(errors).toEqual([])
})

for (const scheme of ['light', 'dark'])
  test(`axe (${scheme}): the page, the sheet, the confirm, the phone`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    const errors = watch(page)
    await page.goto('/orders')
    await ready(page, errors)
    expect(await violations(page)).toEqual([])
    await page.getByRole('button', { name: '10481', exact: true }).click()
    expect(await violations(page)).toEqual([])
    await page.getByRole('dialog', { name: 'Order 10481' }).getByRole('button', { name: 'Cancel order' }).click()
    expect(await violations(page)).toEqual([])
    await page.getByRole('button', { name: 'Keep order' }).click()
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await violations(page)).toEqual([])
  })
