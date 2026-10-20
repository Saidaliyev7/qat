// The compiler runs in the page: output and diagnostics, as you type (Phase 5 item 2).
import { expect, test } from '@playwright/test'

test('compiles the sample .qx in the browser', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#output')).toContainText("import { computed, insert, on, signal, template } from 'qat'")
  await expect(page.locator('#output')).toContainText('count.set(count() + 1)')
  await expect(page.locator('#diagnostics li')).toHaveCount(0)
  const p = await page.evaluate(() => globalThis.__playground)
  console.log(`compiler loaded in ${p.loaded.toFixed(0)} ms, compiled in ${p.ms.toFixed(1)} ms`)
})

test('shows diagnostics with locations and fix hints as you type', async ({ page }) => {
  await page.goto('/')
  await page.locator('#source').fill('export default function A() {\n  return <div className="x" onClick={() => 1} />\n}\n')
  await expect(page.locator('#diagnostics li.error')).toHaveText([/^2:15 QX-REACT-ATTR /, /^2:29 QX-REACT-ATTR `onClick` is React syntax; in Qat write `on:click`/])
  await expect(page.locator('#output')).toHaveText('(no output: fix the errors below)')
  await page.locator('#source').fill('export default function A() {\n  return <div class="x" on:click={() => 1} />\n}\n')
  await expect(page.locator('#diagnostics li')).toHaveCount(0)
  await expect(page.locator('#output')).toContainText('template(')
})

test('the page loads nothing from the network but the page and the one compiler file', async ({ page }) => {
  const urls = []
  page.on('request', (r) => urls.push(new URL(r.url()).pathname))
  await page.goto('/')
  await expect(page.locator('#output')).toContainText('template(')
  expect(urls).toEqual(['/', '/qat-compiler.js'])
})
