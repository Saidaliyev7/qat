import { expect, test } from './fixture.mjs'

const IDS = ['description', 'specs', 'reviews', 'shipping']

test('tabs: click, arrow keys with focus, Home/End, roving tabindex', async ({ page }) => {
  await page.goto('/')
  const tab = (id) => page.getByTestId(`tab-${id}`)
  const selected = async (id, focused = true) => {
    for (const other of IDS) {
      if (other === id) {
        await expect(tab(id)).toHaveAttribute('aria-selected', 'true')
        await expect(tab(id)).toHaveAttribute('tabindex', '0')
        await expect(tab(id)).toHaveClass(/\bselected\b/)
        await expect(page.getByTestId(`panel-${id}`)).toBeVisible()
      } else {
        await expect(tab(other)).toHaveAttribute('aria-selected', 'false')
        await expect(tab(other)).toHaveAttribute('tabindex', '-1')
        await expect(tab(other)).not.toHaveClass(/\bselected\b/)
        await expect(page.getByTestId(`panel-${other}`)).toBeHidden()
      }
    }
    if (focused) await expect(tab(id)).toBeFocused()
  }
  await expect(page.getByRole('tablist', { name: 'Product' }).getByRole('tab')).toHaveCount(4)
  await expect(page.getByRole('tab', { name: 'Reviews (2)' })).toHaveAttribute('aria-controls', 'panel-reviews')
  await selected('description', false)
  await expect(page.getByRole('tabpanel')).toHaveText('A sturdy oak desk, 140 × 70 cm.')
  await expect(page.getByRole('tabpanel', { name: 'Description' })).toBeVisible()

  await tab('reviews').click()
  await selected('reviews')
  await expect(page.getByTestId('panel-reviews')).toHaveText('“Solid and beautiful.” — “Easy to assemble.”')
  await page.keyboard.press('ArrowRight')
  await selected('shipping')
  await page.keyboard.press('ArrowRight')
  await selected('description') // wraps
  await page.keyboard.press('ArrowLeft')
  await selected('shipping') // wraps back
  await page.keyboard.press('ArrowLeft')
  await selected('reviews')
  await page.keyboard.press('Home')
  await selected('description')
  await page.keyboard.press('End')
  await selected('shipping')
  await page.keyboard.press('ArrowDown') // other keys do nothing
  await selected('shipping')
  // Tab leaves the tab list for the panel (only the selected tab is in the Tab order)
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('panel-shipping')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await selected('shipping')
  await tab('specs').click()
  await selected('specs')
  await expect(page.getByTestId('panel-specs')).toHaveText('Oak, steel legs, 32 kg.')
})
