// Phase 14 C's Lighthouse gate: examples/everything's entry route ≥ 95 in all four categories, light
// and dark, as scripts/templates/lighthouse.mjs measures the templates (the local Chrome, Lighthouse's
// default mobile profile, simulated throttling). The app is served as its e2e suite serves it
// (e2e/serve.mjs: the three remotes, the shell built in QAT_MODE's mode, the notes); server mode by
// default. A measurement-day step (scripts/measure/gates.mjs): an idle machine, the owner's rule.
//
//   node scripts/measure/lighthouse-everything.mjs [--mode server|client|island] [--out file.json]
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const repo = join(import.meta.dirname, '../..')
const app = join(repo, 'examples/everything')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const mode = arg('--mode', 'server')
const out = arg('--out', join(repo, 'benchmarks/gates/lighthouse-everything.json'))
const docs = createRequire(join(repo, 'examples/docs/package.json'))
const { chromium } = docs('@playwright/test')
const lighthouse = (await import(docs.resolve('lighthouse'))).default
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
const MIN = 95
const SCHEMES = ['light', 'dark']
const METRICS = { 'first-contentful-paint': 'FCP', 'largest-contentful-paint': 'LCP', 'total-blocking-time': 'TBT', 'cumulative-layout-shift': 'CLS', 'speed-index': 'SI' }
const ROUTE = '/'

const freePort = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)) }) })

// (the suite's servers, on the ports e2e/ports.js picks — this process's environment, which they inherit)
const { port } = await import(pathToFileURL(join(app, 'e2e/ports.js')).href)
const servers = spawn(process.execPath, [join(app, 'e2e/serve.mjs')], { cwd: app, env: { ...process.env, QAT_MODE: mode }, stdio: 'ignore' })
const url = `http://localhost:${port.shell}`
for (let i = 0; i < 1200 && !(await fetch(url + '/').then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 200))

const pages = []
let env = {}
try {
  for (const scheme of SCHEMES) {
    const debug = await freePort()
    const browser = await chromium.launch({ channel: 'chrome', args: [`--remote-debugging-port=${debug}`, `--blink-settings=preferredColorScheme=${scheme === 'dark' ? 0 : 1}`, '--disable-features=LocalNetworkAccessChecks'] })
    try {
      const { lhr } = await lighthouse(url + ROUTE, { port: debug, output: 'json', logLevel: 'error', onlyCategories: CATEGORIES })
      const scores = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round((lhr.categories[c].score ?? 0) * 100)]))
      const metrics = Object.fromEntries(Object.entries(METRICS).map(([id, name]) => [name, lhr.audits[id]?.displayValue ?? null]))
      const misses = CATEGORIES.flatMap((c) => lhr.categories[c].auditRefs.filter((a) => a.weight > 0 && (lhr.audits[a.id].score ?? 1) < 1).map((a) => `${c}: ${a.id} (${lhr.audits[a.id].score})`))
      pages.push({ route: ROUTE, mode, scheme, ...scores, metrics, misses })
      console.log(`everything ${ROUTE} ${mode} ${scheme.padEnd(5)} ${CATEGORIES.map((c) => `${c} ${scores[c]}`).join('  ')}  ${Object.entries(metrics).map(([k, v]) => `${k} ${v}`).join(', ')}${misses.length ? '\n    ' + misses.join('\n    ') : ''}`)
      env = { lighthouse: lhr.lighthouseVersion, chrome: /Chrome\/[\d.]+/.exec(lhr.environment?.hostUserAgent ?? '')?.[0] ?? null }
    } finally {
      await browser.close()
    }
  }
} finally {
  servers.kill('SIGTERM')
}
const low = pages.filter((p) => CATEGORIES.some((c) => p[c] < MIN))
writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), ...env, profile: 'Lighthouse default: mobile (Moto G Power emulation), simulated throttling (150 ms RTT, 1.6 Mbps, 4× CPU)', served: `e2e/serve.mjs (QAT_MODE=${mode}), localhost`, minimum: MIN, pages, pass: !low.length }, null, 2) + '\n')
console.log(low.length ? `lighthouse: ${low.length} run(s) under ${MIN}` : `lighthouse: both runs ≥ ${MIN} in all four categories`)
process.exit(low.length ? 1 : 0)
