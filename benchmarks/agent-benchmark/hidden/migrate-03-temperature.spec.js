import { expect, test } from './fixture.mjs'

const invalid = /\binvalid\b/

test('temperature: two linked fields, rounding, empty and invalid input', async ({ page }) => {
  await page.goto('/')
  const c = page.getByTestId('celsius')
  const f = page.getByTestId('fahrenheit')
  const error = page.getByTestId('error')
  await expect(c).toHaveValue('20')
  await expect(f).toHaveValue('68')
  await expect(error).toBeHidden()
  await expect(page.getByLabel('Celsius')).toHaveCount(1)

  await c.fill('100')
  await expect(f).toHaveValue('212')
  await f.fill('32')
  await expect(c).toHaveValue('0')
  await f.fill('50')
  await expect(c).toHaveValue('10')
  await f.fill('100')
  await expect(c).toHaveValue('37.8') // 37.777… rounded
  // typed key by key: the field being typed in is never rewritten
  await c.fill('')
  await expect(f).toHaveValue('')
  await c.pressSequentially('37.')
  await expect(f).toHaveValue('98.6')
  await expect(c).toHaveValue('37.')
  await c.pressSequentially('2')
  await expect(c).toHaveValue('37.2')
  await expect(f).toHaveValue('99') // 98.96 → one decimal, no trailing 0
  await c.fill('')
  await c.pressSequentially('-40')
  await expect(f).toHaveValue('-40')
  await expect(error).toBeHidden()
  await expect(c).not.toHaveClass(invalid)

  // not a number: the field is marked, the other keeps its value
  await c.fill('abc')
  await expect(c).toHaveClass(invalid)
  await expect(c).toHaveAttribute('aria-invalid', 'true')
  await expect(error).toBeVisible()
  await expect(error).toHaveText('Celsius must be a number')
  await expect(f).toHaveValue('-40')
  await expect(f).not.toHaveClass(invalid)
  // fixing it clears the error
  await c.fill('1e2')
  await expect(f).toHaveValue('212')
  await expect(c).not.toHaveClass(invalid)
  await expect(c).toHaveAttribute('aria-invalid', 'false')
  await expect(error).toBeHidden()
  // the other way round, and an invalid field is cleared by typing in the other one
  await f.fill('x')
  await expect(error).toHaveText('Fahrenheit must be a number')
  await expect(f).toHaveClass(invalid)
  await expect(c).toHaveValue('1e2')
  await c.fill('0')
  await expect(f).toHaveValue('32')
  await expect(f).not.toHaveClass(invalid)
  await expect(f).toHaveAttribute('aria-invalid', 'false')
  await expect(error).toBeHidden()
  // Enter does not submit (no reload)
  await page.evaluate(() => (globalThis.__same = true))
  await c.press('Enter')
  await expect(f).toHaveValue('32')
  expect(await page.evaluate(() => globalThis.__same)).toBe(true)
})
