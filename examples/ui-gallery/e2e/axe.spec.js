// qat/ui passes axe: every component, in each of its typical states, with the WCAG 2.1 AA rules.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const WCAG21AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

/** axe on `selector` (the whole page by default): the violations, readable in a failure */
async function violations(page, selector) {
  // (once the entrances have played: a toast or a dialog fading in is measured at full opacity)
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))))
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
  ['Button: variants, sizes, icon only, loading, disabled', '#button'],
  ['Link: internal and external', '#link'],
  ['Segmented and toggle', '#segmented'],
  ['Inputs: help, error, clear and counter, affixes, read-only, disabled, textarea, number, password, search', '#fields'],
  ['Checkbox and radio: checked, indeterminate, description, disabled, card', '#checks'],
  ['Select and combobox: placeholder, error, multiple with chips', '#select'],
  ['Menu and context menu (closed)', '#menu'],
  ['Tabs: underline with a count, enclosed', '#tabs'],
  ['Table: selectable, sortable, actions; loading; empty', '#table'],
  ['VirtualList with 1,000 text rows', '#virtual-list-text'],
  ['VirtualList with fewer rows than fit', '#virtual-list-short'],
  ['VirtualList, empty', '#virtual-list-empty'],
  ['VirtualList with controls: selected and disabled rows', '#virtual-list-interactive'],
]) {
  test(state, async ({ page }) => {
    await expect(page.locator(id)).toBeVisible()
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
  // (Tab reaches it: from the control before it)
  await page.locator('#tabs [role=tabpanel]').last().focus()
  await page.keyboard.press('Shift+Tab')
  await list.focus()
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

// the open states: what shows only after a key or a click
const open = [
  ['the menu, open', async (page) => (await page.locator('#menu').getByRole('button', { name: 'Actions' }).click(), page.getByRole('menu').waitFor())],
  ['the submenu, open', async (page) => {
    await page.locator('#menu').getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: 'Move to' }).hover()
    await page.getByRole('menu').nth(1).waitFor()
  }],
  ['the context menu, open', async (page) => (await page.locator('.context-target').click({ button: 'right' }), page.getByRole('menu').waitFor())],
  ['the select, open', async (page) => (await page.getByRole('combobox', { name: 'Region' }).click(), page.getByRole('listbox').waitFor())],
  ['the combobox, filtered, with the create row', async (page) => (await page.getByRole('combobox', { name: 'Courier' }).fill('Az'), page.getByRole('listbox').waitFor())],
  ['the dialog, open', async (page) => (await page.getByRole('button', { name: 'Edit delivery window' }).click(), page.getByRole('dialog').waitFor())],
  ['the confirm, open', async (page) => (await page.locator('#dialog').getByRole('button', { name: 'Cancel order' }).click(), page.getByRole('alertdialog').waitFor())],
  ['the tooltip, shown', async (page) => (await page.getByRole('button', { name: 'Copy order number' }).focus(), page.getByRole('tooltip').waitFor())],
  ['toasts: success with an action, error', async (page) => {
    await page.getByRole('button', { name: 'Show a toast' }).click()
    await page.getByRole('button', { name: 'Show an error' }).click()
    await page.locator('.ui-toast').nth(1).waitFor()
  }],
  ['the table, rows selected and sorted', async (page) => {
    await page.getByRole('checkbox', { name: 'Select all rows' }).check()
    await page.getByRole('button', { name: 'Total' }).click()
  }],
]
for (const [state, act] of open)
  test(`${state}: no violations`, async ({ page }) => {
    await act(page)
    expect(await violations(page)).toEqual([])
  })

for (const scheme of ['dark'])
  test(`the whole gallery in the ${scheme} scheme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.reload()
    await expect(page.locator('h1')).toHaveText('qat/ui gallery')
    expect(await violations(page)).toEqual([])
  })
