// Lighthouse on every page of the prerendered site, locally (D116): `qatjs preview` of dist/, the
// local Chrome through Playwright, Lighthouse's default profile — mobile (Moto G Power), simulated
// throttling (slow 4G, 4× CPU) — all four categories, in the light and the dark color scheme.
// Writes results/lighthouse.json and fails when a page scores under 95 in any of them.
//
//   node lighthouse.mjs                 (prerenders first when dist/ is not prerendered)
//   node lighthouse.mjs /router /play   only these routes (results/ is not written)
//   QAT_LH_SCHEMES=light                one scheme; QAT_LH_DETAILS=1 prints what costs points
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import lighthouse from 'lighthouse'
import { fileOf, prerender, routes, startPreview } from './prerender.mjs'

const here = import.meta.dirname
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
const MIN = 95
const SCHEMES = (process.env.QAT_LH_SCHEMES ?? 'light,dark').split(',')
const METRICS = { 'first-contentful-paint': 'FCP', 'largest-contentful-paint': 'LCP', 'total-blocking-time': 'TBT', 'cumulative-layout-shift': 'CLS', 'speed-index': 'SI' }

const freePort = () =>
  new Promise((r) => {
    const s = createServer().listen(0, () => {
      const { port } = /** @type {any} */ (s.address())
      s.close(() => r(port))
    })
  })

export async function run(only = []) {
  const list = only.length ? only : routes()
  if (!list.every((r) => existsSync(fileOf(r))) || !existsSync(join(here, 'dist/404.html'))) await prerender()
  const server = await startPreview()
  const pages = []
  const env = {}
  try {
    // (Chrome's preferredColorScheme: 0 dark, 1 light)
    for (const scheme of SCHEMES) {
      const port = await freePort()
      const browser = await chromium.launch({ channel: 'chrome', args: [`--remote-debugging-port=${port}`, `--blink-settings=preferredColorScheme=${scheme === 'dark' ? 0 : 1}`] })
      try {
        for (const route of list) {
          const { lhr } = await lighthouse(server.url + route, { port, output: 'json', logLevel: 'error', onlyCategories: CATEGORIES })
          const scores = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round((lhr.categories[c].score ?? 0) * 100)]))
          const metrics = Object.fromEntries(Object.entries(METRICS).map(([id, name]) => [name, lhr.audits[id]?.displayValue ?? null]))
          // what costs points: audits that count and did not pass
          const misses = CATEGORIES.flatMap((c) => lhr.categories[c].auditRefs.filter((a) => a.weight > 0 && (lhr.audits[a.id].score ?? 1) < 1).map((a) => `${c}: ${a.id} (${lhr.audits[a.id].score})`))
          pages.push({ route, scheme, ...scores, metrics, misses })
          console.log(`${route.padEnd(16)} ${scheme.padEnd(5)} ${CATEGORIES.map((c) => `${c} ${scores[c]}`).join('  ')}  ${Object.entries(metrics).map(([k, v]) => `${k} ${v}`).join(', ')}${misses.length ? '\n    ' + misses.join('\n    ') : ''}`)
          if (process.env.QAT_LH_DETAILS)
            for (const m of misses) for (const it of lhr.audits[m.split(': ')[1].split(' ')[0]].details?.items ?? []) console.log('     ', JSON.stringify(it.node?.snippet ?? it).slice(0, 300), it.node?.explanation?.slice(0, 200) ?? '')
          env.lighthouse = lhr.lighthouseVersion
          env.userAgent = lhr.environment?.hostUserAgent
        }
      } finally {
        await browser.close()
      }
    }
  } finally {
    await server.close()
  }
  const low = pages.filter((p) => CATEGORIES.some((c) => p[c] < MIN))
  const report = {
    date: new Date().toISOString(),
    lighthouse: env.lighthouse,
    chrome: /Chrome\/[\d.]+/.exec(env.userAgent ?? '')?.[0] ?? null,
    profile: 'Lighthouse default: mobile (Moto G Power emulation), simulated throttling (150 ms RTT, 1.6 Mbps, 4× CPU)',
    served: 'qatjs preview of the prerendered dist/ (gzip), localhost',
    minimum: MIN,
    schemes: SCHEMES,
    pages: pages.map(({ route, scheme, metrics, misses, ...s }) => ({ route, scheme, ...Object.fromEntries(CATEGORIES.map((c) => [c, s[c]])), metrics, misses })),
    pass: low.length === 0,
  }
  if (!only.length) {
    mkdirSync(join(here, 'results'), { recursive: true })
    writeFileSync(join(here, 'results/lighthouse.json'), JSON.stringify(report, null, 2) + '\n')
  }
  console.log(low.length ? `lighthouse: ${low.length} run(s) under ${MIN}: ${low.map((p) => `${p.route} (${p.scheme})`).join(', ')}` : `lighthouse: all ${list.length} pages × ${SCHEMES.length} color schemes ≥ ${MIN} in all four categories`)
  return report
}

if (process.argv[1] === import.meta.filename) {
  const report = await run(process.argv.slice(2))
  if (!report.pass) process.exitCode = 1
}
