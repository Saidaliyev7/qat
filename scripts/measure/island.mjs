// 10b B5's window row (D290): the admin's /orders rendered 'server' (as written) and 'island' (what
// QX-SERVER-INTERACTIVE's fix-it proposes). Island cost 783 B more JS on the first visit; its gain,
// if any, is in the browser's work. Measured here, per mode, median of --runs fresh contexts:
//   resume  — the script time of the first visit (CDP ScriptDuration, the page settled);
//   inp     — the longest interaction (Event Timing): typing in the search, a status picked, a
//             filter cleared;
//   js      — the JS a first visit loads (gzip).
// Each mode is a copy of examples/admin (same depth, its node_modules linked) built by `qatjs compress`
// and served by `qatjs preview`. Run on an idle machine (the end-of-10b window).
//   node scripts/measure/island.mjs [--runs 7] [--label x]
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const repo = resolve(import.meta.dirname, '../..')
const { chromium } = createRequire(join(repo, 'benchmarks/scale/package.json'))('playwright-core')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 7))
const label = arg('--label', 'head')
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const qat = join(repo, 'packages/toolchain/bin/qatjs.js')
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const out = { label, commit: execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() }

for (const mode of ['server', 'island']) {
  const app = join(repo, `examples/.m10b-admin-${mode}`)
  rmSync(app, { recursive: true, force: true })
  cpSync(join(repo, 'examples/admin'), app, { recursive: true, filter: (s) => !/[\\/](dist|node_modules|test-results|e2e)$/.test(s) })
  cpSync(join(repo, 'examples/admin/node_modules'), join(app, 'node_modules'), { recursive: true, verbatimSymlinks: true, filter: (s) => !/[\\/]\.qat$/.test(s) })
  const routes = join(app, 'src/routes.js')
  writeFileSync(routes, readFileSync(routes, 'utf8').replace("'/orders': page('./pages/orders.qx', { mode: 'server'", `'/orders': page('./pages/orders.qx', { mode: '${mode}'`))
  execFileSync(process.execPath, [qat, 'compress', app], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 })
  const server = spawn(process.execPath, [qat, 'preview', app, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const base = await new Promise((done) => server.stdout.on('data', (d) => { const m = /http:\/\/localhost:\d+/.exec(String(d)); if (m) done(m[0]) }))
  const resume = []
  const inp = []
  let js = 0
  for (let run = 0; run < RUNS; run++) {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Performance.enable')
    let bytes = 0
    page.on('response', async (r) => {
      const body = /\.m?js(\?|$)/.test(r.url()) ? await r.body().catch(() => null) : null
      if (body) bytes += gzipSync(body).length
    })
    await page.addInitScript(() => {
      ;(globalThis).__events = []
      new PerformanceObserver((l) => (globalThis).__events.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'event', durationThreshold: 16, buffered: true })
    })
    await page.goto(base + '/orders', { waitUntil: 'networkidle' })
    await page.waitForTimeout(300)
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
    resume.push(m.ScriptDuration * 1000)
    await page.getByRole('searchbox', { name: 'Search orders' }).pressSequentially('ra', { delay: 50 })
    await page.getByRole('combobox', { name: 'Status' }).click()
    await page.getByRole('option', { name: 'Delivered' }).click()
    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await page.waitForTimeout(300)
    inp.push(Math.max(0, ...(await page.evaluate(() => (globalThis).__events))))
    if (run === 0) js = bytes
    await ctx.close()
  }
  server.kill()
  rmSync(app, { recursive: true, force: true })
  out[mode] = { resumeMs: +median(resume).toFixed(1), inpMs: median(inp), js, resumeRuns: resume.map((x) => +x.toFixed(1)), inpRuns: inp }
}
await browser.close()
mkdirSync(join(repo, 'benchmarks/scale/results'), { recursive: true })
writeFileSync(join(repo, `benchmarks/scale/results/10b-island-${label}.json`), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(out))
