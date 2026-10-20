// The skip link (Phase 6c, item 4): a same-document #hash link is the browser's, not the router's —
// with the keyboard alone it moves focus to the main landmark, and nothing re-renders.
import { expect, test } from '@playwright/test'

test('the skip link reaches #main with the keyboard only', async ({ page }) => {
  await page.goto('/reactivity')
  // (the app has replaced the prerendered copy: the copy alone matches the check below)
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.querySelectorAll('#app > header.top').length === 1 && document.querySelectorAll('h1').length === 1 && !!document.querySelector('#app main'))
  await page.evaluate(() => (globalThis.__before = document.querySelector('main h1')))
  await page.keyboard.press('Tab')
  const skip = page.locator('a.skip')
  await expect(skip).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/reactivity#main$/)
  await expect(page.getByRole('main')).toBeFocused()
  // the router left it alone: the same page instance, no navigation
  expect(await page.evaluate(() => globalThis.__before === document.querySelector('main h1'))).toBe(true)
  // the next Tab starts inside the main content, past the header and the sidebar
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)
})
