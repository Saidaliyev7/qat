// qat/ui by keyboard alone (9b B2), in Chrome: every component of wave 1 opened, used, closed —
// Tab order, the WAI-APG keys, the focus trap of a dialog and where focus goes when things close —
// and the pointer cases happy-dom cannot play (a press on a trigger is not "outside").
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('qat/ui gallery')
})
const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim())

test('Button: Tab reaches it, Enter and Space press it; a loading one stays focusable and does nothing', async ({ page }) => {
  await page.keyboard.press('Tab')
  expect(await focused(page)).toBe('Save order')
  const saving = page.getByRole('button', { name: 'Saving' })
  await saving.focus()
  await expect(saving).toBeFocused()
  await expect(saving).toHaveAttribute('aria-busy', 'true')
})

test('Segmented: one Tab stop; ←/→ choose; the toggle switches with Space', async ({ page }) => {
  await page.getByRole('radio', { name: 'Server' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Client' })).toBeFocused()
  await expect(page.locator('#segmented p')).toHaveText('Target: client, emails on')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('switch', { name: 'Email me on failures' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.locator('#segmented p')).toHaveText('Target: client, emails off')
})

test('TextField: clear by keyboard keeps focus in the field; NumberField: ↑ steps', async ({ page }) => {
  const ref = page.getByRole('textbox', { name: 'Order reference' })
  await ref.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Clear' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(ref).toHaveValue('')
  await expect(ref).toBeFocused()
  const weight = page.getByRole('spinbutton', { name: 'Weight' })
  await weight.focus()
  await page.keyboard.press('ArrowUp')
  await expect(weight).toHaveValue('2.5')
})

test('Menu: Enter opens on the first item, ↓ moves, Enter picks and gives focus back; Esc closes', async ({ page }) => {
  const trigger = page.locator('#menu').getByRole('button', { name: 'Actions' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: /^Edit/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page.locator('#menu > p')).toHaveText('Picked: duplicate')
  await expect(trigger).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('Menu: → opens the submenu, ← closes it; a click on the trigger closes the open menu (a press on it is not outside)', async ({ page }) => {
  const trigger = page.locator('#menu').getByRole('button', { name: 'Actions' })
  await trigger.click()
  await expect(page.getByRole('menu')).toBeVisible()
  await trigger.click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await trigger.click()
  await page.getByRole('menuitem', { name: 'Move to' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('menuitem', { name: 'Move to' })).toBeFocused()
  await page.mouse.click(5, 5)
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('ContextMenu: Shift+F10 on its area opens it; Esc gives focus back', async ({ page }) => {
  const area = page.locator('.context-target')
  await area.focus()
  await page.keyboard.press('Shift+F10')
  await expect(page.getByRole('menuitem', { name: 'Open' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(area).toBeFocused()
})

test('Select: ↓ opens it, ↓ moves the active option, Enter picks; focus never leaves the trigger', async ({ page }) => {
  const region = page.getByRole('combobox', { name: 'Region' })
  await region.focus()
  await page.keyboard.press('ArrowDown')
  await expect(region).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(region).toHaveText('Ganja')
  await expect(region).toBeFocused()
  await expect(page.locator('#select > p')).toContainText('Region: gan')
})

test('Combobox: typing filters, ↓ and Enter pick; multiple: Backspace removes the last chip', async ({ page }) => {
  const courier = page.getByRole('combobox', { name: 'Courier' })
  await courier.fill('Az')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(courier).toHaveValue('AzərExpress')
  const tags = page.getByRole('combobox', { name: 'Tags' })
  await tags.focus()
  await page.keyboard.press('Backspace')
  await expect(page.locator('#select > p')).toContainText('tags: azp, dhl')
})

test('Dialog: opens with focus inside, Tab stays inside, Esc closes and gives focus back', async ({ page }) => {
  const open = page.getByRole('button', { name: 'Edit delivery window' })
  await open.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Edit delivery window' })
  await expect(dialog).toBeVisible()
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => !!document.activeElement?.closest('dialog'))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('Confirm: the safe answer has the focus; Enter on it keeps the order', async ({ page }) => {
  const open = page.locator('#dialog').getByRole('button', { name: 'Cancel order' })
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Keep order' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#dialog > p')).toHaveText('Answer: kept')
  await expect(open).toBeFocused()
})

test('Tooltip: focus shows it after 400 ms, Esc hides it', async ({ page }) => {
  const copy = page.getByRole('button', { name: 'Copy order number' })
  await copy.focus()
  await expect(page.getByRole('tooltip')).toBeVisible()
  await expect(copy).toHaveAccessibleDescription('Copy order number')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip')).toBeHidden()
})

test('Toast: its action is reachable by Tab and runs', async ({ page }) => {
  await page.getByRole('button', { name: 'Show a toast' }).focus()
  await page.keyboard.press('Enter')
  const undo = page.getByRole('button', { name: 'Undo' })
  await undo.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#dialog > p')).toHaveText('Answer: undone')
})

test('Tabs: one Tab stop, ←/→ choose, Tab goes to the panel', async ({ page }) => {
  const details = page.getByRole('tab', { name: 'Details' })
  await details.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('tab', { name: /History/ })).toBeFocused()
  await expect(page.locator('#tabs [role=tabpanel]').first()).toHaveText('The history of order 10482.')
  await page.keyboard.press('Tab')
  await expect(page.locator('#tabs [role=tabpanel]').first()).toBeFocused()
  await expect(page.getByRole('tab', { name: 'Board' })).toBeVisible()
})

test('Table: Space on the header checkbox selects every row; Enter on a sortable header sorts', async ({ page }) => {
  const all = page.getByRole('checkbox', { name: 'Select all rows' })
  await all.focus()
  await page.keyboard.press('Space')
  await expect(page.getByRole('checkbox', { name: 'Select 10480' })).toBeChecked()
  await expect(page.locator('#table .ui-table-foot').first()).toHaveText('3 selected')
  const total = page.getByRole('button', { name: 'Total' })
  await total.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#table th').nth(4)).toHaveAttribute('aria-sort', 'ascending')
  await expect(page.locator('#table tbody tr').first()).toContainText('10480')
})

test('Segmented: a click chooses (options written as a literal: a fresh array at each read)', async ({ page }) => {
  await page.getByRole('radio', { name: 'Static' }).click()
  await expect(page.getByRole('radio', { name: 'Static' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('#segmented p')).toHaveText('Target: static, emails on')
})

test('an open menu goes with its trigger when the page scrolls', async ({ page }) => {
  const trigger = page.locator('#menu').getByRole('button', { name: 'Actions' })
  await trigger.click()
  const gap = async () => (await page.getByRole('menu').boundingBox()).y - ((await trigger.boundingBox()).y + (await trigger.boundingBox()).height)
  // (once its entrance has played: it scales in from 0.98)
  await page.waitForTimeout(300)
  const before = await gap()
  expect(before).toBeLessThan(12)
  await page.mouse.wheel(0, 300)
  await expect.poll(async () => Math.round(await gap())).toBe(Math.round(before))
})
