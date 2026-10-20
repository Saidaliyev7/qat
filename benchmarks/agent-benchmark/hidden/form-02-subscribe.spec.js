import { expect, test } from './fixture.mjs'

test('the submit button is enabled only while the form is valid', async ({ page }) => {
  await page.goto('/')
  const submit = page.getByTestId('submit')
  const email = page.getByLabel('Email', { exact: true })
  const agree = page.getByLabel('I agree to receive emails')
  await expect(email).toHaveAttribute('data-testid', 'email')
  await expect(agree).toHaveAttribute('data-testid', 'agree')
  await expect(submit).toHaveText('Subscribe')
  await expect(submit).toBeDisabled()
  await email.fill('ada@')
  await expect(submit).toBeDisabled()
  await agree.check()
  await expect(submit).toBeDisabled() // the email is still invalid
  await email.fill('ada@example.com')
  await expect(submit).toBeEnabled() // no blur needed
  await agree.uncheck()
  await expect(submit).toBeDisabled()
  await agree.check()
  await expect(submit).toBeEnabled()
  await email.fill('')
  await expect(submit).toBeDisabled()
  await email.fill('grace@example.com')
  await expect(page.getByTestId('done')).toHaveCount(0)
  await submit.click()
  await expect(page.getByTestId('done')).toHaveText('Subscribed grace@example.com')
})
