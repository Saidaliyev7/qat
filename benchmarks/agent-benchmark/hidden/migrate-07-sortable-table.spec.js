import { expect, test } from './fixture.mjs'

test('sortable table: per-column sort, direction, stable ties, filter', async ({ page }) => {
  await page.goto('/')
  const names = page.getByTestId('table').locator('tbody tr td:first-child')
  const sortOf = (key) => page.getByTestId('table').locator('th').filter({ has: page.getByTestId(`sort-${key}`) })
  const sorted = async (key, dir) => {
    for (const k of ['name', 'age', 'city', 'joined']) await expect(sortOf(k)).toHaveAttribute('aria-sort', k === key ? dir : 'none')
  }
  await expect(names).toHaveText(['Mara', 'Theo', 'Ines', 'Bruno', 'Alice', 'Zoe'])
  await expect(page.getByTestId('table').locator('tbody tr').nth(1).locator('td')).toHaveText(['Theo', '9', 'Berlin', '2023-11-02'])
  await expect(page.getByTestId('row-count')).toHaveText('6 people')
  await sorted(null)

  await page.getByTestId('sort-name').click()
  await expect(names).toHaveText(['Alice', 'Bruno', 'Ines', 'Mara', 'Theo', 'Zoe'])
  await sorted('name', 'ascending')
  await page.getByTestId('sort-name').click()
  await expect(names).toHaveText(['Zoe', 'Theo', 'Mara', 'Ines', 'Bruno', 'Alice'])
  await sorted('name', 'descending')
  await page.getByTestId('sort-name').click()
  await sorted('name', 'ascending')

  // numbers as numbers; ties (Bruno, Zoe: 27) keep the original order both ways
  await page.getByTestId('sort-age').click()
  await expect(names).toHaveText(['Theo', 'Bruno', 'Zoe', 'Mara', 'Ines', 'Alice'])
  await sorted('age', 'ascending')
  await page.getByTestId('sort-age').click()
  await expect(names).toHaveText(['Alice', 'Ines', 'Mara', 'Bruno', 'Zoe', 'Theo'])
  await sorted('age', 'descending')
  // another column starts ascending
  await page.getByTestId('sort-city').click()
  await expect(names).toHaveText(['Zoe', 'Theo', 'Alice', 'Mara', 'Ines', 'Bruno'])
  await sorted('city', 'ascending')
  await page.getByTestId('sort-joined').click()
  await expect(names).toHaveText(['Zoe', 'Ines', 'Alice', 'Mara', 'Bruno', 'Theo'])
  await page.getByTestId('sort-joined').click()
  await expect(names).toHaveText(['Theo', 'Bruno', 'Mara', 'Alice', 'Ines', 'Zoe'])

  // the filter keeps the sort
  await page.getByTestId('sort-name').click()
  await page.getByTestId('filter').fill('LIS')
  await expect(names).toHaveText(['Ines', 'Mara'])
  await expect(page.getByTestId('row-count')).toHaveText('2 people')
  await page.getByTestId('filter').fill('zo')
  await expect(names).toHaveText(['Zoe'])
  await expect(page.getByTestId('row-count')).toHaveText('1 person')
  await page.getByTestId('filter').fill('xyz')
  await expect(page.getByTestId('table').locator('tbody tr')).toHaveCount(1)
  await expect(page.getByTestId('table').locator('tbody tr.empty')).toHaveText('No matches')
  await expect(page.getByTestId('row-count')).toHaveText('0 people')
  await page.getByTestId('filter').fill('')
  await expect(names).toHaveText(['Alice', 'Bruno', 'Ines', 'Mara', 'Theo', 'Zoe'])
  await page.getByTestId('sort-name').click()
  await page.getByTestId('filter').fill('ber')
  await expect(names).toHaveText(['Theo', 'Alice'])
  await sorted('name', 'descending')
})
