import { expect, test } from './fixture.mjs'

const file = (name, bytes, mimeType = 'application/octet-stream') => ({ name, mimeType, buffer: Buffer.alloc(bytes, 120) })

test('chosen files are listed with their sizes; big ones are rejected; clear empties the input', async ({ page }) => {
  await page.goto('/')
  const input = page.getByLabel('Attachments')
  const list = page.getByTestId('file-list').locator('li')
  const errors = page.getByTestId('file-errors').locator('li')
  const count = page.getByTestId('file-count')
  await expect(input).toHaveAttribute('data-testid', 'files')
  await expect(input).toHaveAttribute('type', 'file')
  await expect(count).toHaveText('No files selected')
  await expect(list).toHaveCount(0)

  await input.setInputFiles([file('notes.txt', 1500, 'text/plain'), file('big.bin', 1_048_577), file('photo.png', 1024, 'image/png'), file('exact.dat', 1_048_576)])
  await expect(list).toHaveText(['notes.txt (2 KB)', 'photo.png (1 KB)', 'exact.dat (1024 KB)'])
  await expect(errors).toHaveText(['big.bin is larger than 1 MB'])
  await expect(count).toHaveText('3 files selected')

  // a new choice replaces the old one
  await input.setInputFiles([file('report.pdf', 5000, 'application/pdf')])
  await expect(list).toHaveText(['report.pdf (5 KB)'])
  await expect(errors).toHaveCount(0)
  await expect(count).toHaveText('1 file selected')

  await page.getByTestId('clear').click()
  await expect(list).toHaveCount(0)
  await expect(errors).toHaveCount(0)
  await expect(count).toHaveText('No files selected')
  expect(await input.evaluate((el) => el.files.length)).toBe(0)

  await input.setInputFiles([file('huge.iso', 2_000_000), file('tiny.txt', 1, 'text/plain')])
  await expect(list).toHaveText(['tiny.txt (1 KB)'])
  await expect(errors).toHaveText(['huge.iso is larger than 1 MB'])
  await expect(count).toHaveText('1 file selected')
})
