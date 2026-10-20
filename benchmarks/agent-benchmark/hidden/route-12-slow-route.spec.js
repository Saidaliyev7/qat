import { expect, test } from './fixture.mjs'

test('a slow route shows its loading state at once, then its data', async ({ page }) => {
  // the API takes 800 ms; make it 1.5 s so "at once" is unambiguous
  await page.route('**/api/slow', async (route) => (await new Promise((r) => setTimeout(r, 700)), route.continue()))
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Home')
  await page.evaluate(() => (globalThis.__same = true))
  await page.getByTestId('to-report').click()
  await expect(page.getByTestId('loading')).toBeVisible({ timeout: 600 })
  await expect(page.getByTestId('report')).toHaveCount(0)
  await expect(page.getByTestId('report')).toHaveText('finally', { timeout: 4000 })
  await expect(page.getByTestId('loading')).toHaveCount(0)
  await expect(page).toHaveURL(/\/report$/)
  await page.getByTestId('home').click()
  await expect(page.locator('h1')).toHaveText('Home')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload

  await page.goto('/report')
  await expect(page.getByTestId('loading')).toBeVisible({ timeout: 1000 })
  await expect(page.getByTestId('report')).toHaveText('finally', { timeout: 4000 })
  await expect(page.getByTestId('loading')).toHaveCount(0)
})
