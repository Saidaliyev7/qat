// The build stays small: the site's own JavaScript and CSS (without the playgrounds' engines, which
// load only on a playground's first edit), each route's first load, and dist/ as a whole.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { expect, test } from '@playwright/test'
import { routes } from '../prerender.mjs'

const dist = join(import.meta.dirname, '../dist')
const ENGINE = /^(qat-compiler|qat-migrate|oxc-parser|play-worker)-/
/**
 * The docs' own text (D183, owner): each docs/*.md page is a chunk `{ slug, title, description,
 * html }`, and a prerendered page's HTML holds its article. Content is reported, not gated: the
 * gates below measure the site's code (layouts, search, router, runtime, playground pages).
 */
const CONTENT = new Set(readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js') && /^var \w+=\{slug:/.test(readFileSync(join(dist, 'assets', f), 'utf8').slice(0, 40))))
const kB = (n) => (n / 1e3).toFixed(1) + ' kB'

test('the site’s size (gzip): its JavaScript and CSS, the engines apart, dist/ in all', async ({}, info) => {
  const assets = readdirSync(join(dist, 'assets'))
  const gz = (f) => gzipSync(readFileSync(join(dist, 'assets', f))).length
  const sum = (fs) => fs.reduce((n, f) => n + gz(f), 0)
  const js = assets.filter((f) => f.endsWith('.js') && !ENGINE.test(f) && !CONTENT.has(f))
  const content = assets.filter((f) => CONTENT.has(f))
  const css = assets.filter((f) => f.endsWith('.css'))
  const engines = assets.filter((f) => ENGINE.test(f))
  const search = assets.filter((f) => /^search-.*\.json$/.test(f))
  let all = 0
  const walk = (d) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : (all += statSync(join(d, f)).size)))
  walk(dist)
  const line = `site JS (code) ${kB(sum(js))} in ${js.length} chunks, docs content ${kB(sum(content))} in ${content.length} pages (reported, not gated), CSS ${kB(sum(css))}, search index ${kB(sum(search))}, playground engines ${kB(sum(engines))} (${engines.join(', ')}); dist/ ${kB(all)} on disk`
  console.log(line)
  info.annotations.push({ type: 'size', description: line })
  expect(sum(js)).toBeLessThan(45_000) // the site's code (35.4 kB when set)
  expect(sum(css)).toBeLessThan(8_000)
  // (the search index is the docs' text, indexed, loaded on the first search: content, reported above)
})

test('each route’s first load (HTML, CSS, JS on the wire, gzip), without the page’s own content: under 60 kB; its fonts apart, under 95 kB', async ({ page }, info) => {
  const rows = []
  for (const route of routes()) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    const bytes = new Map()
    /** the page's own content: its HTML document, its docs chunk and its images (docs/assets/, lazy) */
    const own = new Set()
    /** the faces (qat/ui's woff2 subsets, D236): a gate of their own, as the code's is HTML, CSS and JS */
    const fonts = new Set()
    cdp.on('Network.responseReceived', (e) => {
      if (e.type === 'Document' || e.type === 'Image' || CONTENT.has(e.response.url.split('/').pop())) own.add(e.requestId)
      if (e.type === 'Font') fonts.add(e.requestId)
    })
    cdp.on('Network.loadingFinished', (e) => bytes.set(e.requestId, e.encodedDataLength))
    await page.goto(route)
    await page.waitForLoadState('networkidle')
    const total = [...bytes.values()].reduce((a, b) => a + b, 0)
    const text = [...bytes].reduce((a, [id, b]) => a + (own.has(id) ? b : 0), 0)
    const type = [...bytes].reduce((a, [id, b]) => a + (fonts.has(id) ? b : 0), 0)
    rows.push([route, total - text - type, bytes.size, text, type])
    await cdp.detach()
  }
  const line = rows.map(([r, b, n, t, f]) => `${r} ${kB(b)}+${kB(t)}+${kB(f)}/${n}`).join(', ')
  console.log('first load per route (code + own content + fonts, gzip/requests): ' + line)
  info.annotations.push({ type: 'size', description: line })
  for (const [route, b] of rows) expect(b, route).toBeLessThan(60_000)
  // (a gate of its own, set as measured — 68.9–93.0 kB when set, D236: Inter's Latin subset, Commit Mono
  // 400 and 500, and the Azerbaijani and sign subsets where a page has those letters; cached across pages)
  for (const [route, , , , f] of rows) expect(f, `${route} fonts`).toBeLessThan(95_000)
})
