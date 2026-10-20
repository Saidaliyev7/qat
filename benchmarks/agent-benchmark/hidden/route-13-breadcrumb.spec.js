import { expect, test } from './fixture.mjs'

/** the breadcrumb's entries, its links' hrefs, and which entry is current */
async function crumbs(page, names, hrefs) {
  const nav = page.locator('nav[aria-label="Breadcrumb"]')
  await expect(nav).toHaveAttribute('data-testid', 'breadcrumb')
  const items = nav.locator('ol > li')
  await expect(items).toHaveText(names)
  const links = nav.locator('a')
  await expect(links).toHaveCount(hrefs.length)
  for (let i = 0; i < hrefs.length; i++) {
    expect(new URL(await links.nth(i).evaluate((a) => a.href)).pathname).toBe(hrefs[i])
    await expect(items.nth(i).locator('a')).toHaveCount(1)
  }
  await expect(items.last()).toHaveAttribute('aria-current', 'page')
  await expect(items.last().locator('a')).toHaveCount(0)
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1)
}

test('the breadcrumb follows the route', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (globalThis.__same = true))
  await page.getByTestId('to-shop').click()
  await expect(page.locator('h1')).toHaveText('Shop')
  await crumbs(page, ['Shop'], [])
  await page.getByTestId('cat-tools').click()
  await expect(page.locator('h1')).toHaveText('Tools')
  await crumbs(page, ['Shop', 'Tools'], ['/shop'])
  await page.getByTestId('item-saw').click()
  await expect(page).toHaveURL(/\/shop\/tools\/saw$/)
  await expect(page.locator('h1')).toHaveText('Saw')
  await crumbs(page, ['Shop', 'Tools', 'Saw'], ['/shop', '/shop/tools'])
  await page.getByTestId('breadcrumb').getByRole('link', { name: 'Tools' }).click()
  await expect(page).toHaveURL(/\/shop\/tools$/)
  await crumbs(page, ['Shop', 'Tools'], ['/shop'])
  await page.getByTestId('breadcrumb').getByRole('link', { name: 'Shop' }).click()
  await expect(page.locator('h1')).toHaveText('Shop')
  await page.getByTestId('cat-books').click()
  await page.getByTestId('item-dune').click()
  await expect(page.locator('h1')).toHaveText('Dune')
  await crumbs(page, ['Shop', 'Books', 'Dune'], ['/shop', '/shop/books'])
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload
  await page.goto('/shop/tools/hammer')
  await expect(page.locator('h1')).toHaveText('Hammer')
  await crumbs(page, ['Shop', 'Tools', 'Hammer'], ['/shop', '/shop/tools'])
})
