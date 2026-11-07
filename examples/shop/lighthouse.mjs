// Lighthouse on the server-rendered shop (Phase 7a DoD: ≥ 98 on throttled mobile), locally, the way
// examples/docs/lighthouse.mjs does it: `qatjs compress` with every route rendered on the server
// (QAT_MODE, default 'server'), `qatjs preview` of it, the local Chrome through Playwright,
// Lighthouse's default profile — mobile (Moto G Power), simulated throttling (slow 4G, 4× CPU) —
// all four categories. Writes results/lighthouse.json; fails under 98.
//
//   node lighthouse.mjs [/route …]      QAT_MODE=static|island to measure another mode
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import lighthouse from 'lighthouse'
import { compress } from '@qatjs/toolchain/src/compress.js'

const here = import.meta.dirname
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
const MIN = 98
const METRICS = { 'first-contentful-paint': 'FCP', 'largest-contentful-paint': 'LCP', 'total-blocking-time': 'TBT', 'cumulative-layout-shift': 'CLS', 'speed-index': 'SI' }
const freePort = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = /** @type {any} */ (s.address()); s.close(() => r(port)) }) })

process.env.QAT_MODE ??= 'server'
const routes = process.argv.slice(2).length ? process.argv.slice(2) : ['/']
await compress({ root: here, log: null })
const { preview } = await import('@qatjs/toolchain/src/preview.js')
const server = await preview({ root: here, port: await freePort(), log: null })
const port = await freePort()
const browser = await chromium.launch({ channel: 'chrome', args: [`--remote-debugging-port=${port}`] })
const pages = []
let version
try {
  for (const route of routes) {
    const { lhr } = await lighthouse(server.url + route, { port, output: 'json', logLevel: 'error', onlyCategories: CATEGORIES })
    version = lhr.lighthouseVersion
    const scores = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round((lhr.categories[c].score ?? 0) * 100)]))
    const metrics = Object.fromEntries(Object.entries(METRICS).map(([id, name]) => [name, lhr.audits[id]?.displayValue ?? null]))
    const misses = CATEGORIES.flatMap((c) => lhr.categories[c].auditRefs.filter((a) => a.weight > 0 && (lhr.audits[a.id].score ?? 1) < 1).map((a) => `${c}: ${a.id} (${lhr.audits[a.id].score})`))
    pages.push({ route, mode: process.env.QAT_MODE, ...scores, metrics, misses })
    if (process.env.QAT_LH_DETAILS) for (const m of misses) for (const it of lhr.audits[m.split(': ')[1].split(' ')[0]].details?.items ?? []) console.log('     ', JSON.stringify(it.node?.snippet ?? it).slice(0, 300))
    console.log(`${route.padEnd(12)} ${CATEGORIES.map((c) => `${c} ${scores[c]}`).join('  ')}  ${Object.entries(metrics).map(([k, v]) => `${k} ${v}`).join(', ')}${misses.length ? '\n    ' + misses.join('\n    ') : ''}`)
  }
} finally {
  await browser.close()
  await server.close()
}
const low = pages.filter((p) => CATEGORIES.some((c) => p[c] < MIN))
mkdirSync(join(here, 'results'), { recursive: true })
writeFileSync(
  join(here, 'results/lighthouse.json'),
  JSON.stringify({ date: new Date().toISOString(), lighthouse: version, profile: 'Lighthouse default: mobile (Moto G Power emulation), simulated throttling (150 ms RTT, 1.6 Mbps, 4× CPU)', served: `qatjs preview of the ${process.env.QAT_MODE}-rendered build, localhost`, minimum: MIN, pages, pass: !low.length }, null, 2) + '\n',
)
console.log(low.length ? `lighthouse: under ${MIN}: ${low.map((p) => p.route).join(', ')}` : `lighthouse: ${pages.length} page(s) ≥ ${MIN} in all four categories`)
process.exit(low.length ? 1 : 0)
