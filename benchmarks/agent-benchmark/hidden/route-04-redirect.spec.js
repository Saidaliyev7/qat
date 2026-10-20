import { expect, test } from './fixture.mjs'

test('/old redirects to /new, replacing itself in the history', async ({ page }) => {
  await page.goto('/old')
  await expect(page).toHaveURL(/\/new$/)
  await expect(page.locator('h1')).toHaveText('The new page')
  await page.getByTestId('home').click()
  await expect(page.locator('h1')).toHaveText('Home')
  await page.evaluate(() => (globalThis.__same = true))
  await page.getByTestId('to-old').click()
  await expect(page).toHaveURL(/\/new$/)
  await expect(page.locator('h1')).toHaveText('The new page')
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('h1')).toHaveText('Home')
  await page.goForward()
  await expect(page).toHaveURL(/\/new$/)
  await expect(page.locator('h1')).toHaveText('The new page')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload
})
