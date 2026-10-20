// The router's edge cases (Phase 6c, D156): no rejection is ever unhandled; same-document #hash
// links are the browser's; route changes are announced.
import { expect, test } from '@playwright/test'

/** every uncaught error and unhandled rejection the page sees */
async function watch(page) {
  const seen = []
  page.on('pageerror', (e) => seen.push('pageerror: ' + e.message))
  await page.addInitScript(() => addEventListener('unhandledrejection', (e) => ((globalThis.__unhandled ??= []).push(String(e.reason?.message ?? e.reason)))))
  return async () => [...seen, ...(await page.evaluate(() => globalThis.__unhandled ?? []))]
}

test('a rejecting guard and a rejecting load go to onError, never unhandled', async ({ page }) => {
  const unhandled = await watch(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Guarded' }).click()
  await expect.poll(() => page.evaluate(() => globalThis.__errors)).toEqual(['guard failed'])
  await expect(page).toHaveURL(/\/$/) // (the navigation did not happen)
  await page.getByRole('link', { name: 'Broken' }).click()
  await expect.poll(() => page.evaluate(() => globalThis.__errors)).toEqual(['guard failed', 'load failed'])
  // and opened directly (the first render)
  await page.goto('/broken')
  await expect.poll(() => page.evaluate(() => globalThis.__errors)).toEqual(['load failed'])
  expect(await unhandled()).toEqual([])
})

test('a redirect from a load, and navigations that skip each other’s view transitions: nothing unhandled', async ({ page }) => {
  const unhandled = await watch(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'Moved' }).click()
  await expect(page.locator('h1')).toHaveText('Long')
  await page.goBack()
  await expect(page.locator('h1')).toHaveText('Home') // (the redirect pushed /long: Home is still behind it)
  // three navigations in one task: each view transition is skipped by the next
  await page.evaluate(() => { const [a, b] = document.querySelectorAll('nav a'); a.click(); b.click(); a.click() })
  await expect(page.locator('h1')).toHaveText('Long')
  await expect(page).toHaveURL(/\/long$/)
  expect(await page.evaluate(() => globalThis.__errors)).toEqual([])
  expect(await unhandled()).toEqual([])
})

test('a same-document #hash link is the browser’s: no navigation, focus and scroll go to the target', async ({ page }) => {
  await page.goto('/long')
  await expect(page.locator('h1')).toHaveText('Long')
  expect(await page.evaluate(() => globalThis.__longMounts)).toBe(1)
  // keyboard only: the skip link is the first stop
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to the second section' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/long#second$/)
  await expect(page.locator('#second')).toBeFocused()
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500)
  // back to the top of the same page: still the same instance, not re-rendered
  await page.goBack()
  await expect(page).toHaveURL(/\/long$/)
  expect(await page.evaluate(() => globalThis.__longMounts)).toBe(1)
})

test('/path#id to another route is routed, then scrolls to the id', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Long, second section' }).click()
  await expect(page.locator('h1')).toHaveText('Long')
  await expect(page).toHaveURL(/\/long#second$/)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500)
})

test('each navigation announces the new page’s title (aria-live polite), and focus moves to the page', async ({ page }) => {
  await page.goto('/')
  const live = page.locator('[aria-live="polite"]')
  await expect(live).toHaveText('') // not on the first render
  await page.getByRole('link', { name: 'Long', exact: true }).click()
  await expect(live).toHaveText('Long — router cases')
  await expect(page.locator('h1')).toBeFocused()
  // visually hidden, but in the accessibility tree
  expect(await live.evaluate((el) => el.getBoundingClientRect().width * el.getBoundingClientRect().height === 0 || getComputedStyle(el).clip !== 'auto')).toBe(true)
  expect(await page.locator('body').ariaSnapshot()).toContain('Long — router cases')
})
