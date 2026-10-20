import { expect, test } from './fixture.mjs'

test('a 409 from the server becomes the email field\'s error until the email is edited', async ({ page }) => {
  const posts = []
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/form/register') && posts.push(r.postDataJSON()))
  await page.goto('/')
  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password')
  const submit = page.getByTestId('submit')
  const error = page.getByTestId('email-error')
  await expect(email).toHaveAttribute('data-testid', 'email')
  await expect(password).toHaveAttribute('data-testid', 'password')
  await expect(submit).toHaveText('Create account')

  await submit.click()
  await email.fill('ada@example.com')
  await submit.click()
  await page.waitForTimeout(200)
  expect(posts).toEqual([]) // an empty field: nothing sent

  await password.fill('correct horse')
  await submit.click()
  await expect(submit).toBeDisabled()
  await expect(submit).toHaveText('Creating…')
  await expect(error).toHaveText('That email is already registered')
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(submit).toBeEnabled()
  await expect(submit).toHaveText('Create account')
  await expect(page.getByTestId('created')).toHaveCount(0)
  expect(posts).toEqual([{ email: 'ada@example.com', password: 'correct horse' }])

  // editing the password leaves it; editing the email clears it
  await password.fill('battery staple')
  await expect(error).toHaveText('That email is already registered')
  await email.fill('ada2@example.com')
  await expect(error).toBeHidden()
  await expect(email).not.toHaveAttribute('aria-invalid', 'true')

  await submit.click()
  await expect(page.getByTestId('created')).toHaveText('Account created for ada2@example.com')
  await expect(error).toBeHidden()
  expect(posts).toHaveLength(2)
})
