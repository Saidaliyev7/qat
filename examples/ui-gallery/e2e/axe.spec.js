// qat/ui passes axe: every component, in each of its typical states, with the WCAG 2.1 AA rules.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const WCAG21AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

/** axe on `selector` (the whole page by default): the violations, readable in a failure */
async function violations(page, selector) {
  let axe = new AxeBuilder({ page }).withTags(WCAG21AA)
  if (selector) axe = axe.include(selector)
  const { violations, passes } = await axe.analyze()
  expect(passes.length).toBeGreaterThan(0) // (it did check something)
  return violations.map((v) => `${v.id} (${v.impact}): ${v.help} — ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('qat/ui gallery')
})

test('the whole gallery', async ({ page }) => {
  expect(await violations(page)).toEqual([])
})

for (const [state, id] of [
  ['VirtualList with 1,000 text rows', '#virtual-list-text'],
  ['VirtualList with fewer rows than fit', '#virtual-list-short'],
  ['VirtualList, empty', '#virtual-list-empty'],
  ['VirtualList with controls: selected and disabled rows', '#virtual-list-interactive'],
]) {
  test(state, async ({ page }) => {
    await expect(page.locator(`${id} .virtual-list`)).toBeVisible()
    expect(await violations(page, id)).toEqual([])
  })
}

test('VirtualList scrolled to the middle (other rows rendered)', async ({ page }) => {
  const list = page.locator('#virtual-list-text .virtual-list')
  await list.evaluate((el) => el.scrollTo(0, 16_000))
  await expect(page.locator('#virtual-list-text .virtual-list-row', { hasText: /^Row 501$/ })).toBeVisible()
  expect(await violations(page, '#virtual-list-text')).toEqual([])
})

test('VirtualList by keyboard: the list takes focus and scrolls with the arrow keys', async ({ page }) => {
  const list = page.locator('#virtual-list-text .virtual-list')
  await page.keyboard.press('Tab')
  await expect(list).toBeFocused()
  await page.keyboard.press('PageDown')
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  expect(await violations(page, '#virtual-list-text')).toEqual([])
})

test('VirtualList rows tell their position in the whole list (aria-setsize / aria-posinset)', async ({ page }) => {
  const list = page.locator('#virtual-list-text [role=list]')
  await expect(list).toHaveAccessibleName('Rows')
  const first = list.locator('[role=listitem]').first()
  await expect(first).toHaveAttribute('aria-setsize', '1000')
  await expect(first).toHaveAttribute('aria-posinset', '1')
})

test('VirtualList with controls after picking a row: the new selection', async ({ page }) => {
  await page.getByRole('button', { name: 'Pick Row 2', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pick Row 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#virtual-list-interactive p')).toHaveText('Picked: row 2')
  expect(await violations(page, '#virtual-list-interactive')).toEqual([])
})
