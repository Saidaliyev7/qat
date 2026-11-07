// Records bugs/cart-checkout.json: a real report() from the shop under `qatjs dev`, by a scripted
// session in Chrome, downloaded through the page's own dev-only "Download report()" button.
//
//   node bugs/record.mjs            (from examples/shop; rewrites bugs/cart-checkout.json)
//
// The session: /products/1 → quantity 2 → Add to cart → the cart link → Checkout → the form
// (RFC 2606 example data only) → Place order → /done. The replay tests read the file
// (packages/toolchain/test/devtools-shop.test.ts, devtools-build.test.ts; docs/debug.md).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { dev } from '@qatjs/toolchain/src/dev.js'

const shop = join(import.meta.dirname, '..')
const out = join(import.meta.dirname, 'cart-checkout.json')

const server = await dev({ root: shop, port: 0, log: null })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1280, height: 800 } })
  await page.goto(new URL('/products/1', server.url).href)
  // (the page's loads settle before the first event: the start state holds them)
  await page.locator('.detail h1', { hasText: 'Kettle' }).waitFor()
  await page.locator('.category', { hasText: 'Kitchen' }).waitFor()
  await page.locator('.reviews li').first().waitFor({ state: 'attached' })
  // (and the stock count, live from server/live.js: 12 B2)
  await page.locator('.stock').waitFor()
  await page.waitForFunction(() => globalThis.__qat_devtools)
  await page.locator('input.qty').fill('2')
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.locator('a.cart-link', { hasText: 'Cart (2)' }).waitFor()
  await page.locator('a.cart-link').click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await page.locator('input[name="email"]').fill('ada@example.com')
  await page.locator('input[name="name"]').fill('Ada')
  await page.locator('input[name="zip"]').fill('12345')
  await page.getByRole('button', { name: 'Place order' }).click()
  await page.waitForURL(/\/done$/)
  await page.locator('a.cart-link', { hasText: 'Cart (0)' }).waitFor()
  // the dev-only button: report() as a download
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download report()' }).click()
  const file = await (await download).path()
  const bug = JSON.parse(readFileSync(file, 'utf8'))
  // (stable across recordings: the browser's version is not part of the bug)
  bug.userAgent = bug.userAgent.replace(/Chrome\/[\d.]+/, 'Chrome/0').replace(/HeadlessChrome/, 'Chrome')
  writeFileSync(out, JSON.stringify(bug, null, 2) + '\n')
  console.log(`bugs/cart-checkout.json: ${bug.sequence.steps.length} steps, ${Object.keys(bug.sequence.expect).length} expected values, redacted: [${bug.redacted.join(', ')}]`)
} finally {
  await browser.close()
  await server.close()
}
