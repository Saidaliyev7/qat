// 10b B5's gate (D290): what a page loads in the browser, by mode — the JS (gzip) and requests of a
// first visit, from `qatjs preview` of the app's dist/. For a route auto would render otherwise than
// the hand: build with each, measure both.
//   node scripts/measure/auto-bytes.mjs examples/admin /orders
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const repo = join(import.meta.dirname, '../..')
const [app, ...paths] = process.argv.slice(2)
const { chromium } = createRequire(join(repo, 'benchmarks/scale/package.json'))('playwright-core')
const p = spawn(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'preview', resolve(app), '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
const url = await new Promise((done) => p.stdout.on('data', (d) => { const m = /http:\/\/localhost:\d+/.exec(String(d)); if (m) done(m[0]) }))
const browser = await chromium.launch({ channel: 'chrome' })
const out = {}
for (const path of paths) {
  const page = await browser.newPage()
  let js = 0, requests = 0, html = 0
  page.on('response', async (r) => {
    const body = await r.body().catch(() => null)
    if (!body) return
    if (/\.m?js(\?|$)/.test(r.url())) js += gzipSync(body).length, requests++
    else if (r.request().resourceType() === 'document') html += gzipSync(body).length
  })
  await page.goto(url + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(300)
  out[path] = { js, requests, html }
  await page.close()
}
console.log(JSON.stringify(out))
await browser.close()
p.kill()
