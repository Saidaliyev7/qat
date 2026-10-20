import { expect, test } from './fixture.mjs'

test('list → detail → back, client-side; unknown user and unknown path', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (globalThis.__same = true))
  await page.getByTestId('to-users').click()
  await expect(page).toHaveURL(/\/users$/)
  await expect(page.getByTestId('user-link-2')).toContainText('Grace Hopper')
  await page.getByTestId('user-link-2').click()
  await expect(page).toHaveURL(/\/users\/2$/)
  await expect(page.locator('h1')).toContainText('Grace Hopper')
  await expect(page.getByTestId('email')).toHaveText('grace@example.com')
  await page.getByTestId('back').click()
  await expect(page).toHaveURL(/\/users$/)
  await page.getByTestId('user-link-3').click()
  await expect(page.locator('h1')).toContainText('Alan Turing')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload
  await page.goto('/users/99')
  await expect(page.getByTestId('not-found')).toBeVisible()
  await page.goto('/no/such/page')
  await expect(page.getByTestId('page-404')).toBeVisible()
})
