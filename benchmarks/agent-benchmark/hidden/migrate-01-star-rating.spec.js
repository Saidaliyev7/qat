import { expect, test } from './fixture.mjs'

const on = /\bon\b/
const hover = /\bhover\b/

test('star rating: click sets and clears, hover previews', async ({ page }) => {
  await page.goto('/')
  const star = (n) => page.getByTestId(`star-${n}`)
  const label = page.getByTestId('rating-label')
  await expect(page.getByTestId('rating').locator('button')).toHaveCount(5)
  await expect(label).toHaveText('No rating')
  await expect(star(3)).toHaveAttribute('aria-label', '3 stars')
  await expect(star(1)).toHaveAttribute('aria-label', '1 star')
  for (let n = 1; n <= 5; n++) await expect(star(n)).toHaveAttribute('aria-pressed', 'false')

  await star(3).click()
  await expect(label).toHaveText('3 of 5')
  for (let n = 1; n <= 3; n++) await expect(star(n)).toHaveClass(on)
  for (let n = 4; n <= 5; n++) await expect(star(n)).not.toHaveClass(on)
  await expect(star(3)).toHaveAttribute('aria-pressed', 'true')
  await expect(star(2)).toHaveAttribute('aria-pressed', 'false')

  // hovering previews without changing the rating
  await star(5).hover()
  for (let n = 1; n <= 5; n++) await expect(star(n)).toHaveClass(hover)
  await star(2).hover()
  await expect(star(2)).toHaveClass(hover)
  await expect(star(3)).not.toHaveClass(hover)
  await expect(label).toHaveText('3 of 5')
  await page.mouse.move(5, 400) // leave the group
  for (let n = 1; n <= 5; n++) await expect(star(n)).not.toHaveClass(hover)
  await expect(star(3)).toHaveClass(on)

  await star(5).click()
  await expect(label).toHaveText('5 of 5')
  await expect(star(5)).toHaveClass(on)
  await star(1).click()
  await expect(label).toHaveText('1 of 5')
  await expect(star(2)).not.toHaveClass(on)
  // the same star again clears it
  await star(1).click()
  await expect(label).toHaveText('No rating')
  for (let n = 1; n <= 5; n++) await expect(star(n)).not.toHaveClass(on)
  await expect(star(1)).toHaveAttribute('aria-pressed', 'false')
})
