import { expect, test } from './fixture.mjs'

test('search by name or email, case-insensitive, with a count and an empty state', async ({ page }) => {
  await page.goto('/')
  const items = page.getByTestId('contacts').locator('li')
  const count = page.getByTestId('result-count')
  const search = page.getByTestId('search')
  await expect(items).toHaveCount(6)
  await expect(count).toHaveText('6 of 6')
  await expect(page.getByTestId('no-results')).toHaveCount(0)

  await search.fill('nasa')
  await expect(items).toHaveCount(2)
  await expect(page.getByTestId('contact-4')).toBeVisible()
  await expect(page.getByTestId('contact-6')).toBeVisible()
  await expect(count).toHaveText('2 of 6')

  await search.fill('  ALAN ')
  await expect(items).toHaveCount(1)
  await expect(page.getByTestId('contact-3')).toContainText('alan@bletchley.uk')

  await search.fill('In')
  await expect(items).toHaveCount(3) // Alan Turing, Katherine Johnson, Linus Torvalds
  for (const id of [3, 4, 5]) await expect(page.getByTestId(`contact-${id}`)).toBeVisible()

  await search.fill(' zzz ')
  await expect(items).toHaveCount(0)
  await expect(page.getByTestId('no-results')).toHaveText('No contacts match "zzz"')
  await expect(count).toHaveText('0 of 6')

  await page.getByTestId('clear').click()
  await expect(search).toHaveValue('')
  await expect(items).toHaveCount(6)
  await expect(page.getByTestId('no-results')).toHaveCount(0)
})
