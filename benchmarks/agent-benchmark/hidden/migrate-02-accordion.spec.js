import { expect, test } from './fixture.mjs'

const IDS = ['shipping', 'returns', 'warranty']

test('accordion: one section open at a time', async ({ page }) => {
  await page.goto('/')
  const expectOpen = async (open) => {
    for (const id of IDS) {
      const header = page.getByTestId(`header-${id}`)
      const panel = page.getByTestId(`panel-${id}`)
      if (id === open) {
        await expect(panel).toBeVisible()
        await expect(header).toHaveAttribute('aria-expanded', 'true')
        await expect(page.getByTestId(`item-${id}`)).toHaveClass(/\bopen\b/)
      } else {
        await expect(panel).toBeHidden()
        await expect(header).toHaveAttribute('aria-expanded', 'false')
        await expect(page.getByTestId(`item-${id}`)).not.toHaveClass(/\bopen\b/)
      }
    }
  }
  await expect(page.getByTestId('accordion').locator('.acc-item')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Returns' })).toBeVisible()
  await expect(page.getByTestId('header-returns')).toHaveAttribute('aria-controls', 'panel-returns')
  await expectOpen('shipping')
  await expect(page.getByTestId('panel-shipping')).toHaveText('Orders ship within 2 business days.')
  await expect(page.getByRole('region', { name: 'Shipping' })).toBeVisible()

  await page.getByTestId('header-returns').click()
  await expectOpen('returns')
  await expect(page.getByTestId('panel-returns')).toHaveText('Return anything within 30 days for a full refund.')
  await page.getByTestId('header-warranty').click()
  await expectOpen('warranty')
  // clicking the open one closes it: none open
  await page.getByTestId('header-warranty').click()
  await expectOpen(null)
  // the keyboard works too (they are buttons)
  await page.getByTestId('header-shipping').focus()
  await page.keyboard.press('Enter')
  await expectOpen('shipping')
  await page.keyboard.press('Space')
  await expectOpen(null)
})
