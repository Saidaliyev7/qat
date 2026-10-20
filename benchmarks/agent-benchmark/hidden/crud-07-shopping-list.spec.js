import { expect, test } from './fixture.mjs'

test('lines with quantities, line totals and a grand total', async ({ page }) => {
  await page.goto('/')
  const lines = page.getByTestId('lines').locator('li')
  const total = page.getByTestId('total')
  const count = page.getByTestId('count')
  const add = async (name, price) => {
    await page.getByTestId('name').fill(name)
    await page.getByTestId('price').fill(price)
    await page.getByTestId('add-form').locator('button, [type=submit]').first().click()
  }
  await expect(total).toHaveText('0.00')
  await expect(count).toHaveText('0')

  await add('  ', '3')
  await add('Nothing', '')
  await add('Negative', '-2')
  await expect(lines).toHaveCount(0)

  await add(' Apples ', '2.5')
  await expect(lines).toHaveCount(1)
  await expect(page.getByTestId('name')).toHaveValue('')
  await expect(page.getByTestId('price')).toHaveValue('')
  await expect(page.getByTestId('line-1')).toContainText('Apples')
  await expect(page.getByTestId('qty-1')).toHaveText('1')
  await expect(page.getByTestId('line-total-1')).toHaveText('2.50')
  await add('Tea', '0.1')
  await add('Bread', '0.2')
  await expect(total).toHaveText('2.80')
  await expect(count).toHaveText('3')

  await page.getByTestId('inc-1').click()
  await page.getByTestId('inc-1').click()
  await expect(page.getByTestId('qty-1')).toHaveText('3')
  await expect(page.getByTestId('line-total-1')).toHaveText('7.50')
  await page.getByTestId('inc-2').click()
  await expect(page.getByTestId('line-total-2')).toHaveText('0.20')
  await expect(total).toHaveText('7.90')
  await expect(count).toHaveText('6')

  await page.getByTestId('dec-1').click()
  await expect(page.getByTestId('qty-1')).toHaveText('2')
  await page.getByTestId('dec-3').click()
  await expect(page.getByTestId('line-3')).toHaveCount(0)
  await expect(lines).toHaveCount(2)
  await expect(total).toHaveText('5.20')
  await expect(count).toHaveText('4')

  await add('Cheese', '4.25')
  await expect(page.getByTestId('line-4')).toContainText('Cheese')
  await expect(total).toHaveText('9.45')
})
