// What the devtools cost in dev (Phase 8, the owner's request after D214): @qatjs/devtools (the
// action log, the per-await attribution) and the `--devtools` agent and drawer, against `qatjs dev`
// with none of them, on two pages:
//
//   shop    examples/shop /products/1 (a route load, a keyed load, a form field, the cart store)
//   heavy   a generated scale-app route (benchmarks/scale/generate.js --routes 20): every route
//           renders all 300 components: about 7,400 elements, 300 component instances
//
// The configurations (one `qatjs dev` without and one with `--devtools` per app):
//
//   none      qatjs dev; @qatjs/devtools answered with an empty module (an app without it)
//   package   qatjs dev as the shop runs it: @qatjs/devtools records (the action log, hot.k/hot.w)
//   closed    qatjs dev --devtools, the drawer closed (the agent wraps the platform; no panel)
//   open      qatjs dev --devtools, the drawer open (the panel and the graph loaded)
//
// What is measured, each run in a fresh browser context, configurations interleaved, medians:
//
//   load      navigation start → the page's content rendered (a MutationObserver installed before
//             any script), the load event, long-task blocking time (> 50 ms) in the first 3 s
//   loop      a real interaction loop: each event's synchronous dispatch time (capture listeners,
//             the delegated handler, the writes, the DOM updates, the logging): the mean (the
//             page's clock is coarsened to 0.1 ms, so per-event medians are quantized; the mean of
//             hundreds is not), and p95
//   micro     per call: addEventListener + removeEventListener (outside and inside an owner),
//             setTimeout + clearTimeout (outside and inside an owner), one dispatched event with
//             one listener, `await` in a user event's handler (`hot.w(hot.k(), await x)` vs a
//             plain `await`), snapshot() and report() on the shop after the loop
//   memory    the JS heap after a forced GC, after load and after the loop
//
//   node run.mjs [--runs 7] [--loop 200] [--only shop,heavy] [--label phase-8]
//
// Writes results/<label>.json (results/phase-*.json are kept in the repository). Local only: the
// dev servers listen on localhost, the browser is the local Chrome.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, totalmem } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { dev } from '@qatjs/toolchain/src/dev.js'

const here = import.meta.dirname
const repo = join(here, '../..')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 7))
const LOOP = Number(arg('--loop', 200))
const ONLY = arg('--only', 'shop,heavy').split(',')
const LABEL = arg('--label', 'local')
const CONFIGS = ['none', 'package', 'closed', 'open']

// ---------------------------------------------------------------- the apps

const app = join(here, 'app')
if (ONLY.includes('heavy') && !existsSync(join(app, 'src/routes.js'))) execFileSync(process.execPath, [join(repo, 'benchmarks/scale/generate.js'), '--routes', '20', '--components', '300', '--out', '../devtools/app'], { stdio: 'inherit' })
if (ONLY.includes('heavy')) {
  // (the generated app, with @qatjs/devtools beside it as the shop has it: a devDependency)
  const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
  pkg.devDependencies = { '@qatjs/devtools': '*' }
  writeFileSync(join(app, 'package.json'), JSON.stringify(pkg, null, 2) + '\n')
}

const PAGES = {
  shop: {
    root: join(repo, 'examples/shop'),
    url: '/products/1',
    ready: `(() => { const h = document.querySelector('.detail h1'); return !!h && h.textContent === 'Kettle' && !!document.querySelector('.category') && document.querySelector('.category').textContent === 'Kitchen' })()`,
    /** one iteration: type a quantity, add to cart */
    loop: (i) => [
      ['input', 'input.qty', String((i % 9) + 1)],
      ['click', 'button.add'],
    ],
  },
  heavy: {
    root: app,
    url: '/p0',
    ready: `!!document.querySelector('main.page h1') && document.querySelectorAll('section[data-depth]').length >= 300`,
    /** one iteration: the page's counter (10 cards re-render), a component opened or closed (its rows created or disposed), the filter typed */
    loop: (i) => [
      ['click', 'p.score button'],
      ['click', `section.c${(i * 7) % 300} > header > h3`],
      ['input', 'main.page > input', 'abcd'.slice(0, i % 5)],
    ],
  },
}

// ---------------------------------------------------------------- helpers

const median = (xs) => {
  const s = [...xs].filter((x) => x != null && !Number.isNaN(x)).sort((a, b) => a - b)
  if (!s.length) return null
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]
}
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100)
const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000)

/** installed before any script of the page: when the content is there, and the long tasks */
const OBSERVE = (ready) => `(() => {
  const G = globalThis
  G.__bench = { ready: null, long: [] }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) G.__bench.long.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true }) } catch {}
  const check = () => { if (G.__bench.ready === null && (${ready})) { G.__bench.ready = performance.now(); mo.disconnect() } }
  const mo = new MutationObserver(check)
  mo.observe(document, { childList: true, subtree: true, characterData: true })
})()`

async function heap(cdp) {
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  return usedSize
}

/** the interaction loop, in the page: each event's synchronous dispatch time */
async function loop(page, steps) {
  return page.evaluate(async (steps) => {
    const times = []
    for (const iteration of steps) {
      for (const [type, sel, value] of iteration) {
        const el = document.querySelector(sel)
        if (!el) continue
        const t0 = performance.now()
        if (type === 'input') {
          el.value = value
          el.dispatchEvent(new Event('input', { bubbles: true }))
        } else el.click()
        times.push(performance.now() - t0)
      }
      // (a task boundary between iterations: the timers the agent and the log set run, as between real events)
      await new Promise((r) => setTimeout(r, 0))
    }
    return times
  }, steps)
}

/** the micro-benchmarks, in the page (µs per call) */
async function micro(page) {
  return page.evaluate(async () => {
    const G = /** @type {any} */ (globalThis)
    const api = G.__qat_hmr_client?.dev?.qat
    const N = 20000
    const time = (fn, n = N) => {
      const t0 = performance.now()
      fn(n)
      return ((performance.now() - t0) * 1000) / n
    }
    const el = document.createElement('div')
    document.body.append(el)
    const f = () => {}
    const listener = (n) => {
      for (let i = 0; i < n; i++) el.addEventListener('x', f), el.removeEventListener('x', f)
    }
    const timer = (n) => {
      for (let i = 0; i < n; i++) clearTimeout(setTimeout(f, 100000))
    }
    const owned = (fn) => (n) => api.root((dispose) => (fn(n), dispose()))
    el.addEventListener('y', f)
    const ev = new Event('y')
    const dispatch = (n) => {
      for (let i = 0; i < n; i++) el.dispatchEvent(ev)
    }
    // warm up
    listener(2000), timer(2000), dispatch(2000)
    const out = {
      listener: time(listener),
      listenerOwned: api ? time(owned(listener)) : null,
      timer: time(timer),
      timerOwned: api ? time(owned(timer)) : null,
      dispatch: time(dispatch),
    }
    el.remove()
    // `await` inside a user event's handler: as compiled in dev (`hot.w(hot.k(), await x)`), and plain
    const { hot } = await import('/@qatjs/hmr.js')
    const A = 5000
    const run = (instrumented) =>
      new Promise((resolve) => {
        const b = document.createElement('button')
        document.body.append(b)
        b.addEventListener('click', async () => {
          const p = Promise.resolve(1)
          const t0 = performance.now()
          if (instrumented) for (let i = 0; i < A; i++) hot.w(hot.k(), await p)
          else for (let i = 0; i < A; i++) await p
          resolve(((performance.now() - t0) * 1000) / A)
          b.remove()
        })
        b.click()
      })
    await run(true), await run(false)
    const awaits = []
    for (let i = 0; i < 5; i++) awaits.push([await run(true), await run(false)])
    const m = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1]
    out.awaitInstrumented = m(awaits.map((a) => a[0]))
    out.awaitPlain = m(awaits.map((a) => a[1]))
    // @qatjs/devtools' snapshot() and report(), when it is there (ms), and the size of the log
    const dt = G.__qat_devtools_api
    if (dt?.snapshot) {
      const { report } = await import('@qatjs/devtools')
      const t0 = performance.now()
      const s = dt.snapshot()
      const t1 = performance.now()
      const r = report()
      const t2 = performance.now()
      out.snapshotMs = t1 - t0
      out.reportMs = t2 - t1
      out.reportBytes = JSON.stringify(r).length
      out.snapshotBytes = JSON.stringify(s).length
      out.logEntries = dt.actions().length
    }
    // the dev client's registration queue when nothing takes it over (an app without @qatjs/devtools)
    out.queued = Array.isArray(G.__qat_dev_reg) ? G.__qat_dev_reg.length : 0
    return out
  })
}

// ---------------------------------------------------------------- run

const env = {
  date: new Date().toISOString(),
  uptimeBefore: execFileSync('uptime', { encoding: 'utf8' }).trim(),
  loadavgBefore: loadavg().map(r2),
  cpus: `${cpus().length} × ${cpus()[0]?.model}`,
  memory: `${Math.round(totalmem() / 2 ** 30)} GB`,
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
env.chrome = browser.version()
const results = {}

for (const name of ONLY) {
  const P = PAGES[name]
  const servers = { plain: await dev({ root: P.root, port: 0, log: null }), devtools: await dev({ root: P.root, port: 0, devtools: true, log: null }) }
  // (@qatjs/devtools' URL in the import map: `none` answers it with an empty module)
  const html = await (await fetch(new URL(P.url, servers.plain.url))).text()
  const map = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1])
  const devtoolsURL = map.imports['@qatjs/devtools']
  if (!devtoolsURL) throw new Error(`${name}: @qatjs/devtools is not in the import map`)
  const rows = Object.fromEntries(CONFIGS.map((c) => [c, []]))

  async function once(config) {
    const server = config === 'closed' || config === 'open' ? servers.devtools : servers.plain
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    // (every configuration intercepts requests, so that each pays the interception's cost; only
    // `none` answers @qatjs/devtools, with an empty module)
    const stub = new URL(devtoolsURL, server.url).pathname
    await context.route((u) => config === 'none' && u.pathname === stub, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'export {}\n' }))
    await context.addInitScript(OBSERVE(P.ready))
    if (config === 'closed') await context.addInitScript(() => sessionStorage.setItem('qat:devtools', 'closed'))
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('HeapProfiler.enable')
    try {
      await page.goto(new URL(P.url, server.url).href)
      await page.waitForFunction(() => globalThis.__bench?.ready != null, null, { timeout: 60_000 })
      if (config === 'open') await page.locator('qat-devtools [data-qat-devtools] main').waitFor({ timeout: 60_000 })
      await page.waitForTimeout(3000 - 0)
      const m = await page.evaluate(() => {
        const nav = /** @type {PerformanceNavigationTiming} */ (performance.getEntriesByType('navigation')[0])
        const b = globalThis.__bench
        const panel = performance.getEntriesByType('resource').find((e) => /\/@qatjs\/devtools\/panel/.test(e.name))
        return {
          ready: b.ready,
          dcl: nav.domContentLoadedEventEnd,
          load: nav.loadEventEnd,
          blocking: b.long.filter(([s]) => s < 3000).reduce((n, [, d]) => n + Math.max(0, d - 50), 0),
          panelLoaded: panel ? panel.responseEnd : null,
          elements: document.getElementsByTagName('*').length,
          // (the dev client's registrations, queued when nothing takes them over: an app without @qatjs/devtools)
          queuedAtLoad: Array.isArray(globalThis.__qat_dev_reg) ? globalThis.__qat_dev_reg.length : 0,
        }
      })
      m.heapLoad = await heap(cdp)
      const steps = Array.from({ length: LOOP }, (_, i) => P.loop(i))
      const times = await loop(page, steps)
      m.events = times.length
      m.eventMedian = median(times)
      m.eventP95 = pct(times, 95)
      m.eventMean = times.reduce((a, b) => a + b, 0) / times.length
      m.heapLoop = await heap(cdp)
      m.queuedAfterLoop = await page.evaluate(() => (Array.isArray(globalThis.__qat_dev_reg) ? globalThis.__qat_dev_reg.length : 0))
      if (name === 'shop') Object.assign(m, await micro(page))
      return m
    } finally {
      await context.close()
    }
  }

  // a warm-up per configuration (the dev servers transform each file once), then the runs interleaved
  for (const c of CONFIGS) await once(c)
  for (let r = 0; r < RUNS; r++) for (const c of (r % 2 ? [...CONFIGS].reverse() : CONFIGS)) rows[c].push(await once(c))
  await servers.plain.close()
  await servers.devtools.close()

  const keys = [...new Set(CONFIGS.flatMap((c) => rows[c].flatMap((x) => Object.keys(x))))]
  const med = Object.fromEntries(CONFIGS.map((c) => [c, Object.fromEntries(keys.map((k) => [k, r3(median(rows[c].map((x) => x[k])))]))]))
  results[name] = { url: P.url, runs: RUNS, loopIterations: LOOP, median: med, raw: rows }
  console.log(`\n${name} ${P.url} (median of ${RUNS})`)
  console.table(Object.fromEntries(CONFIGS.map((c) => [c, Object.fromEntries(['ready', 'load', 'blocking', 'eventMean', 'eventP95', 'heapLoad', 'heapLoop', 'queuedAfterLoop'].map((k) => [k, k.startsWith('heap') ? +(med[c][k] / 2 ** 20).toFixed(2) : r2(med[c][k])]))])))
  if (name === 'shop') console.table(Object.fromEntries(CONFIGS.map((c) => [c, Object.fromEntries(['listener', 'listenerOwned', 'timer', 'timerOwned', 'dispatch', 'awaitPlain', 'awaitInstrumented', 'snapshotMs', 'reportMs', 'queued'].map((k) => [k, r3(med[c][k])]))])))
}
await browser.close()
env.uptimeAfter = execFileSync('uptime', { encoding: 'utf8' }).trim()
env.loadavgAfter = loadavg().map(r2)

const out = join(here, 'results', LABEL + '.json')
mkdirSync(join(here, 'results'), { recursive: true })
writeFileSync(out, JSON.stringify({ $comment: 'benchmarks/devtools/run.mjs: what @qatjs/devtools and the --devtools agent and drawer cost in qatjs dev. Times in ms unless named µs (micro: µs per call); heap in bytes; medians of `runs` interleaved runs.', env, results }, null, 2) + '\n')
console.log(`\n→ ${out}\n${env.uptimeBefore}\n${env.uptimeAfter}`)
