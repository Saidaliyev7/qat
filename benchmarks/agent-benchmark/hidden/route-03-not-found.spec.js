import { expect, test } from './fixture.mjs'

test('unknown ids and unknown paths show the 404 page at the same URL', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (globalThis.__same = true))
  await page.getByTestId('todo-link-2').click()
  await expect(page).toHaveURL(/\/todos\/2$/)
  await expect(page.locator('h1')).toHaveText('Walk the dog')
  await expect(page.getByTestId('page-404')).toHaveCount(0)
  await page.getByTestId('home').click()
  await expect(page.getByTestId('todo-link-3')).toContainText('Write tests')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload

  await page.goto('/todos/42')
  await expect(page.getByTestId('page-404')).toBeVisible()
  await expect(page.getByTestId('missing-path')).toHaveText('/todos/42')
  await expect(page).toHaveURL(/\/todos\/42$/)
  await page.getByTestId('home').click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByTestId('todo-link-1')).toContainText('Buy milk')
  await expect(page.getByTestId('page-404')).toHaveCount(0)

  await page.goto('/no/such/page')
  await expect(page.getByTestId('page-404')).toBeVisible()
  await expect(page.getByTestId('missing-path')).toHaveText('/no/such/page')
  await page.goto('/todos/1')
  await expect(page.locator('h1')).toHaveText('Buy milk')
  await expect(page.getByTestId('page-404')).toHaveCount(0)
})
