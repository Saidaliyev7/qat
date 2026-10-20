// The build stays small: the site's own JavaScript and CSS (without the playgrounds' engines, which
// load only on a playground's first edit), each route's first load, and dist/ as a whole.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { routes } from '../prerender.mjs'

const dist = join(import.meta.dirname, '../dist')
const ENGINE = /^(qat-compiler|qat-migrate|oxc-parser|play-worker)-/
const kB = (n) => (n / 1e3).toFixed(1) + ' kB'
/**
 * Every docs/*.md page is a chunk of the site and an entry in the search index, so their totals
 * grow with the docs: the budgets were set at 19 pages, and each page past that is allowed 3 kB of
 * JS and 2 kB of index. A route's first load (below) is the gate that does not move.
 */
const pages = readdirSync(join(import.meta.dirname, '../../../docs')).filter((f) => f.endsWith('.md')).length
const extra = Math.max(0, pages - 19)

test('the site’s size (gzip): its JavaScript and CSS, the engines apart, dist/ in all', async ({}, info) => {
  const assets = readdirSync(join(dist, 'assets'))
  const gz = (f) => gzipSync(readFileSync(join(dist, 'assets', f))).length
  const sum = (fs) => fs.reduce((n, f) => n + gz(f), 0)
  const js = assets.filter((f) => f.endsWith('.js') && !ENGINE.test(f))
  const css = assets.filter((f) => f.endsWith('.css'))
  const engines = assets.filter((f) => ENGINE.test(f))
  const search = assets.filter((f) => /^search-.*\.json$/.test(f))
  let all = 0
  const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : (all += statSync(join(d, f)).size)))
  walk(dist)
  const line = `site JS ${kB(sum(js))} in ${js.length} chunks, CSS ${kB(sum(css))}, search index ${kB(sum(search))}, playground engines ${kB(sum(engines))} (${engines.join(', ')}); dist/ ${kB(all)} on disk`
  console.log(line)
  info.annotations.push({ type: 'size', description: line })
  expect(sum(js)).toBeLessThan(120_000 + extra * 3_000)
  expect(sum(css)).toBeLessThan(8_000)
  expect(sum(search)).toBeLessThan(40_000 + extra * 2_000)
})

test('each route’s first load (HTML, CSS, JS on the wire, gzip): under 60 kB', async ({ page }, info) => {
  const rows = []
  for (const route of routes()) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    const bytes = new Map()
    cdp.on('Network.loadingFinished', (e) => bytes.set(e.requestId, e.encodedDataLength))
    await page.goto(route)
    await page.waitForLoadState('networkidle')
    const total = [...bytes.values()].reduce((a, b) => a + b, 0)
    rows.push([route, total, bytes.size])
    await cdp.detach()
  }
  const line = rows.map(([r, b, n]) => `${r} ${kB(b)}/${n}`).join(', ')
  console.log('first load per route (bytes/requests): ' + line)
  info.annotations.push({ type: 'size', description: line })
  for (const [route, b] of rows) expect(b, route).toBeLessThan(60_000)
})
