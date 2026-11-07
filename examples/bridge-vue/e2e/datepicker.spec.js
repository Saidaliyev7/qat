// A Vue date picker in a Qat page (Phase 10 B1): Vue renders it inside the Qat tree; its event
// reaches Qat, Qat's state reaches it (v-model as bind:modelValue), the host's a11y attributes fall
// through to its root, and axe finds nothing on the page.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const watch = (page) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return errors
}

test('the picker renders in the page, its attributes on its root', async ({ page }) => {
  const errors = watch(page)
  await page.goto('/')
  const root = page.locator('qat-vue .dp--main')
  await expect(root).toHaveAttribute('aria-label', 'Booking day')
  await expect(root).toHaveClass(/picker/)
  await expect(page.getByPlaceholder('Pick a day')).toBeVisible()
  expect(errors).toEqual([])
})

test('Vue → Qat: a day picked is the Qat state; the closed event counts', async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Pick a day').click()
  await page.locator('.dp__menu, [role="dialog"]').first().waitFor()
  // (the 15th of the month the picker opens on — this one: a fixed date stopped matching once its month passed, 14 C)
  const d = new Date()
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  await page.locator(`[data-test-id="dp-${month}-15"]`).click()
  await expect(page.locator('.chosen')).toHaveText(/Chosen: \d{4}-\d{2}-15/)
  await expect(page.locator('.closed')).toHaveText('The picker closed 1 times')
})

test('Qat → Vue: the state set by a Qat button shows in the picker', async ({ page }) => {
  await page.goto('/')
  await page.locator('button.today').click()
  await expect(page.locator('.chosen')).toHaveText('Chosen: 2026-10-29')
  await expect(page.getByPlaceholder('Pick a day')).toHaveValue(/10\/29\/2026/)
})

test('axe: no violation on the page', async ({ page }) => {
  await page.goto('/')
  await page.getByPlaceholder('Pick a day').waitFor()
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
})

test.describe('server-rendered: Vue’s own SSR in the page, the island again when it resumes', () => {
  test('without JavaScript: the picker is in the server’s HTML', async ({ browser }) => {
    test.skip(process.env.QAT_SERVER === 'dev', 'qatjs dev renders in the browser')
    const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage()
    await page.goto('/')
    await expect(page.locator('qat-vue[data-qat-island="vue"] .dp--main')).toHaveAttribute('aria-label', 'Booking day')
    await expect(page.getByPlaceholder('Pick a day')).toHaveCount(1)
  })
  test('resumed: one picker, and it works', async ({ page }) => {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await expect(page.getByPlaceholder('Pick a day')).toHaveCount(1)
    await page.locator('button.today').click()
    await expect(page.getByPlaceholder('Pick a day')).toHaveValue(/10\/29\/2026/)
  })
})
