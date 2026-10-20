import { expect, test } from './fixture.mjs'

test('the city select follows the country, even when answers arrive out of order', async ({ page }) => {
  await page.goto('/')
  const country = page.getByLabel('Country')
  const city = page.getByLabel('City')
  const cityNames = () => city.locator('option:not([value=""])')
  const choice = page.getByTestId('choice')
  await expect(country).toHaveAttribute('data-testid', 'country')
  await expect(city).toHaveAttribute('data-testid', 'city')
  await expect(country.locator('option')).toHaveText(['Choose a country', 'France', 'Japan', 'Brazil'])
  await expect(city).toBeDisabled()
  await expect(choice).toHaveText('Nothing chosen')

  await country.selectOption('FR') // France answers in 700 ms
  await expect(city).toBeEnabled()
  await expect(cityNames()).toHaveText(['Paris', 'Lyon', 'Marseille'])
  await expect(city.locator('option').first()).toHaveText('Choose a city')
  await city.selectOption('Lyon')
  await expect(choice).toHaveText('Lyon, France')

  // another country: the city is reset
  await country.selectOption('BR')
  await expect(city).toHaveValue('')
  await expect(choice).toHaveText('Nothing chosen')
  await expect(cityNames()).toHaveText(['São Paulo', 'Rio de Janeiro'])
  await city.selectOption('Rio de Janeiro')
  await expect(choice).toHaveText('Rio de Janeiro, Brazil')

  // France (slow) then Japan (fast) at once: France's late answer must not win
  await country.selectOption('FR')
  await country.selectOption('JP')
  await expect(cityNames()).toHaveText(['Tokyo', 'Osaka', 'Kyoto', 'Sapporo'])
  await page.waitForTimeout(1000)
  await expect(cityNames()).toHaveText(['Tokyo', 'Osaka', 'Kyoto', 'Sapporo'])
  await expect(choice).toHaveText('Nothing chosen')
  await city.selectOption('Kyoto')
  await expect(choice).toHaveText('Kyoto, Japan')

  await country.selectOption('')
  await expect(city).toBeDisabled()
  await expect(choice).toHaveText('Nothing chosen')
})
