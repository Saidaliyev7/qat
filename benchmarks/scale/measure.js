// Measures the scale app (generate.js first): dev cold start, HMR on a leaf and on a shared
// component, compress, check (with and without TypeScript). Results → results/<label>.json.
//   node measure.js [--label phase-5] [--runs 5]
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const here = import.meta.dirname
const app = join(here, 'app')
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 5))
const label = arg('--label', 'latest')
/** `--only dev|hmr|build`: one section (the others are left out of the results) */
const only = arg('--only', null)
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const stats = (a) => ({ min: Math.min(...a), median: median(a), max: Math.max(...a), runs: a.length })
const out = {}

/** start `qatjs dev` in a fresh process; resolves when it serves, with the ms it reported */
function startDev(port, flags = []) {
  return new Promise((done, fail) => {
    const t0 = performance.now()
    const p = spawn(process.execPath, [qat, 'dev', app, '--port', String(port), '--no-open', ...flags], { stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''
    p.stdout.on('data', (d) => {
      text += d
      const m = /\((\d+) ms[,)]/.exec(text)
      if (m) done({ p, ready: Number(m[1]), wall: performance.now() - t0 })
    })
    p.stderr.on('data', (d) => (text += d))
    p.once('exit', (c) => fail(new Error('qatjs dev exited ' + c + '\n' + text)))
    setTimeout(() => (p.kill(), fail(new Error('qatjs dev did not report ready in 30 s\n' + text))), 30_000).unref()
  })
}
const stop = (p) => new Promise((r) => (p.once('exit', r), p.kill()))

// ---------------------------------------------------------------- dev cold start, first page
// The first page (/p500: its page, the header's 300-component subtree) in a fresh `qatjs dev`:
//   cold — no compiled components kept (`--force`: the first run on a machine, or after a clean)
//   warm — node_modules/.qat/transform from an earlier run (every later start)
// each over HTTP/1.1 and over HTTP/2 (`--https`). `ms` is navigation → the page's <h1> in the DOM as
// the page measures it; `withDriver` adds Playwright's own round trips (goto → waitFor), the Phase 5 figure.
if (!only || only === 'dev') {
  const ready = []
  const wall = []
  const firstPage = {}
  const browser = await chromium.launch({ channel: 'chrome' })
  let port = 5300
  for (const [name, flags] of [['coldHttp1', ['--force']], ['warmHttp1', []], ['coldHttp2', ['--force', '--https']], ['warmHttp2', ['--https']]]) {
    const ms = []
    const withDriver = []
    for (let i = 0; i < RUNS; i++) {
      const s = await startDev(port, flags)
      if (name === 'warmHttp1') ready.push(s.ready), wall.push(Math.round(s.wall))
      const page = await browser.newPage({ ignoreHTTPSErrors: true })
      await page.addInitScript(() => {
        new MutationObserver(() => {
          if (!globalThis.__h1 && document.querySelector('h1')?.textContent.includes('Page 500')) globalThis.__h1 = performance.now()
        }).observe(document, { subtree: true, childList: true, characterData: true })
      })
      const t0 = performance.now()
      await page.goto(`${flags.includes('--https') ? 'https' : 'http'}://localhost:${port}/p500`)
      await page.locator('h1', { hasText: 'Page 500' }).waitFor()
      withDriver.push(Math.round(performance.now() - t0))
      ms.push(Math.round(await page.evaluate(() => globalThis.__h1)))
      await page.close()
      await stop(s.p)
      port++
    }
    firstPage[name] = { ms: stats(ms), withDriver: stats(withDriver) }
  }
  await browser.close()
  out.devColdStart = { serverReadyMs: stats(ready), processToReadyMs: stats(wall), firstPage }
  console.log('dev cold start', JSON.stringify(out.devColdStart, null, 1))
}

// ---------------------------------------------------------------- HMR: a leaf and a shared component
if (!only || only === 'hmr') {
  const s = await startDev(5400)
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  await page.goto('http://localhost:5400/p500')
  await page.locator('h1', { hasText: 'Page 500' }).waitFor()
  await page.waitForLoadState('networkidle')
  // page 500 renders c202 (a leaf: no children) and c0 (the header, on every page, with a subtree)
  const swap = async (file, n) => {
    const path = join(app, 'src/components', file)
    const original = readFileSync(path, 'utf8')
    const ms = []
    try {
      for (let i = 0; i < n; i++) {
        await page.waitForTimeout(300)
        const t = Date.now()
        writeFileSync(path, original.replace('<header>', `<header data-v="${i}">`))
        await page.waitForFunction((t) => globalThis.__qat_hmr?.sent >= t, t, { timeout: 10_000 })
        ms.push((await page.evaluate(() => globalThis.__qat_hmr.applied)) - t)
      }
    } finally {
      writeFileSync(path, original)
      await page.waitForTimeout(300)
    }
    return stats(ms)
  }
  out.hmr = { leaf: await swap('c202.qx', 10), shared: await swap('c0.qx', 10) }
  console.log('hmr', out.hmr)
  await browser.close()
  await stop(s.p)
}

// ---------------------------------------------------------------- compress, check
const timed = (args) => {
  const t0 = performance.now()
  execFileSync(process.execPath, [qat, ...args], { cwd: here, stdio: 'pipe', maxBuffer: 1 << 28 })
  return Math.round(performance.now() - t0)
}
if (!only || only === 'build') out.compressMs = stats(Array.from({ length: 3 }, () => timed(['compress', app, '--out', join(here, 'app/dist')])))
if (out.compressMs) console.log('compress', out.compressMs)
const checkRun = (extra) => {
  const t0 = performance.now()
  try {
    execFileSync(process.execPath, [qat, 'check', app, ...extra], { stdio: 'pipe', maxBuffer: 1 << 28 })
  } catch (e) {
    console.log(String(e.stdout).slice(-400))
  }
  return Math.round(performance.now() - t0)
}
if (!only || only === 'build') out.checkMs = stats(Array.from({ length: 3 }, () => checkRun([])))
if (!only || only === 'build') out.checkCompilerOnlyMs = stats(Array.from({ length: 3 }, () => checkRun(['--no-types'])))
// the same check with TypeScript 7 installed in the app (the native compiler, D121)
if (!only || only === 'build') {
  const link = join(app, 'node_modules/typescript')
  mkdirSync(join(app, 'node_modules'), { recursive: true })
  rmSync(link, { force: true })
  symlinkSync(realpathSync(join(here, '../../packages/language/node_modules/typescript-7')), link, 'dir')
  try {
    out.checkTs7Ms = stats(Array.from({ length: 3 }, () => checkRun([])))
  } finally {
    rmSync(link, { force: true })
  }
}
console.log('check', out.checkMs, 'compiler only', out.checkCompilerOnlyMs, 'TypeScript 7', out.checkTs7Ms)

out.app = JSON.parse(execFileSync(process.execPath, ['-e', `const fs=require('fs'),p=require('path');let f=0,l=0;const w=d=>{for(const n of fs.readdirSync(d)){if(n==='dist'||n==='node_modules')continue;const x=p.join(d,n);if(fs.statSync(x).isDirectory())w(x);else{f++;l+=fs.readFileSync(x,'utf8').split('\\n').length}}};w(${JSON.stringify(app)});console.log(JSON.stringify({files:f,lines:l}))`], { encoding: 'utf8' }))
out.machine = { node: process.version, platform: `${process.platform} ${process.arch}` }
mkdirSync(join(here, 'results'), { recursive: true })
writeFileSync(join(here, 'results', label + '.json'), JSON.stringify(out, null, 2) + '\n')
console.log('→ results/' + label + '.json')
