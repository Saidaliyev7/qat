import { expect, test } from './fixture.mjs'

test('todos, their order and their done state survive reloads', async ({ page }) => {
  await page.goto('/')
  const items = page.getByTestId('todos').locator('li')
  const item = (text) => items.filter({ hasText: text })
  await expect(items).toHaveCount(0)
  await expect(page.getByTestId('count')).toHaveText('0')
  for (const t of ['Milk', 'Bread', 'Eggs']) {
    await page.getByTestId('new-todo').fill(t)
    await page.getByTestId('new-todo').press('Enter')
  }
  await expect(items).toHaveCount(3)
  await item('Bread').getByRole('checkbox').check()
  await expect(item('Bread').getByRole('checkbox')).toBeChecked()

  await page.reload()
  await expect(items).toHaveCount(3)
  await expect(items).toHaveText([/Milk/, /Bread/, /Eggs/])
  await expect(item('Bread').getByRole('checkbox')).toBeChecked()
  await expect(item('Milk').getByRole('checkbox')).not.toBeChecked()
  await expect(page.getByTestId('count')).toHaveText('3')

  await item('Milk').getByRole('button', { name: 'Delete' }).click()
  await item('Bread').getByRole('checkbox').uncheck()
  await item('Eggs').getByRole('checkbox').check()
  await page.getByTestId('new-todo').fill(' Jam ')
  await page.getByTestId('add-form').locator('button, [type=submit]').first().click()
  await expect(items).toHaveCount(3)

  await page.reload()
  await expect(items).toHaveText([/Bread/, /Eggs/, /Jam/])
  await expect(item('Bread').getByRole('checkbox')).not.toBeChecked()
  await expect(item('Eggs').getByRole('checkbox')).toBeChecked()
  await expect(item('Jam').getByRole('checkbox')).not.toBeChecked()
  await expect(page.getByTestId('count')).toHaveText('3')

  for (const t of ['Bread', 'Eggs', 'Jam']) await item(t).getByRole('button', { name: 'Delete' }).click()
  await expect(items).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('count')).toHaveText('0')
  await expect(items).toHaveCount(0)
})
