import { expect, test } from './fixture.mjs'

test('delete, then undo in reverse order, back to the original positions', async ({ page }) => {
  await page.goto('/')
  const items = page.getByTestId('items').locator('li')
  const names = async () => (await items.allTextContents()).map((t) => t.match(/Alpha|Bravo|Charlie|Delta/)?.[0])
  await expect(items).toHaveCount(4)
  await expect(page.getByTestId('undo')).toHaveCount(0)

  await page.getByTestId('delete-2').click()
  await expect(page.getByTestId('item-2')).toHaveCount(0)
  await expect(page.getByTestId('undo-label')).toHaveText('Undo delete Bravo')
  await page.getByTestId('delete-1').click()
  await page.getByTestId('delete-4').click()
  await expect(items).toHaveCount(1)
  await expect(page.getByTestId('undo-label')).toHaveText('Undo delete Delta')

  await page.getByTestId('undo').click()
  await expect(items).toHaveCount(2)
  expect(await names()).toEqual(['Charlie', 'Delta'])
  await expect(page.getByTestId('undo-label')).toHaveText('Undo delete Alpha')
  await page.getByTestId('undo').click()
  await expect(items).toHaveCount(3)
  expect(await names()).toEqual(['Alpha', 'Charlie', 'Delta'])
  await page.getByTestId('undo').click()
  await expect(items).toHaveCount(4)
  expect(await names()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])
  await expect(page.getByTestId('undo')).toHaveCount(0)
  await expect(page.getByTestId('undo-label')).toHaveCount(0)

  await page.getByTestId('delete-3').click()
  await page.getByTestId('undo').click()
  await expect(items).toHaveCount(4)
  expect(await names()).toEqual(['Alpha', 'Bravo', 'Charlie', 'Delta'])
  await page.getByTestId('delete-3').click() // the restored item works like the others
  await expect(page.getByTestId('item-3')).toHaveCount(0)
})
