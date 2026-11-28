// Records a dev profile of the shop (10b B4's gate, D289): `qatjs dev --count`, then a session — the
// home page, a product, the cart, the checkout, back home — and the counters it posted, in
// examples/shop/qat.profile.json (copied to the toolchain's test fixtures).
//   node scripts/measure/profile-shop.mjs
import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const shop = join(repo, 'examples/shop')
const { chromium } = createRequire(join(repo, 'benchmarks/scale/package.json'))('playwright-core')
rmSync(join(shop, 'qat.profile.json'), { force: true })
const p = spawn(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'dev', shop, '--count', '--port', '0', '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, QAT_NO_OPEN: '1' } })
const url = await new Promise((done) => p.stdout.on('data', (d) => { const m = /http:\/\/localhost:\d+/.exec(String(d)); if (m) done(m[0]) }))
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage()
const go = async (path) => (await page.goto(url + path), await page.waitForLoadState('networkidle'))
await go('/')
for (const name of [/^Products/, /^Cart/]) {
  const link = page.getByRole('link', { name }).first()
  if (await link.count()) (await link.click(), await page.waitForLoadState('networkidle'))
}
await go('/products/1')
const add = page.getByRole('button', { name: 'Add to cart' })
if (await add.count()) await add.click()
await page.getByRole('link', { name: /^Cart/ }).first().click()
await page.waitForLoadState('networkidle')
const checkout = page.getByRole('link', { name: /checkout/i }).first()
if (await checkout.count()) (await checkout.click(), await page.waitForLoadState('networkidle'))
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
await page.waitForTimeout(400)
await page.getByRole('link', { name: /home|qat shop/i }).first().click().catch(() => {})
await page.waitForTimeout(400)
await page.evaluate(() => dispatchEvent(new Event('pagehide')))
await page.waitForTimeout(800)
await browser.close()
p.kill()
if (!existsSync(join(shop, 'qat.profile.json'))) throw new Error('no profile written')
copyFileSync(join(shop, 'qat.profile.json'), join(repo, 'packages/toolchain/test/fixtures/shop-profile.json'))
console.log(JSON.stringify(JSON.parse((await import('node:fs')).readFileSync(join(shop, 'qat.profile.json'), 'utf8')).routes))
