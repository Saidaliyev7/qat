// A first visit to the catalog on a slow phone: Chrome with the CPU slowed 4× and the network a
// slow 4G (Lighthouse's), an empty cache each time. When the first content is painted (FCP), when
// the largest is (LCP), when the 500 rows are there (ready), and how long the main thread was
// blocked on the way (the part of each task past 50 ms, summed).
//   node measure/load.mjs [runs]   →   results/load.json
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SLOW_4G, chrome, here, names, serve, stats } from './lib.mjs'

const RUNS = Number(process.argv[2] ?? 9)
const out = {}
const browser = await chrome()
// (the implementations in turn within each round, so that what the machine does meanwhile falls on all alike)
const servers = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await serve(n)])))
const samples = Object.fromEntries(names.map((n) => [n, { fcp: [], lcp: [], ready: [], blocked: [] }]))
for (let run = 0; run < RUNS; run++)
  for (const name of names) {
    const context = await browser.newContext()
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await page.addInitScript(() => {
      const m = (window.__m = { lcp: 0, blocked: 0, ready: 0 })
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.lcp = e.startTime))).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (m.blocked += Math.max(0, e.duration - 50)))).observe({ type: 'longtask', buffered: true })
      const seen = () => document.querySelectorAll('.row').length === 500 && ((m.ready = performance.now()), true)
      const o = new MutationObserver(() => seen() && o.disconnect())
      document.addEventListener('DOMContentLoaded', () => seen() || o.observe(document.body, { childList: true, subtree: true }))
    })
    await page.goto(servers[name].url + '/', { waitUntil: 'commit' })
    await page.waitForFunction(() => window.__m?.ready > 0, null, { timeout: 120_000 })
    await page.waitForTimeout(600)
    const m = await page.evaluate(() => ({ ...window.__m, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0 }))
    for (const k of ['fcp', 'lcp', 'ready', 'blocked']) samples[name][k].push(m[k])
    await context.close()
  }
for (const name of names) {
  out[name] = Object.fromEntries(Object.entries(samples[name]).map(([k, xs]) => [k, stats(xs, 0)]))
  console.log(name.padEnd(8), Object.entries(out[name]).map(([k, s]) => `${k} ${s.median} (${s.min}–${s.max})`).join('  '))
  await servers[name].close()
}
await browser.close()
writeFileSync(join(here, 'results/load.json'), JSON.stringify({ runs: RUNS, cpu: '4x slowdown', network: 'slow 4G: 1.6 Mbit/s, 150 ms', unit: 'ms', apps: out }, null, 2) + '\n')
