// SSR at scale (Phase 7b): the scale app (`node generate.js --ssr`) rendered on the server, in
// server and island modes. Results → results/<label>-ssr.json ($schema/version), a table on stdout.
//   node measure-ssr.js [--label phase-7b] [--runs 3] [--requests 300] [--modes server,island] [--only render]
// --only render: the server render and seeds only (no memory, no Chrome).
//
// - server render per route (in process, after warm-up): p50/p95 of request → whole response;
// - seeds (the qat/state the browser parses before resuming) of the largest routes, and the
//   QX-RESUME-LARGE-SEED warnings the server printed;
// - in Chrome (1× and 4× CPU): resume of the largest route (the first pass ends: `__qatr`), with and
//   without `resume: ['.search']`, the time until nothing is left `aria-busy`, and the time to the
//   first interactive element (the search input works: its binding echoes);
// - memory per request on the node adapter (its own process) under 100 concurrent requests.
import { execFileSync, fork, spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const app = join(here, 'app')
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 3))
const REQUESTS = Number(arg('--requests', 300))
const MODES = arg('--modes', 'server,island').split(',')
const label = arg('--label', 'latest')
const ONLY = arg('--only', '')
const q = (a, p) => {
  const s = [...a].sort((x, y) => x - y)
  return s[Math.min(s.length - 1, Math.floor(p * s.length))]
}
const r1 = (x) => Math.round(x * 10) / 10
const median = (a) => q(a, 0.5)
if (!existsSync(join(app, 'src/pages/big.qx'))) throw new Error('run `node generate.js --ssr` first')

const out = { $schema: 'https://qat.dev/schemas/benchmark-result.v1.json', version: 1, benchmark: 'scale-ssr', label, ...(ONLY ? { only: ONLY } : {}), date: new Date().toISOString().slice(0, 10), node: process.version, modes: {} }

/** a deterministic spread of the 1,000 routes */
const routes = Array.from({ length: REQUESTS }, (_, i) => '/p' + ((i * 7919) % 1000))

for (const mode of MODES) {
  console.log(`\n== ${mode}: qatjs compress (QAT_MODE=${mode})`)
  execFileSync(process.execPath, [qat, 'compress', app], { env: { ...process.env, QAT_MODE: mode }, stdio: ['ignore', 'ignore', 'inherit'] })
  const res = (out.modes[mode] = {})

  // ---------------------------------------------------------------- server render, seeds
  {
    const warnings = []
    const warn = console.warn
    console.warn = (...a) => (String(a[0]).includes('QX-RESUME-LARGE-SEED') ? warnings.push(String(a[0])) : warn(...a))
    process.env.QAT_MODE = mode
    const { handler } = await import(pathToFileURL(join(app, 'dist/server/entry.mjs')).href + '?' + mode)
    const time = async (path) => {
      const t = performance.now()
      const r = await handler(new Request('http://localhost' + path))
      const html = await r.text()
      return [performance.now() - t, html, r.status]
    }
    const [cold] = await time('/p1')
    for (let i = 0; i < 30; i++) await time(routes[i])
    const ms = []
    for (const p of routes) {
      const [t, , status] = await time(p)
      if (status !== 200) throw new Error(p + ' ' + status)
      ms.push(t)
    }
    const seed = {}
    const big = {}
    for (const p of ['/p500', '/r/p500', '/big', '/big/fixed', '/big/async']) {
      const t = []
      let html = ''
      for (let i = 0; i < 20; i++) {
        const [x, h] = await time(p)
        t.push(x)
        html = h
      }
      const state = /<script type="qat\/state" id="qat-state">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
      seed[p] = { stateBytes: Buffer.byteLength(state), htmlBytes: Buffer.byteLength(html), streamedBytes: [...html.matchAll(/<script type="qat\/data"[^>]*>([\s\S]*?)<\/script>/g)].reduce((n, m) => n + Buffer.byteLength(m[1]), 0) }
      big[p] = { p50: r1(median(t)), p95: r1(q(t, 0.95)) }
    }
    console.warn = warn
    res.render = { typical: { routes: REQUESTS, p50: r1(q(ms, 0.5)), p95: r1(q(ms, 0.95)), max: r1(Math.max(...ms)), cold: r1(cold) }, largest: big }
    res.seeds = seed
    res.warnings = warnings
    console.log('render (ms):', JSON.stringify(res.render))
    console.log('seeds (bytes):', JSON.stringify(seed))
    for (const w of warnings) console.log(w)
  }
  if (ONLY === 'render') continue

  // ---------------------------------------------------------------- memory per request (node adapter)
  {
    const child = fork(join(here, 'ssr-server.mjs'), [join(app, 'dist/server/entry.mjs'), '5481'], { execArgv: ['--expose-gc'], env: { ...process.env, QAT_MODE: mode }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
    const ask = (m) => new Promise((r) => (child.once('message', r), child.send(m)))
    await new Promise((r) => child.once('message', r)) // listening
    for (let i = 0; i < 50; i++) await (await fetch('http://localhost:5481' + routes[i])).text()
    const rounds = []
    for (let k = 0; k < 5; k++) {
      await ask('start')
      const t = performance.now()
      await Promise.all(routes.slice(k * 100, k * 100 + 100).map(async (p) => (await fetch('http://localhost:5481' + p)).text()))
      const wall = performance.now() - t
      const m = await ask('stop')
      rounds.push({ ...m, wall: Math.round(wall) })
    }
    child.kill()
    const per = rounds.map((r) => (r.peakHeap - r.baseHeap) / 100)
    res.memory = { concurrent: 100, perRequestKB: Math.round(median(per) / 1024), peakHeapMB: r1(Math.max(...rounds.map((r) => r.peakHeap)) / 2 ** 20), baseHeapMB: r1(median(rounds.map((r) => r.baseHeap)) / 2 ** 20), peakRssMB: r1(Math.max(...rounds.map((r) => r.peakRss)) / 2 ** 20), wallMs100: median(rounds.map((r) => r.wall)) }
    console.log('memory:', JSON.stringify(res.memory))
  }

  // ---------------------------------------------------------------- resume in Chrome
  {
    const prev = spawn(process.execPath, [qat, 'preview', app, '--port', '5480'], { env: { ...process.env, QAT_MODE: mode }, stdio: ['ignore', 'pipe', 'inherit'] })
    await new Promise((r) => prev.stdout.on('data', (d) => /localhost/.test(String(d)) && r()))
    const browser = await chromium.launch({ channel: 'chrome' })
    res.resume = {}
    for (const rate of [1, 4]) {
      for (const p of ['/p500', '/r/p500', '/big', '/big/fixed', '/r/big/fixed', '/big/async']) {
        const runs = []
        for (let i = 0; i < RUNS; i++) {
          const page = await browser.newPage()
          const cdp = await page.context().newCDPSession(page)
          await cdp.send('Emulation.setCPUThrottlingRate', { rate })
          await page.addInitScript(() => {
            let v
            Object.defineProperty(globalThis, '__qatr', { configurable: true, get: () => v, set: (x) => ((v = x), (globalThis.__resumed = performance.now())) })
            new MutationObserver(() => {
              if (globalThis.__resumed && !globalThis.__idle && !document.querySelector('[aria-busy]')) globalThis.__idle = performance.now()
            }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-busy'] })
          })
          await page.goto('http://localhost:5480' + p)
          await page.waitForFunction(() => globalThis.__resumed, null, { timeout: 120_000 })
          // the first interactive element: the search input's binding reacts
          const tInput = await page.evaluate(async () => {
            const input = document.querySelector('.search')
            const t = performance.now()
            input.value = 'k'
            input.dispatchEvent(new Event('input', { bubbles: true }))
            return t
          })
          await page.waitForFunction(() => globalThis.__idle || !document.querySelector('[aria-busy]'), null, { timeout: 120_000 })
          const m = await page.evaluate((tInput) => {
            const main = performance.getEntriesByName('qat:main')[0]?.startTime ?? 0
            const nav = performance.getEntriesByType('navigation')[0]
            return { firstPass: globalThis.__resumed - main, allResumed: (globalThis.__idle ?? globalThis.__resumed) - main, mainAt: main, domContentLoaded: nav.domContentLoadedEventEnd, input: tInput - main }
          }, tInput)
          runs.push(m)
          await page.close()
        }
        const key = `${p} @${rate}x`
        res.resume[key] = { firstPass: r1(median(runs.map((r) => r.firstPass))), allResumed: r1(median(runs.map((r) => r.allResumed))), mainAt: r1(median(runs.map((r) => r.mainAt))), runs: runs.length }
        console.log('resume', key, JSON.stringify(res.resume[key]))
      }
    }
    await browser.close()
    prev.kill()
  }
}

mkdirSync(join(here, 'results'), { recursive: true })
writeFileSync(join(here, 'results', `${label}-ssr.json`), JSON.stringify(out, null, 2) + '\n')
console.log(`\n→ results/${label}-ssr.json`)
