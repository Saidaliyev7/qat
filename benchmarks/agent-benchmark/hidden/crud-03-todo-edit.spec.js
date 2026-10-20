import { expect, test } from './fixture.mjs'

test('edit inline: Enter saves, Escape cancels, blank deletes; add and delete', async ({ page }) => {
  await page.goto('/')
  const items = page.getByTestId('todos').locator('li')
  await expect(items).toHaveCount(3)
  await expect(page.getByTestId('title-2')).toHaveText('Walk the dog')

  await page.getByTestId('edit-2').click()
  const input2 = page.getByTestId('edit-input-2')
  await expect(input2).toBeFocused()
  await expect(input2).toHaveValue('Walk the dog')
  await expect(page.getByTestId('title-2')).toHaveCount(0)
  await input2.fill('  Walk the cat ')
  await input2.press('Enter')
  await expect(page.getByTestId('edit-input-2')).toHaveCount(0)
  await expect(page.getByTestId('title-2')).toHaveText('Walk the cat')

  await page.getByTestId('edit-1').click()
  await expect(page.getByTestId('edit-input-1')).toBeFocused()
  await page.getByTestId('edit-input-1').fill('Something else')
  await page.getByTestId('edit-input-1').press('Escape')
  await expect(page.getByTestId('edit-input-1')).toHaveCount(0)
  await expect(page.getByTestId('title-1')).toHaveText('Buy milk')

  await page.getByTestId('edit-3').click()
  await page.getByTestId('edit-input-3').fill('   ')
  await page.getByTestId('edit-input-3').press('Enter')
  await expect(page.getByTestId('todo-3')).toHaveCount(0)
  await expect(items).toHaveCount(2)

  await page.getByTestId('new-todo').fill(' Ship it ')
  await page.getByTestId('new-todo').press('Enter')
  await expect(page.getByTestId('title-4')).toHaveText('Ship it')
  await expect(page.getByTestId('new-todo')).toHaveValue('')
  await page.getByTestId('new-todo').press('Enter')
  await expect(items).toHaveCount(3)

  await page.getByTestId('edit-4').click()
  await page.getByTestId('edit-input-4').fill('Ship it today')
  await page.getByTestId('edit-input-4').press('Enter')
  await expect(page.getByTestId('title-4')).toHaveText('Ship it today')

  await page.getByTestId('delete-1').click()
  await expect(page.getByTestId('todo-1')).toHaveCount(0)
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('Walk the cat')
  await expect(items.nth(1)).toContainText('Ship it today')
})
