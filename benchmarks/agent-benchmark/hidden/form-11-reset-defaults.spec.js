import { expect, test } from './fixture.mjs'

test('settings save to localStorage; reset goes back to the defaults without saving', async ({ page }) => {
  await page.goto('/')
  const name = page.getByLabel('Display name')
  const theme = page.getByLabel('Theme')
  const size = page.getByLabel('Font size')
  const notify = page.getByLabel('Email notifications')
  const preview = page.getByTestId('preview')
  const expectDefaults = async () => {
    await expect(name).toHaveValue('Guest')
    await expect(theme).toHaveValue('system')
    await expect(size).toHaveValue('16')
    await expect(notify).toBeChecked()
    await expect(preview).toHaveText('Guest · system · 16px · notifications on')
  }
  await expect(name).toHaveAttribute('data-testid', 'display-name')
  await expect(theme).toHaveAttribute('data-testid', 'theme')
  await expect(size).toHaveAttribute('data-testid', 'font-size')
  await expect(notify).toHaveAttribute('data-testid', 'notify')
  await expect(page.getByTestId('reset')).toHaveText('Reset to defaults')
  await expectDefaults()

  // the preview is live
  await name.fill('Ada')
  await theme.selectOption('dark')
  await size.fill('20')
  await notify.uncheck()
  await expect(preview).toHaveText('Ada · dark · 20px · notifications off')

  // reset (nothing saved yet)
  await page.getByTestId('reset').click()
  await expectDefaults()

  // save, reload: the saved values come back
  await name.fill('Grace')
  await theme.selectOption('light')
  await size.fill('18')
  await page.getByTestId('save').click()
  await page.reload()
  await expect(name).toHaveValue('Grace')
  await expect(theme).toHaveValue('light')
  await expect(size).toHaveValue('18')
  await expect(notify).toBeChecked()
  await expect(preview).toHaveText('Grace · light · 18px · notifications on')

  // reset does not save
  await page.getByTestId('reset').click()
  await expectDefaults()
  await page.reload()
  await expect(preview).toHaveText('Grace · light · 18px · notifications on')
  await expect(name).toHaveValue('Grace')
})
