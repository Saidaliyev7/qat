// Two Vite plugins, unmodified, in qatjs dev and in qatjs compress (Phase 4 DoD): Tailwind CSS v4
// generates the utilities the .qx files use; unplugin-icons serves an icon as a virtual module.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

test('Tailwind utilities from the .qx file are generated and applied', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toHaveCSS('font-weight', '700')
  await expect(page.locator('h1')).toHaveCSS('font-size', '24px')
  await expect(page.locator('button')).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(page.locator('main')).toHaveCSS('padding-top', '24px')
})

test('the icon comes from unplugin-icons (virtual module ~icons/lucide/house)', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.icon svg')).toHaveAttribute('viewBox', '0 0 24 24')
  await page.locator('button').click()
  await expect(page.locator('button')).toHaveText('Clicked 1')
})

test('dev: a class added to a .qx file is generated on the fly (the stylesheet is rebuilt)', async ({ page }) => {
  test.skip((process.env.QAT_SERVER ?? 'dev') !== 'dev')
  const file = fileURLToPath(new URL('../src/app.qx', import.meta.url))
  const original = readFileSync(file, 'utf8')
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  try {
    writeFileSync(file, original.replace('text-2xl font-bold', 'text-2xl font-bold underline'))
    await expect(page.locator('h1')).toHaveCSS('text-decoration-line', 'underline')
    await expect(page.locator('button')).toHaveText('Clicked 0')
  } finally {
    writeFileSync(file, original)
  }
})
