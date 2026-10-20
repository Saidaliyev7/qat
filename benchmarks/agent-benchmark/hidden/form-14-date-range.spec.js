import { expect, test } from './fixture.mjs'

test.use({ timezoneId: 'Europe/Paris' }) // (clocks change on 2026-03-29 there: whatever the machine's zone)

test('the check-out must be after the check-in; nights are counted', async ({ page }) => {
  await page.goto('/')
  const start = page.getByLabel('Check-in')
  const end = page.getByLabel('Check-out')
  const error = page.getByTestId('range-error')
  const nights = page.getByTestId('nights')
  const book = page.getByTestId('book')
  await expect(start).toHaveAttribute('data-testid', 'start')
  await expect(end).toHaveAttribute('data-testid', 'end')
  await expect(start).toHaveAttribute('type', 'date')
  await expect(end).toHaveAttribute('type', 'date')
  await expect(book).toBeDisabled()

  await end.fill('2026-06-12')
  await expect(error).toBeHidden() // a date is missing
  await expect(nights).toBeHidden()
  await expect(book).toBeDisabled()

  await start.fill('2026-06-12')
  await expect(error).toHaveText('Check-out must be after check-in')
  await expect(nights).toBeHidden()
  await expect(book).toBeDisabled()
  await expect(end).toHaveAttribute('min', '2026-06-13')

  await start.fill('2026-06-20')
  await expect(error).toHaveText('Check-out must be after check-in')
  await expect(end).toHaveAttribute('min', '2026-06-21')

  await end.fill('2026-06-21')
  await expect(error).toBeHidden()
  await expect(nights).toHaveText('1 night')
  await expect(book).toBeEnabled()

  // across a month end
  await start.fill('2026-06-29')
  await end.fill('2026-07-02')
  await expect(nights).toHaveText('3 nights')
  await expect(end).toHaveAttribute('min', '2026-06-30')
  await book.click()
  await expect(page.getByTestId('booked')).toHaveText('Booked 3 nights from 2026-06-29 to 2026-07-02')

  // across the end of March (a daylight-saving change in many time zones) and a year end
  await start.fill('2026-03-28')
  await end.fill('2026-04-02')
  await expect(nights).toHaveText('5 nights')
  await start.fill('2026-12-31')
  await expect(end).toHaveAttribute('min', '2027-01-01')
  await expect(error).toHaveText('Check-out must be after check-in')
  await end.fill('2027-01-01')
  await expect(nights).toHaveText('1 night')
  await book.click()
  await expect(page.getByTestId('booked')).toHaveText('Booked 1 night from 2026-12-31 to 2027-01-01')
})
