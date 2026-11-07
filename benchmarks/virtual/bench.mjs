// Phase 11a A1's benchmark (D293): 100k rows, the same page shell (shell.css, a filter, a one-row
// change, a 600 px scroller of 32 px rows) — Qat's virtual() (qat/src/app.qx, delta-mode filter,
// recycled pool) against React 19 + TanStack Virtual 3.14.21 (react/app.jsx, useMemo filter,
// memoized rows). Installed Chrome, CPU ×4. Per page, median of --runs fresh contexts:
//   first      — script time until the page is ready (CDP ScriptDuration)
//   scroll     — a real wheel gesture, 120 × 48 px: fps, the frame's work (script + style + layout)
//                and its script alone, bytes allocated per frame (sampling heap profiler)
//   change     — one row's price changed: script time until the next frame
//   keystroke  — one character typed into the filter: script time until the next frame
//   jump       — keyboard jump to row 50,000 (scroll into view, then focus): script time
//   memory     — the JS heap after a GC, after --scroll-seconds of scrolling (default 60)
//   ssr        — the first window rendered on a server: HTML bytes (gzip), and the time to it (TTFB)
// Gate (spec §6.7): Qat ≤ TanStack on every row, better on recycling (scroll), SSR and keystroke.
// Run on an idle machine (deferrable: Phase 14's measurement day).
// Pages: qat (qat-plain/: the data as React has it), qat-delta (qat/: a deep store filtered in delta
// mode), tanstack (react/).
//   node benchmarks/virtual/bench.mjs [--runs 5] [--scroll-seconds 60] [--label x]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const here = import.meta.dirname
const repo = join(here, '../..')
const require = createRequire(join(here, 'package.json'))
const { chromium } = require('playwright-core')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 5))
const SCROLL_S = Number(arg('--scroll-seconds', 60))
const label = arg('--label', 'head')
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const out = { label, commit: execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(), tanstack: '@tanstack/react-virtual 3.14.21', react: '19.2.0', runs: RUNS }

// ---- the two builds
// (qat-plain: the data as React has it — a shallow list, a plain filter; qat: a deep store filtered in
// delta mode, point (5): what a one-row change under a filter costs)
for (const app of ['qat', 'qat-plain']) execFileSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'compress', join(here, app)], { stdio: ['ignore', 'pipe', 'pipe'] })
const reactDist = join(here, 'react/dist')
rmSync(reactDist, { recursive: true, force: true })
await build({ entryPoints: [join(here, 'react/main.jsx')], bundle: true, minify: true, format: 'esm', outfile: join(reactDist, 'main.js'), jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })
writeFileSync(join(reactDist, 'index.html'), '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>virtual — React + TanStack</title><link rel="stylesheet" href="/shell.css"></head><body><div id="app"></div><script type="module" src="/main.js"></script></body></html>')

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }
const serve = (dir) =>
  new Promise((ok) => {
    const s = createServer((req, res) => {
      const path = decodeURIComponent(req.url.split('?')[0])
      let f = path === '/shell.css' ? join(here, 'shell.css') : join(dir, path)
      if (!existsSync(f) || statSync(f).isDirectory()) f = join(dir, 'index.html')
      res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' })
      res.end(readFileSync(f))
    }).listen(0, () => ok(s))
  })

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
async function page(url) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } })
  const p = await ctx.newPage()
  const cdp = await ctx.newCDPSession(p)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await cdp.send('Performance.enable')
  const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value * 1000
  await p.goto(url)
  await p.waitForFunction(() => globalThis.__ready && document.querySelectorAll('.row').length > 10)
  const frames = (n = 2) => p.evaluate((n) => new Promise((ok) => { const f = () => (n-- ? requestAnimationFrame(f) : ok()); f() }), n)
  /** script time of an action, until `n` frames after it */
  const timed = async (act) => {
    await frames()
    const a = await script()
    await act()
    await frames()
    return +((await script()) - a).toFixed(2)
  }
  return { ctx, p, cdp, script, frames, timed }
}

/** one run of every browser row on a page */
async function rows(url) {
  const t = await page(url)
  const r = { first: +(await t.script()).toFixed(1) }
  // scroll: a real wheel gesture (CDP synthesizeScrollGesture: the browser scrolls, nothing reads
  // scrollTop) of 120 × 48 px — fps from a frame counter in the page, the frame's work (script, style
  // and layout) and the script alone per frame, the bytes allocated per frame (sampling heap profiler)
  await t.cdp.send('HeapProfiler.enable')
  await t.cdp.send('HeapProfiler.collectGarbage')
  await t.cdp.send('HeapProfiler.startSampling', { samplingInterval: 256 })
  const work = async () => Object.fromEntries((await t.cdp.send('Performance.getMetrics')).metrics.filter((m) => /^(ScriptDuration|LayoutDuration|RecalcStyleDuration)$/.test(m.name)).map((m) => [m.name, m.value * 1000]))
  await t.p.evaluate(() => {
    const g = globalThis
    g.__frames = 0
    g.__run = true
    const f = () => (g.__frames++, g.__run && requestAnimationFrame(f))
    requestAnimationFrame(f)
  })
  const w0 = await work()
  const t0 = Date.now()
  await t.cdp.send('Input.synthesizeScrollGesture', { x: 400, y: 400, yDistance: -48 * 120, speed: 48 * 60, gestureSourceType: 'mouse', preventFling: true })
  const ms = Date.now() - t0
  const n = await t.p.evaluate(() => ((globalThis.__run = false), globalThis.__frames))
  const w1 = await work()
  const prof = (await t.cdp.send('HeapProfiler.stopSampling')).profile
  const total = (x) => x.selfSize + x.children.reduce((a, c) => a + total(c), 0)
  r.fps = +((n / ms) * 1000).toFixed(1)
  r.scriptPerFrame = +((w1.ScriptDuration - w0.ScriptDuration) / n).toFixed(3)
  r.workPerFrame = +((w1.ScriptDuration + w1.LayoutDuration + w1.RecalcStyleDuration - w0.ScriptDuration - w0.LayoutDuration - w0.RecalcStyleDuration) / n).toFixed(3)
  r.bytesPerFrame = Math.round(total(prof.head) / n)
  r.change = await t.timed(() => t.p.click('.bump'))
  r.keystroke = await t.timed(() => t.p.type('.filter', '9'))
  await t.p.fill('.filter', '')
  await t.frames()
  r.jump = await t.timed(() => t.p.evaluate(() => globalThis.__jump(50_000)))
  await t.ctx.close()
  return r
}

/** the heap after scrolling for SCROLL_S seconds */
async function memory(url) {
  const t = await page(url)
  await t.p.evaluate(
    (ms) =>
      new Promise((ok) => {
        const el = document.querySelector('.scroller')
        const end = performance.now() + ms
        let dir = 1
        const step = () => {
          el.scrollTop += 48 * dir
          if (el.scrollTop <= 0 || el.scrollTop + 600 >= el.scrollHeight) dir = -dir
          performance.now() < end ? requestAnimationFrame(step) : ok()
        }
        requestAnimationFrame(step)
      }),
    SCROLL_S * 1000,
  )
  await t.cdp.send('HeapProfiler.collectGarbage')
  const kb = Math.round((await t.cdp.send('Runtime.getHeapUsage')).usedSize / 1024)
  await t.ctx.close()
  return kb
}

for (const [name, dir] of [
  ['qat', join(here, 'qat-plain/dist')],
  ['qat-delta', join(here, 'qat/dist')],
  ['tanstack', reactDist],
]) {
  const server = await serve(dir)
  const url = `http://localhost:${server.address().port}/`
  const runs = []
  for (let i = 0; i < RUNS; i++) runs.push(await rows(url))
  const m = Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((x) => x[k]))]))
  m.memoryKB = await memory(url)
  out[name] = m
  server.close()
}
await browser.close()

// ---- SSR: the first window on a server — HTML bytes (gzip) and the time to it
{
  const tmp = join(here, '.ssr')
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })
  const { compile } = await import(pathToFileURL(require.resolve('@qatjs/compiler')).href)
  const qx = compile(readFileSync(join(here, 'qat-plain/src/app.qx'), 'utf8'), { filename: join(here, 'qat-plain/src/app.qx'), resume: 'later' })
  writeFileSync(join(tmp, 'app.mjs'), qx.code.replace("'@qatjs/ui/virtual'", JSON.stringify(pathToFileURL(join(tmp, 'virtual.mjs')).href)))
  await build({ entryPoints: [join(repo, 'packages/ui/components/virtual/virtual.ts')], outfile: join(tmp, 'virtual.mjs'), format: 'esm', bundle: false, logLevel: 'warning' })
  await import(pathToFileURL(require.resolve('@qatjs/server/styles')).href)
  const server = await import(pathToFileURL(require.resolve('@qatjs/server')).href)
  const app = (await import(pathToFileURL(join(tmp, 'app.mjs')).href)).default
  const template = '<!doctype html><html><head><title>t</title></head><body><div id="app"></div></body></html>'
  const handler = server.createHandler({ app, template, mode: 'server' })
  await build({ entryPoints: [join(here, 'react/ssr.jsx')], bundle: true, platform: 'node', packages: 'external', format: 'esm', outfile: join(tmp, 'react.mjs'), jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })
  const { render } = await import(pathToFileURL(join(tmp, 'react.mjs')).href)
  const ttfb = []
  const rt = []
  let qatHtml = ''
  let reactHtml = ''
  for (let i = 0; i < RUNS + 1; i++) {
    let t0 = performance.now()
    const res = await handler(new Request('http://localhost/'))
    const reader = res.body.getReader()
    const head = await reader.read()
    if (i) ttfb.push(performance.now() - t0)
    let rest = new TextDecoder().decode(head.value)
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      rest += new TextDecoder().decode(value)
    }
    qatHtml = rest
    t0 = performance.now()
    // (as a React SSR page ships it: the same document, its markup in it, its module script)
    reactHtml = template.replace('<div id="app"></div>', `<div id="app">${render()}</div><script type="module" src="/main.js"></script>`)
    if (i) rt.push(performance.now() - t0)
  }
  out.qat.ssrKB = +(gzipSync(qatHtml).length / 1024).toFixed(1)
  out.qat.ssrTtfbMs = +median(ttfb).toFixed(1)
  out.qat.ssrRows = (qatHtml.match(/class="row"/g) ?? []).length
  out.tanstack.ssrKB = +(gzipSync(reactHtml).length / 1024).toFixed(1)
  out.tanstack.ssrTtfbMs = +median(rt).toFixed(1)
  out.tanstack.ssrRows = (reactHtml.match(/class="row"/g) ?? []).length
  rmSync(tmp, { recursive: true, force: true })
}

// ---- the gate: ≤ on every row (fps: ≥), better on scroll, SSR and keystroke (qat: the same data as
// React's); point (5): a one-row change under a filter in delta mode
const lower = ['first', 'scriptPerFrame', 'workPerFrame', 'bytesPerFrame', 'change', 'keystroke', 'jump', 'memoryKB', 'ssrKB', 'ssrTtfbMs']
out.gate = Object.fromEntries([...lower.map((k) => [k, out.qat[k] <= out.tanstack[k]]), ['fps', out.qat.fps >= out.tanstack.fps * 0.98], ['ssrRows', out.qat.ssrRows > 0 && out.qat.ssrRows >= out.tanstack.ssrRows], ['deltaChange', out['qat-delta'].change <= out.tanstack.change]])
mkdirSync(join(repo, 'benchmarks/virtual/results'), { recursive: true })
writeFileSync(join(repo, `benchmarks/virtual/results/${label}.json`), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(out, null, 2))

