import { expect, test } from './fixture.mjs'

const active = /(^|\s)active(\s|$)/

async function current(page, which) {
  for (const id of ['home', 'about', 'team']) {
    const link = page.getByTestId(`nav-${id}`)
    if (id === which) {
      await expect(link).toHaveClass(active)
      await expect(link).toHaveAttribute('aria-current', 'page')
    } else {
      await expect(link).not.toHaveClass(active)
      await expect(link).not.toHaveAttribute('aria-current', /.*/)
    }
  }
}

test('the current section is marked in the nav', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Home')
  await expect(page.locator('nav').getByTestId('nav-home')).toBeVisible()
  await current(page, 'home')
  await page.evaluate(() => (globalThis.__same = true))
  await page.getByTestId('nav-about').click()
  await expect(page.locator('h1')).toHaveText('About')
  await current(page, 'about')
  await page.getByTestId('nav-team').click()
  await expect(page.locator('h1')).toHaveText('Team')
  await current(page, 'team')
  await page.getByTestId('member-ada').click()
  await expect(page).toHaveURL(/\/team\/ada$/)
  await expect(page.locator('h1')).toHaveText('ada')
  await current(page, 'team')
  await page.goBack()
  await page.goBack()
  await expect(page.locator('h1')).toHaveText('About')
  await current(page, 'about')
  await page.getByTestId('nav-home').click()
  await expect(page.locator('h1')).toHaveText('Home')
  await current(page, 'home')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload
  await page.goto('/team/grace')
  await expect(page.locator('h1')).toHaveText('grace')
  await current(page, 'team')
})
