import { expect, test } from './fixture.mjs'

test('tag input: Enter and comma add, Backspace and × remove, limits', async ({ page }) => {
  await page.goto('/')
  const input = page.getByTestId('tag-input')
  const tags = page.getByTestId('tags').getByTestId('tag')
  const value = page.getByTestId('tags-value')
  const count = page.getByTestId('tag-count')
  const texts = async (expected) => {
    await expect(tags).toHaveCount(expected.length)
    for (let i = 0; i < expected.length; i++) await expect(tags.nth(i)).toContainText(expected[i])
    await expect(value).toHaveValue(expected.join(','))
    await expect(count).toHaveText(`${expected.length} / 5`)
  }
  await texts(['javascript', 'css'])
  await expect(page.getByLabel('Tags')).toHaveAttribute('placeholder', 'Add a tag…')
  // the chips come before the input
  expect(await page.getByTestId('tags').evaluate((box) => [...box.children].at(-1).matches('[data-testid="tag-input"]'))).toBe(true)

  await input.fill('  HTML ')
  await input.press('Enter')
  await texts(['javascript', 'css', 'html'])
  await expect(input).toHaveValue('')
  await input.pressSequentially('react,')
  await texts(['javascript', 'css', 'html', 'react'])
  await expect(input).toHaveValue('')
  // empty: nothing; duplicate (any case): nothing, the input is emptied
  await input.press('Enter')
  await texts(['javascript', 'css', 'html', 'react'])
  await input.fill('CSS')
  await input.press('Enter')
  await texts(['javascript', 'css', 'html', 'react'])
  await expect(input).toHaveValue('')
  // Enter does not submit the form
  await page.evaluate(() => (globalThis.__same = true))
  await input.fill('node')
  await input.press('Enter')
  await texts(['javascript', 'css', 'html', 'react', 'node'])
  expect(await page.evaluate(() => globalThis.__same)).toBe(true)
  await expect(count).toHaveClass(/\bfull\b/)
  await expect(input).toHaveAttribute('placeholder', 'Maximum reached')
  // a sixth is not added
  await input.fill('vue')
  await input.press('Enter')
  await texts(['javascript', 'css', 'html', 'react', 'node'])
  await expect(input).toHaveValue('')

  // Backspace in the empty input removes the last one
  await input.press('Backspace')
  await texts(['javascript', 'css', 'html', 'react'])
  await expect(count).not.toHaveClass(/\bfull\b/)
  await expect(input).toHaveAttribute('placeholder', 'Add a tag…')
  // … but not while there is text
  await input.fill('ab')
  await input.press('Backspace')
  await expect(input).toHaveValue('a')
  await texts(['javascript', 'css', 'html', 'react'])
  await input.fill('')
  await input.press('Backspace')
  await input.press('Backspace')
  await texts(['javascript', 'css'])

  // × removes that tag and gives the focus back to the input
  await page.getByRole('button', { name: 'Remove javascript' }).click()
  await texts(['css'])
  await expect(input).toBeFocused()
  await input.press('Backspace')
  await texts([])
  await input.press('Backspace') // nothing left: no error
  await texts([])
  await input.pressSequentially('a,b,')
  await texts(['a', 'b'])
})
