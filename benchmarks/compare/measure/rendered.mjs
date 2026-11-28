// Pages that arrive as HTML: the same first visit as load.mjs — a slow phone, an empty cache —
// for the builds that render the catalog ahead of time, beside the ones that render it in the
// browser. Besides the paints and the 500 rows: what the visit weighs (the document, the script,
// everything, as sent), and a letter typed into the search box the moment the box is there — when
// its result shows (`answered`), or that it never did (`lost`: the page was not listening yet, and
// did not take the key up once it was).
//   APPS=qat,qat-static,qwik node measure/rendered.mjs [runs]   →   results/rendered.json
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SLOW_4G, chrome, here, names, serve, stats } from './lib.mjs'

const RUNS = Number(process.argv[2] ?? 9)
const out = {}
const browser = await chrome()
const servers = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await serve(n, { h2: true })])))
const samples = Object.fromEntries(names.map((n) => [n, { fcp: [], lcp: [], ready: [], blocked: [], box: [], answered: [], lost: 0, html: [], js: [], total: [], requests: [] }]))
for (let run = 0; run < RUNS; run++)
  for (const name of names) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const sent = { html: 0, js: 0, total: 0, requests: 0 }
    const types = new Map()
    cdp.on('Network.responseReceived', (e) => types.set(e.requestId, e.type))
    cdp.on('Network.loadingFinished', (e) => {
      const t = types.get(e.requestId)
      sent.requests++
      sent.total += e.encodedDataLength
      if (t === 'Document') sent.html += e.encodedDataLength
      if (t === 'Script') sent.js += e.encodedDataLength
    })
    await page.addInitScript(() => {
      const m = (window.__m = { lcp: 0, blocked: 0, ready: 0, box: 0, answered: 0 })
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.blocked += Math.max(0, e.duration - 50)))).observe({ type: 'longtask', buffered: true })
      const seen = () => {
        if (!m.ready && document.querySelectorAll('.row').length === 500) m.ready = performance.now()
        if (!m.box && document.querySelector('#search')) m.box = performance.now()
        // (the letter's result: fewer rows than all of them, said by the count)
        if (m.typed && !m.answered && /^\d+ items$/.test(document.querySelector('#count')?.textContent ?? '') && document.querySelector('#count').textContent !== '500 items') m.answered = performance.now()
      }
      document.addEventListener('DOMContentLoaded', () => (seen(), new MutationObserver(seen).observe(document.documentElement, { childList: true, subtree: true, characterData: true })))
    })
    await page.goto(servers[name].url + '/', { waitUntil: 'commit' })
    // the letter, as soon as there is a box to type it in (the rows too: a box over an empty list has nothing to filter)
    await page.waitForFunction(() => window.__m?.box > 0 && window.__m?.ready > 0, null, { timeout: 120_000 })
    await page.evaluate(() => (window.__m.typed = performance.now()))
    await page.locator('#search').pressSequentially('q')
    const answered = await page.waitForFunction(() => window.__m.answered > 0, null, { timeout: 15_000 }).then(() => true, () => false)
    await page.waitForTimeout(600)
    const m = await page.evaluate(() => ({ ...window.__m, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0 }))
    for (const k of ['fcp', 'lcp', 'ready', 'blocked', 'box']) samples[name][k].push(m[k])
    if (answered) samples[name].answered.push(m.answered)
    else samples[name].lost++
    for (const k of ['html', 'js', 'total', 'requests']) samples[name][k].push(sent[k])
    await context.close()
  }
for (const name of names) {
  const s = samples[name]
  out[name] = { ...Object.fromEntries(['fcp', 'lcp', 'ready', 'blocked', 'box', 'html', 'js', 'total', 'requests'].map((k) => [k, stats(s[k], 0)])), answered: s.answered.length ? stats(s.answered, 0) : null, lost: s.lost }
  console.log(name.padEnd(12), ['fcp', 'lcp', 'ready', 'blocked'].map((k) => `${k} ${out[name][k].median}`).join('  '), ` typed→answered ${out[name].answered?.median ?? '—'}${s.lost ? ` (lost ${s.lost}/${RUNS})` : ''}`, ` html ${(out[name].html.median / 1000).toFixed(1)} kB  js ${(out[name].js.median / 1000).toFixed(1)} kB  all ${(out[name].total.median / 1000).toFixed(1)} kB in ${out[name].requests.median}`)
  await servers[name].close()
}
await browser.close()
writeFileSync(join(here, 'results/rendered.json'), JSON.stringify({ runs: RUNS, protocol: 'HTTP/2', cpu: '4x slowdown', network: 'slow 4G: 1.6 Mbit/s, 150 ms', unit: 'ms and bytes as sent', apps: out }, null, 2) + '\n')
