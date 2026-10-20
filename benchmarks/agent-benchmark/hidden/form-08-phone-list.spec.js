import { expect, test } from './fixture.mjs'

test('rows are added and removed, keep their values, and are renumbered', async ({ page }) => {
  await page.goto('/')
  const rows = page.getByTestId('phones').locator('li')
  const phone = (n) => page.getByLabel(`Phone ${n}`, { exact: true })
  const remove = (n) => page.getByRole('button', { name: `Remove phone ${n}`, exact: true })
  const add = page.getByTestId('add-phone')
  await expect(rows).toHaveCount(1)
  await expect(phone(1)).toHaveValue('')
  await expect(remove(1)).toBeDisabled()
  await page.getByTestId('save').click()
  await expect(page.getByTestId('saved')).toHaveText('No phone numbers')

  await phone(1).fill('111')
  await add.click()
  await expect(rows).toHaveCount(2)
  await expect(phone(2)).toBeFocused()
  await page.keyboard.type('222')
  await add.click()
  await phone(3).fill('333')
  await add.click()
  await phone(4).fill('444')
  await expect(remove(1)).toBeEnabled()

  // remove the second row: the others keep their values and are renumbered
  await remove(2).click()
  await expect(rows).toHaveCount(3)
  await expect(phone(1)).toHaveValue('111')
  await expect(phone(2)).toHaveValue('333')
  await expect(phone(3)).toHaveValue('444')
  await expect(phone(4)).toHaveCount(0)
  await remove(1).click()
  await expect(phone(1)).toHaveValue('333')
  await expect(phone(2)).toHaveValue('444')

  // at most five
  for (let i = 0; i < 3; i++) await add.click()
  await expect(rows).toHaveCount(5)
  await expect(add).toBeDisabled()
  await phone(4).fill('  555  ')
  await remove(5).click()
  await expect(add).toBeEnabled()
  await page.getByTestId('save').click()
  await expect(page.getByTestId('saved')).toHaveText('333, 444, 555')

  // at least one
  for (let n = 4; n > 1; n--) await remove(n).click()
  await expect(rows).toHaveCount(1)
  await expect(phone(1)).toHaveValue('333')
  await expect(remove(1)).toBeDisabled()
})
