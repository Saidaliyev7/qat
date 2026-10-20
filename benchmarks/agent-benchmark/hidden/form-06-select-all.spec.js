import { expect, test } from './fixture.mjs'

const NAMES = ['Cheese', 'Mushrooms', 'Olives', 'Peppers', 'Onions']

test('select all is checked, indeterminate or clear, and toggles the whole group', async ({ page }) => {
  await page.goto('/')
  const all = page.getByLabel('Select all')
  const box = (n) => page.getByTestId(`topping-${n.toLowerCase()}`)
  const selected = page.getByTestId('selected')
  const indeterminate = () => all.evaluate((el) => el.indeterminate)
  await expect(all).toHaveAttribute('data-testid', 'select-all')
  await expect(page.getByRole('group', { name: 'Toppings' })).toBeVisible()
  for (const n of NAMES) await expect(page.getByRole('checkbox', { name: n, exact: true })).toHaveAttribute('data-testid', `topping-${n.toLowerCase()}`)

  // at first: Cheese only → indeterminate
  await expect(box('Cheese')).toBeChecked()
  await expect(selected).toHaveText('1 selected: Cheese')
  await expect(all).not.toBeChecked()
  await expect.poll(indeterminate).toBe(true)

  // from indeterminate, select all checks everything
  await all.click()
  for (const n of NAMES) await expect(box(n)).toBeChecked()
  await expect(all).toBeChecked()
  await expect.poll(indeterminate).toBe(false)
  await expect(selected).toHaveText('5 selected: Cheese, Mushrooms, Olives, Peppers, Onions')

  // all checked → it clears them all
  await all.click()
  for (const n of NAMES) await expect(box(n)).not.toBeChecked()
  await expect(all).not.toBeChecked()
  await expect.poll(indeterminate).toBe(false)
  await expect(selected).toHaveText('None selected')

  // the group drives select all
  await box('Olives').check()
  await box('Mushrooms').check()
  await expect(selected).toHaveText('2 selected: Mushrooms, Olives')
  await expect.poll(indeterminate).toBe(true)
  for (const n of ['Cheese', 'Peppers', 'Onions']) await box(n).check()
  await expect(all).toBeChecked()
  await expect.poll(indeterminate).toBe(false)
  await box('Peppers').uncheck()
  await expect(all).not.toBeChecked()
  await expect.poll(indeterminate).toBe(true)
  await expect(selected).toHaveText('4 selected: Cheese, Mushrooms, Olives, Onions')
})
