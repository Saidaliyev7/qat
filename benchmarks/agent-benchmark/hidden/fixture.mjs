// What every hidden test records: page errors, console errors, and whether a dev error overlay
// (a compile error) is showing — so a failure can be told apart from a wrong behaviour.
import { test as base, expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const pageErrors = []
    const consoleErrors = []
    page.on('pageerror', (e) => pageErrors.push(String(e.message)))
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && consoleErrors.push(m.text()))
    await page.request.post('/api/reset').catch(() => {})
    await use(page)
    const overlay = await page.evaluate(() => !!document.querySelector('qat-overlay, vite-error-overlay')).catch(() => false)
    await testInfo.attach('diagnostics', { body: JSON.stringify({ pageErrors, consoleErrors, overlay }), contentType: 'application/json' })
  },
})
export { expect }
