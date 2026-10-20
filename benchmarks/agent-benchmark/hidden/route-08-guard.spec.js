import { expect, test } from './fixture.mjs'

test('/dashboard redirects to /login unless the localStorage flag is set', async ({ page }) => {
  let dashboardShown = false
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.locator('h1')).toHaveText('Login')
  const box = page.getByTestId('logged-in')
  await expect(box).not.toBeChecked()

  await page.getByTestId('to-dashboard').click() // client-side, still logged out
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.locator('h1')).toHaveText('Login')

  await page.evaluate(() => (globalThis.__same = true))
  await box.check()
  expect(await page.evaluate(() => localStorage.getItem('loggedIn'))).toBe('1')
  await page.getByTestId('to-dashboard').click()
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(page.locator('h1')).toHaveText('Dashboard')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true) // no full reload
  await page.reload()
  await expect(page.locator('h1')).toHaveText('Dashboard')

  await page.getByTestId('to-login').click()
  await expect(page.getByTestId('logged-in')).toBeChecked()
  await page.getByTestId('logged-in').uncheck()
  expect(await page.evaluate(() => localStorage.getItem('loggedIn'))).toBe(null)
  // from here on, the dashboard must never render
  await page.exposeFunction('__sawDashboard', () => (dashboardShown = true))
  const watch = () => {
    const seen = () => [...document.querySelectorAll('h1')].some((h) => h.textContent.includes('Dashboard')) && globalThis.__sawDashboard()
    const start = () => new MutationObserver(seen).observe(document.body, { subtree: true, childList: true, characterData: true })
    document.body ? start() : addEventListener('DOMContentLoaded', start)
  }
  await page.addInitScript(watch)
  await page.evaluate(watch)
  await page.getByTestId('to-dashboard').click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.locator('h1')).toHaveText('Login')
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Home')
  await page.getByTestId('to-dashboard').click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.locator('h1')).toHaveText('Login')
  expect(dashboardShown).toBe(false)
})
