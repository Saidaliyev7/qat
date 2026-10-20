import { expect, test } from './fixture.mjs'

test('messages appear after blur or submit, follow the value, and a valid form submits', async ({ page }) => {
  await page.goto('/')
  const err = (f) => page.getByTestId(`${f}-error`)
  await expect(page.getByLabel('Name')).toHaveAttribute('data-testid', 'name')
  await expect(page.getByLabel('Email')).toHaveAttribute('data-testid', 'email')
  await expect(page.getByLabel('Password')).toHaveAttribute('data-testid', 'password')
  // nothing shown before any interaction; typing alone shows nothing either
  await page.getByTestId('email').fill('ada')
  for (const f of ['name', 'email', 'password']) await expect(err(f)).toBeHidden()
  // blur shows that field's message only
  await page.getByTestId('email').blur()
  await expect(err('email')).toHaveText('Enter a valid email')
  await expect(err('name')).toBeHidden()
  await expect(err('password')).toBeHidden()
  // from then on it follows the value
  await page.getByTestId('email').fill('')
  await expect(err('email')).toHaveText('Email is required')
  await page.getByTestId('email').fill('ada@example.com')
  await expect(err('email')).toBeHidden()
  // a submit attempt shows every invalid field's message
  await page.getByTestId('signup').locator('button, [type=submit]').first().click()
  await expect(err('name')).toHaveText('Name is required')
  await expect(err('password')).toHaveText('Password must be at least 8 characters')
  await expect(page.getByTestId('welcome')).toHaveCount(0)
  await page.getByTestId('name').fill('Ada')
  await expect(err('name')).toBeHidden()
  await page.getByTestId('password').fill('short')
  await expect(err('password')).toHaveText('Password must be at least 8 characters')
  await page.getByTestId('password').fill('analytical')
  await expect(err('password')).toBeHidden()
  await page.getByTestId('password').press('Enter')
  await expect(page.getByTestId('welcome')).toHaveText('Welcome, Ada!')
})
