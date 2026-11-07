// The screenshots of docs/debug.md, from the running shop: `qatjs dev --devtools` on examples/shop,
// driven by Playwright in the local Chrome, each one encoded as WebP by Chrome itself (canvas; no
// image tool needed) and written to docs/assets/.
//
//   node scripts/docs/debug-screenshots.mjs
//
// Nothing leaves the machine: the dev server listens on localhost, the browser is the local one.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const repo = join(import.meta.dirname, '../..')
const shop = join(repo, 'examples/shop')
const require = createRequire(join(shop, 'package.json'))
const pw = await import(pathToFileURL(require.resolve('@playwright/test')).href)
const chromium = pw.chromium ?? pw.default.chromium
const { dev } = await import(pathToFileURL(join(repo, 'packages/toolchain/src/dev.js')).href)
const out = join(repo, 'docs/assets')

const server = await dev({ root: shop, port: 0, devtools: true, log: null })
const browser = await chromium.launch({ channel: 'chrome' })
/** the PNG → WebP in the page's own canvas, at most `width` px wide */
async function webp(page, png, name, { width = 960, quality = 0.8 } = {}) {
  const data = await page.evaluate(
    async ([b64, width, quality]) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + b64
      await img.decode()
      const scale = Math.min(1, width / img.naturalWidth)
      const c = document.createElement('canvas')
      c.width = Math.round(img.naturalWidth * scale)
      c.height = Math.round(img.naturalHeight * scale)
      const g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, 0, 0, c.width, c.height)
      return c.toDataURL('image/webp', quality).split(',')[1]
    },
    [png.toString('base64'), width, quality],
  )
  const bytes = Buffer.from(data, 'base64')
  writeFileSync(join(out, name), bytes)
  console.log(`docs/assets/${name}: ${(bytes.length / 1024).toFixed(1)} KiB`)
}

try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 860 }, deviceScaleFactor: 1 })
  const panel = page.locator('qat-devtools [data-qat-devtools]')
  const tab = async (name) => {
    await panel.locator(`[data-tab="${name}"]`).click()
    await panel.locator(`main[data-ready="${name}"]`).waitFor()
    return panel.locator('main')
  }
  await page.goto(new URL('/products/1', server.url).href)
  await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
  await page.reload()
  await page.locator('.detail h1', { hasText: 'Kettle' }).waitFor()
  await page.locator('.category', { hasText: 'Kitchen' }).waitFor()
  if (!(await panel.isVisible())) await page.keyboard.press('Alt+Shift+D')
  await panel.waitFor()

  // 1. Explain, element-first: the quantity field → its binding → the effect → Detail.qty → the
  //    last writer (the shop's dev-only "Download report()" button shows at the foot of the page)
  await page.locator('input.qty').fill('3')
  const explain = await tab('explain')
  await explain.locator('[data-input="selector"]').fill('.qty')
  await explain.locator('[data-input="selector"]').press('Enter')
  await explain.locator('[data-binding="prop:value"] [data-last-writer]').first().waitFor()
  await webp(page, await page.screenshot(), 'debug-explain.webp')

  // 2. Stores: the cart, the action log (graph ids of the handlers), time travel
  await page.getByRole('button', { name: 'Add to cart' }).click()
  await page.locator('a.cart-link', { hasText: 'Cart (3)' }).waitFor()
  const stores = await tab('stores')
  await stores.locator('[data-table="actions"] tbody tr').first().waitFor()
  await stores.locator('[data-table="actions"]').evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await webp(page, await page.screenshot(), 'debug-stores.webp')
} finally {
  await browser.close()
  await server.close()
}
