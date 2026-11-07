// The compiler runs in the page: output and diagnostics, as you type. It loads on the first edit
// (the sample's output comes with the page), its parser as a separate, streamed .wasm.
import { expect, test } from '@playwright/test'

test('the page shows the sample compiled; editing compiles it again in the page, identically', async ({ page }) => {
  await page.goto('/')
  const served = await page.locator('#output').textContent()
  expect(served).toContain("import { computed, insert, on, signal, template } from '@qatjs/core'")
  expect(served).toContain('count.set(count() + 1)')
  await page.locator('#source').press('End') // an edit that changes nothing: a space added and removed
  await page.locator('#source').pressSequentially(' ')
  await page.locator('#source').press('Backspace')
  await expect(page.locator('#status')).toContainText('compiled in the page')
  expect(await page.locator('#output').textContent()).toBe(served)
  await expect(page.locator('#diagnostics li')).toHaveCount(0)
})

test('shows diagnostics with locations and fix hints as you type', async ({ page }) => {
  await page.goto('/')
  await page.locator('#source').fill('export default function A() {\n  return <div className="x" onClick={() => 1} />\n}\n')
  await expect(page.locator('#diagnostics li.error')).toHaveText([/^2:15 QX-REACT-ATTR /, /^2:29 QX-REACT-ATTR `onClick` is React syntax; in Qat write `on:click`/])
  await expect(page.locator('#output')).toHaveText('(no output: fix the errors below)')
  // (a button: a clickable <div> is a QX-A11Y-CLICK warning)
  await page.locator('#source').fill('export default function A() {\n  return <button class="x" on:click={() => 1}>ok</button>\n}\n')
  await expect(page.locator('#diagnostics li')).toHaveCount(0)
  await expect(page.locator('#output')).toContainText('template(')
})

test('nothing but the page loads until you edit; then the compiler and its .wasm, once (cached)', async ({ page, context }) => {
  const urls = []
  page.on('request', (r) => urls.push(new URL(r.url()).pathname))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  expect(urls).toEqual(['/'])
  await page.locator('#source').fill('export default function A() {\n  return <p>hi</p>\n}\n')
  await expect(page.locator('#status')).toContainText('compiled in the page')
  expect(urls).toEqual(['/', '/qat-compiler.js', '/oxc-parser.wasm'])
  // a second visit: both come from the browser's cache
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  const fromCache = new Set()
  const ids = {}
  cdp.on('Network.requestWillBeSent', (e) => (ids[e.requestId] = new URL(e.request.url).pathname))
  cdp.on('Network.requestServedFromCache', (e) => fromCache.add(ids[e.requestId]))
  cdp.on('Network.responseReceived', (e) => e.response.fromDiskCache && fromCache.add(ids[e.requestId]))
  await page.reload()
  await page.locator('#source').fill('export default function B() {\n  return <p>again</p>\n}\n')
  await expect(page.locator('#output')).toContainText('again')
  expect([...fromCache].sort()).toEqual(['/oxc-parser.wasm', '/qat-compiler.js'])
})

for (const [name, conditions] of [
  ['unthrottled', null],
  ['Fast 4G (9 Mbps, 60 ms)', { offline: false, latency: 60, downloadThroughput: (9e6 / 8) | 0, uploadThroughput: (1.5e6 / 8) | 0 }],
])
  test(`page weight and time to first compile, cold cache, ${name}`, async ({ page, context }) => {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    if (conditions) await cdp.send('Network.emulateNetworkConditions', conditions)
    const bytes = {}
    cdp.on('Network.loadingFinished', (e) => (bytes[e.requestId] = e.encodedDataLength))
    const names = {}
    cdp.on('Network.responseReceived', (e) => (names[e.requestId] = new URL(e.response.url).pathname))
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    const pageWeight = Object.values(bytes).reduce((a, b) => a + b, 0)
    await page.locator('#source').fill('export default function A() {\n  let n = state(1)\n  return <p>{n}</p>\n}\n')
    await expect(page.locator('#status')).toContainText('compiled in the page')
    const p = await page.evaluate(() => globalThis.__playground)
    const all = Object.fromEntries(Object.entries(bytes).map(([id, b]) => [names[id], b]))
    console.log(`playground ${name}: page ${(pageWeight / 1e3).toFixed(1)} kB before the first edit; then ${Object.entries(all).filter(([n]) => n !== '/').map(([n, b]) => `${n} ${(b / 1e3).toFixed(0)} kB`).join(', ')} (gzip, on the wire); first compile ${p.firstCompile.toFixed(0)} ms after the first edit (compiler loaded in ${p.loaded.toFixed(0)} ms, compile ${p.ms.toFixed(1)} ms)`)
    expect(pageWeight).toBeLessThan(10_000)
  })
