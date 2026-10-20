import { expect, test } from './fixture.mjs'

test('sort by column: ascending, descending, numeric ages, aria-sort', async ({ page }) => {
  await page.goto('/')
  const table = page.getByTestId('people')
  const names = table.locator('tbody tr td:nth-child(1)')
  const ages = table.locator('tbody tr td:nth-child(2)')
  const cities = table.locator('tbody tr td:nth-child(3)')
  const th = (col) => table.locator('thead th').filter({ has: page.getByTestId(`sort-${col}`) })
  const sorted = /^(ascending|descending)$/

  await expect(names).toHaveText(['Dan', 'Ada', 'Eve', 'Bob', 'Cleo'])
  for (const col of ['name', 'age', 'city']) await expect(th(col)).not.toHaveAttribute('aria-sort', sorted)

  await page.getByTestId('sort-age').click()
  await expect(ages).toHaveText(['7', '28', '36', '52', '101'])
  await expect(names).toHaveText(['Bob', 'Eve', 'Ada', 'Dan', 'Cleo'])
  await expect(th('age')).toHaveAttribute('aria-sort', 'ascending')
  await expect(th('name')).not.toHaveAttribute('aria-sort', sorted)

  await page.getByTestId('sort-age').click()
  await expect(ages).toHaveText(['101', '52', '36', '28', '7'])
  await expect(th('age')).toHaveAttribute('aria-sort', 'descending')

  await page.getByTestId('sort-name').click()
  await expect(names).toHaveText(['Ada', 'Bob', 'Cleo', 'Dan', 'Eve'])
  await expect(th('name')).toHaveAttribute('aria-sort', 'ascending')
  await expect(th('age')).not.toHaveAttribute('aria-sort', sorted)

  await page.getByTestId('sort-city').click()
  await expect(cities).toHaveText(['Amsterdam', 'Berlin', 'Cairo', 'London', 'Paris'])
  await page.getByTestId('sort-city').click()
  await expect(cities).toHaveText(['Paris', 'London', 'Cairo', 'Berlin', 'Amsterdam'])
  await expect(names).toHaveText(['Bob', 'Ada', 'Cleo', 'Dan', 'Eve'])
  await page.getByTestId('sort-city').click()
  await expect(th('city')).toHaveAttribute('aria-sort', 'ascending')
  await expect(cities).toHaveText(['Amsterdam', 'Berlin', 'Cairo', 'London', 'Paris'])
})
