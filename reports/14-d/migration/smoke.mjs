// Visit paths of a running app in headless Chromium; print the text of #root/#app and page errors.
// node reports/14-d/migration/smoke.mjs http://localhost:4190 / /cart /checkout /orders
import { createRequire } from 'node:module'
const require = createRequire('/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/node_modules/.pnpm/playwright@1.64.1/node_modules/')
const { chromium } = require('playwright')

const [base, ...paths] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: '/Users/saidaliyev/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell' })
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`))
page.on('console', (m) => m.type() === 'error' && errs.push(`console.error: ${m.text()}`))
page.on('requestfailed', (r) => errs.push(`requestfailed: ${r.url()}`))
page.on('response', (r) => r.status() >= 400 && errs.push(`HTTP ${r.status()}: ${r.url()}`))
for (const p of paths) {
  errs.length = 0
  await page.goto(base + p)
  await page.waitForTimeout(800)
  const text = await page.evaluate(() => (document.querySelector('#root, #app') ?? document.body).innerText.replace(/\s+/g, ' ').slice(0, 300))
  console.log(`${p}: "${text}"`)
  for (const e of [...new Set(errs)]) console.log(`   ${e.slice(0, 220)}`)
}
await browser.close()
