// What each implementation sends: the bytes on the wire (brotli, as the shared server sends them)
// for a first visit to the catalog, and for the whole app (catalog, an item, the order form), by
// kind; the requests; and the JavaScript's size uncompressed (what the browser parses).
//   node measure/bytes.mjs   →   results/bytes.json
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chrome, here, names, serve } from './lib.mjs'

const out = {}
const browser = await chrome()
for (const name of names) {
  const server = await serve(name)
  const context = await browser.newContext()
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Network.enable')
  const reqs = new Map()
  cdp.on('Network.responseReceived', (e) => reqs.set(e.requestId, { url: e.response.url, type: e.type, mime: e.response.mimeType }))
  cdp.on('Network.loadingFinished', (e) => reqs.has(e.requestId) && (reqs.get(e.requestId).bytes = e.encodedDataLength))
  cdp.on('Network.dataReceived', (e) => reqs.has(e.requestId) && (reqs.get(e.requestId).raw = (reqs.get(e.requestId).raw ?? 0) + e.dataLength))
  const sum = () => {
    const list = [...reqs.values()].filter((r) => r.bytes != null && !r.url.includes('/api/'))
    const of = (test) => list.filter(test).reduce((n, r) => n + r.bytes, 0)
    const js = (r) => /javascript/.test(r.mime) || /\.m?js(\?|$)/.test(r.url)
    return { total: of(() => true), js: of(js), css: of((r) => /css/.test(r.mime)), html: of((r) => /html/.test(r.mime)), other: of((r) => !js(r) && !/css|html/.test(r.mime)), jsRaw: list.filter(js).reduce((n, r) => n + (r.raw ?? 0), 0), requests: list.length }
  }
  await page.goto(server.url + '/')
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 500)
  await page.waitForTimeout(1500) // (what a framework loads after the page is there: prefetches, a service worker)
  const first = sum()
  await page.locator('.row a.name').first().click()
  await page.waitForSelector('#add')
  await page.locator('header a[href="/order"], header a[href="/order/"]').first().click()
  await page.waitForSelector('#submit')
  await page.locator('#submit').click()
  await page.waitForSelector('.error')
  await page.waitForTimeout(1000)
  out[name] = { first, all: sum() }
  console.log(name.padEnd(8), 'first visit', JSON.stringify(first), '| all', JSON.stringify(out[name].all))
  await context.close()
  await server.close()
}
await browser.close()
writeFileSync(join(here, 'results/bytes.json'), JSON.stringify(out, null, 2) + '\n')
