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
  ['Badge, avatar, progress (determinate, indeterminate, circular), skeleton', '#status'],
  ['Card (linked, selected), KPI, description list, timeline, empty state', '#cards'],
  ['List with grips', '#list'],
  ['Accordion (one open), tree (opened, selected), disclosure', '#disclosure'],
  ['Stepper with a done, a current and a next step', '#stepper'],
  ['Popover (closed)', '#popover'],
  ['Banners: warning with an action, info with a link, danger; callout', '#banner'],
  ['Date and time fields (az and en), relative time', '#dates'],
  ['Data grid: 1,000 rows, selectable, sortable', '#datagrid'],
  ['Keyboard keys, pagination, breadcrumb (collapsed)', '#keys'],
  ['OTP field, chips input, colour field with presets', '#otp-color'],
  ['Slider, range slider with ticks, rating in halves', '#sliders'],
  ['File upload: drop zone, a file uploading', '#upload'],
  ['Top bar and sidebar', '#shell'],
  ['Load states (pending, error, ready), error fallback, island marker, inspector', '#framework'],
  ['Vault: opening, new (passkey, passphrase), locked, opened weaker; the recovery code shown and typed', '#vault'],
  ['Week view: events, the all-day row, the now line', '#week'],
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
  ['the select, open', async (page) => (await page.getByRole('combobox', { name: 'Region' }).click(), page.locator('.ui-options').waitFor())],
  ['the combobox, filtered, with the create row', async (page) => (await page.getByRole('combobox', { name: 'Courier' }).fill('Az'), page.locator('.ui-options').waitFor())],
  ['the dialog, open', async (page) => (await page.getByRole('button', { name: 'Edit delivery window' }).click(), page.getByRole('dialog').waitFor())],
  ['the confirm, open', async (page) => (await page.locator('#dialog').getByRole('button', { name: 'Cancel order' }).click(), page.getByRole('alertdialog').waitFor())],
  ['the tooltip, shown', async (page) => (await page.getByRole('button', { name: 'Copy order number' }).focus(), page.getByRole('tooltip').waitFor())],
  ['toasts: success with an action, error', async (page) => {
    await page.getByRole('button', { name: 'Show a toast' }).click()
    await page.getByRole('button', { name: 'Show an error' }).click()
    await page.locator('.ui-toast').nth(1).waitFor()
  }],
  ['the popover, open', async (page) => (await page.getByRole('button', { name: 'Filters', exact: true }).click(), page.getByRole('dialog', { name: 'Show orders that are' }).waitFor())],
  ['the date picker (az), open', async (page) => (await page.getByRole('button', { name: 'Choose date' }).click(), page.getByRole('grid').first().waitFor())],
  ['the range picker, open, the end previewed', async (page) => {
    await page.getByRole('button', { name: /^Placed:/ }).click()
    await page.getByRole('dialog', { name: 'Placed' }).locator('[data-date="2026-10-05"]').click()
    await page.getByRole('dialog', { name: 'Placed' }).locator('[data-date="2026-10-12"]').hover()
  }],
  ['the time picker, open', async (page) => (await page.getByRole('button', { name: 'Choose time' }).click(), page.getByRole('listbox', { name: 'Hours' }).waitFor())],
  ['the command palette, open and filtered', async (page) => {
    await page.getByRole('button', { name: 'Open the palette' }).click()
    await page.getByRole('combobox', { name: 'Search commands' }).fill('ord')
  }],
  ['the reorderable list, a row picked up', async (page) => {
    await page.getByRole('button', { name: 'Reorder Pack' }).focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowUp')
  }],
  ['the accordion, all open; the tree, all open', async (page) => {
    await page.getByRole('button', { name: 'Can I change the address?' }).click()
    await page.getByRole('button', { name: 'What if the item is damaged?' }).click()
    await page.getByRole('treeitem', { name: 'routes' }).click()
  }],
  ['the data grid, rows selected, sorted, a cell active', async (page) => {
    await page.locator('#datagrid').getByRole('checkbox', { name: 'Select 10481' }).check()
    await page.locator('#datagrid').getByRole('columnheader', { name: 'Total' }).click()
    await page.locator('#datagrid td').nth(2).focus()
  }],
  ['the breadcrumb’s hidden levels, open', async (page) => (await page.getByRole('button', { name: 'Show hidden levels' }).click(), page.getByRole('menu').waitFor())],
  ['the date picker’s month list, open', async (page) => {
    await page.getByRole('button', { name: 'Choose date' }).click()
    await page.getByRole('combobox', { name: 'Month' }).click()
    await page.locator('.ui-options').waitFor()
  }],
  ['a slider thumb focused (its value shown), a rating focused', async (page) => {
    await page.getByRole('slider', { name: 'Price, maximum' }).focus()
    await page.keyboard.press('ArrowLeft')
  }],
  ['the chips input, a refused value', async (page) => {
    await page.getByRole('textbox', { name: 'Recipients' }).fill('leyla')
    await page.keyboard.press('Enter')
    await page.locator('#otp-color .ui-field-error').waitFor()
  }],
  ['the upload, a refused file', async (page) => {
    await page.locator('#upload input[type=file]').setInputFiles({ name: 'notes.zip', mimeType: 'application/zip', buffer: Buffer.from('x') })
    await page.locator('#upload .ui-file-error').waitFor()
  }],
  ['the sidebar collapsed, a tooltip shown', async (page) => {
    await page.getByRole('button', { name: 'Collapse navigation' }).click()
    await page.locator('#shell .ui-side-item').nth(1).hover()
    await page.locator('#shell [role=tooltip][data-open]').waitFor()
  }],
  ['the inspector on another tab, another row chosen', async (page) => {
    await page.getByRole('tab', { name: 'Resources' }).click()
    await page.getByRole('option', { name: /^tip/ }).click()
  }],
  ['the table, rows selected and sorted', async (page) => {
    await page.locator('#table').getByRole('checkbox', { name: 'Select all rows' }).check()
    await page.locator('#table').getByRole('button', { name: 'Total' }).click()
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

// wave 2's popups in the dark scheme: the calendar's chosen, today and between days, the palette
test('the dark scheme: the range picker and the palette, open', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await page.getByRole('button', { name: /^Placed:/ }).click()
  expect(await violations(page)).toEqual([])
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Open the palette' }).click()
  await page.getByRole('combobox', { name: 'Search commands' }).fill('o')
  expect(await violations(page)).toEqual([])
})
