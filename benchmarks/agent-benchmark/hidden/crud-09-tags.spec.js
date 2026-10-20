import { expect, test } from './fixture.mjs'

test('tags: add with Enter, no blanks or duplicates, remove, at most five', async ({ page }) => {
  await page.goto('/')
  const tags = page.getByTestId('tags').locator('li')
  const input = page.getByTestId('tag-input')
  const count = page.getByTestId('tag-count')
  await expect(tags).toHaveCount(2)
  await expect(count).toHaveText('2/5')

  await input.fill('  Sports ')
  await input.press('Enter')
  await expect(tags).toHaveCount(3)
  await expect(tags.nth(2)).toContainText('sports')
  await expect(input).toHaveValue('')
  await expect(count).toHaveText('3/5')

  await input.fill('   ')
  await input.press('Enter')
  await input.fill('NEWS')
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await expect(tags).toHaveCount(3)

  await page.getByRole('button', { name: 'Remove news' }).click()
  await expect(tags).toHaveCount(2)
  await expect(page.getByTestId('tags')).not.toContainText('news')
  await expect(count).toHaveText('2/5')

  for (const t of ['a', 'b', 'c']) {
    await input.fill(t)
    await input.press('Enter')
  }
  await expect(count).toHaveText('5/5')
  await expect(input).toBeDisabled()
  await expect(tags).toHaveText([/^\s*tech\b/, /^\s*sports\b/, /^\s*a\b/, /^\s*b\b/, /^\s*c\b/])
  await page.getByRole('button', { name: 'Remove b' }).click()
  await expect(input).toBeEnabled()
  await expect(count).toHaveText('4/5')
  await input.fill('news')
  await input.press('Enter')
  await expect(tags.last()).toContainText('news')
})
