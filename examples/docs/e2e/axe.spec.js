// The site passes axe (WCAG 2.1 AA) in both schemes: the landing page, a docs page, qat/ui's index
// and a component page, the playground and the benchmark — and the palette open, and the phone's
// sheet open.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const WCAG21AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']
const ROUTES = ['/', '/docs', '/reactivity', '/ui', '/ui/select', '/ui/date', '/play', '/benchmark']

/** axe's violations, readable in a failure (once the entrances have played) */
async function violations(page) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))))
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG21AA).analyze()
  return violations.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}
const ready = async (page) => {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.querySelectorAll('#app > header.top').length === 1 && !!document.querySelector('#app main'))
}

for (const scheme of ['light', 'dark'])
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme })
    for (const route of ROUTES)
      test(route, async ({ page }) => {
        await page.goto(route)
        await ready(page)
        expect(await violations(page)).toEqual([])
      })
    test('the palette open, with results', async ({ page }) => {
      await page.goto('/docs')
      await ready(page)
      await page.keyboard.press('/')
      await page.keyboard.type('load')
      await expect(page.locator('dialog.ui-palette [role=option]').first()).toBeVisible()
      expect(await violations(page)).toEqual([])
    })
    test('the phone’s sheet open', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto('/router')
      await ready(page)
      await page.getByRole('button', { name: 'Menu' }).click()
      expect(await violations(page)).toEqual([])
    })
  })
