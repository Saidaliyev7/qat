import { expect, test } from './fixture.mjs'

test('duplicate inserts a copy right after the original, with fresh ids', async ({ page }) => {
  await page.goto('/')
  const names = page.getByTestId('docs').locator('li [data-testid^="name-"]')
  const ids = async () => (await page.getByTestId('docs').locator('li').evaluateAll((els) => els.map((e) => e.dataset.testid))).join(' ')
  await expect(names).toHaveText(['Report', 'Slides'])
  await expect(page.getByTestId('doc-count')).toHaveText('2')

  await page.getByTestId('duplicate-1').click()
  await expect(names).toHaveText(['Report', 'Report (copy)', 'Slides'])
  await expect(page.getByTestId('name-3')).toHaveText('Report (copy)')
  await expect(page.getByTestId('doc-count')).toHaveText('3')

  await page.getByTestId('duplicate-3').click()
  await expect(names).toHaveText(['Report', 'Report (copy)', 'Report (copy) (copy)', 'Slides'])
  await expect(page.getByTestId('name-4')).toHaveText('Report (copy) (copy)')

  await page.getByTestId('duplicate-2').click()
  await expect(names).toHaveText(['Report', 'Report (copy)', 'Report (copy) (copy)', 'Slides', 'Slides (copy)'])
  expect(await ids()).toBe('doc-1 doc-3 doc-4 doc-2 doc-5')

  await page.getByTestId('delete-5').click()
  await page.getByTestId('delete-1').click()
  await expect(page.getByTestId('doc-count')).toHaveText('3')
  await page.getByTestId('duplicate-2').click()
  await expect(page.getByTestId('name-6')).toHaveText('Slides (copy)') // 5 is not reused
  expect(await ids()).toBe('doc-3 doc-4 doc-2 doc-6')
  await page.getByTestId('duplicate-6').click()
  await expect(page.getByTestId('docs').locator('li').last()).toHaveAttribute('data-testid', 'doc-7')
})
