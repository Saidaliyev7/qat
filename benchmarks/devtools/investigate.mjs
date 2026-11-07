// The owner's three questions after D217, on the heavy page (benchmarks/devtools/app, /p0):
//
//   heap      what `package` mode (@qatjs/devtools recording) adds to the heap after load: two heap
//             snapshots (none, package), aggregated by node type and constructor/closure name,
//             diffed; then the heap after 0/200/400/800 loop iterations in one page (stable or not)
//   blocking  what @qatjs/devtools runs at startup: a CPU profile from navigation to ready + 1 s
//             (none, package), self time by script and the devtools' top functions
//   owned     the `--devtools` agent's cost per owned listener/timer, by owner depth (1, 10, 50,
//             200 nested roots) and by how many resources are open (0, 5,000)
//
//   node investigate.mjs [--only heap,blocking,owned] [--label phase-8-quiet-investigate]
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { dev } from '@qatjs/toolchain/src/dev.js'

const here = import.meta.dirname
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const ONLY = arg('--only', 'heap,blocking,owned').split(',')
const LABEL = arg('--label', 'investigate')
const app = join(here, 'app')
const READY = `!!document.querySelector('main.page h1') && document.querySelectorAll('section[data-depth]').length >= 300`
const STEP = (i) => [
  ['click', 'p.score button'],
  ['click', `section.c${(i * 7) % 300} > header > h3`],
  ['input', 'main.page > input', 'abcd'.slice(0, i % 5)],
]

const out = { env: { uptimeBefore: execFileSync('uptime', { encoding: 'utf8' }).trim(), loadavgBefore: loadavg() } }
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const servers = { plain: await dev({ root: app, port: 0, log: null }), devtools: await dev({ root: app, port: 0, devtools: true, log: null }) }
const html = await (await fetch(new URL('/p0', servers.plain.url))).text()
const devtoolsURL = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]).imports['@qatjs/devtools']

async function open(config, before) {
  const server = config === 'closed' ? servers.devtools : servers.plain
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const stub = new URL(devtoolsURL, server.url).pathname
  await context.route((u) => config === 'none' && u.pathname === stub, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'export {}\n' }))
  if (config === 'closed') await context.addInitScript(() => sessionStorage.setItem('qat:devtools', 'closed'))
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  if (before) await before(cdp)
  await page.goto(new URL('/p0', server.url).href)
  await page.waitForFunction(READY, null, { timeout: 60_000, polling: 10 })
  return { context, page, cdp }
}
const gc = async (cdp) => {
  await cdp.send('HeapProfiler.collectGarbage')
  await cdp.send('HeapProfiler.collectGarbage')
  return (await cdp.send('Runtime.getHeapUsage')).usedSize
}
const loop = (page, from, n) =>
  page.evaluate(
    async (steps) => {
      for (const it of steps) {
        for (const [type, sel, value] of it) {
          const el = document.querySelector(sel)
          if (!el) continue
          if (type === 'input') (el.value = value), el.dispatchEvent(new Event('input', { bubbles: true }))
          else el.click()
        }
        await new Promise((r) => setTimeout(r, 0))
      }
    },
    Array.from({ length: n }, (_, i) => STEP(from + i)),
  )

// ---------------------------------------------------------------- heap

/** a heap snapshot's self sizes by `type:name`, and its total */
async function snapshot(cdp) {
  await gc(cdp)
  let json = ''
  const on = (e) => (json += e.chunk)
  cdp.on('HeapProfiler.addHeapSnapshotChunk', on)
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  cdp.off('HeapProfiler.addHeapSnapshotChunk', on)
  const s = JSON.parse(json)
  const f = s.snapshot.meta.node_fields
  const types = s.snapshot.meta.node_types[0]
  const [T, N, S] = ['type', 'name', 'self_size'].map((k) => f.indexOf(k))
  const by = new Map()
  let total = 0
  for (let i = 0; i < s.nodes.length; i += f.length) {
    const type = types[s.nodes[i + T]]
    let name = s.strings[s.nodes[i + N]]
    // (strings and numbers by type only; code by type; objects and closures by name)
    if (/^(string|concatenated string|sliced string|number|code|hidden)$/.test(type)) name = ''
    if (name.length > 60) name = name.slice(0, 60) + '…'
    const k = `${type}:${name}`
    const size = s.nodes[i + S]
    total += size
    const e = by.get(k) ?? { size: 0, count: 0 }
    e.size += size
    e.count++
    by.set(k, e)
  }
  return { by, total }
}

if (ONLY.includes('heap')) {
  const snaps = {}
  for (const c of ['none', 'package']) {
    const { context, cdp } = await open(c, (cdp) => cdp.send('HeapProfiler.enable'))
    await new Promise((r) => setTimeout(r, 3000))
    snaps[c] = await snapshot(cdp)
    await context.close()
  }
  const keys = new Set([...snaps.none.by.keys(), ...snaps.package.by.keys()])
  const diff = [...keys]
    .map((k) => {
      const a = snaps.none.by.get(k) ?? { size: 0, count: 0 }
      const b = snaps.package.by.get(k) ?? { size: 0, count: 0 }
      return { key: k, bytes: b.size - a.size, count: b.count - a.count }
    })
    .sort((x, y) => y.bytes - x.bytes)
  out.heap = { totalNone: snaps.none.total, totalPackage: snaps.package.total, added: snaps.package.total - snaps.none.total, top: diff.slice(0, 30) }
  console.log(`\nheap snapshot, after load: none ${(snaps.none.total / 2 ** 20).toFixed(2)} MB, package ${(snaps.package.total / 2 ** 20).toFixed(2)} MB (+${((snaps.package.total - snaps.none.total) / 2 ** 20).toFixed(2)} MB)`)
  console.table(diff.slice(0, 30).map((d) => ({ key: d.key, kB: +(d.bytes / 1024).toFixed(1), count: d.count })))

  // stable or not: the heap after 0, 200, 400, 800 iterations in one page
  out.heapLoops = {}
  for (const c of ['none', 'package']) {
    const { context, page, cdp } = await open(c, (cdp) => cdp.send('HeapProfiler.enable'))
    await new Promise((r) => setTimeout(r, 3000))
    const row = { 0: await gc(cdp) }
    let done = 0
    for (const n of [200, 400, 800]) {
      await loop(page, done, n - done)
      done = n
      row[n] = await gc(cdp)
    }
    if (c === 'package') row.log = await page.evaluate(() => ({ entries: globalThis.__qat_devtools_api?.actions().length }))
    out.heapLoops[c] = row
    await context.close()
  }
  console.log('\nheap (MB) after N loop iterations, one page')
  console.table(Object.fromEntries(Object.entries(out.heapLoops).map(([c, r]) => [c, Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? +(v / 2 ** 20).toFixed(2) : JSON.stringify(v)]))])))
}

// ---------------------------------------------------------------- blocking

if (ONLY.includes('blocking')) {
  out.blocking = {}
  for (const c of ['none', 'package']) {
    const runs = []
    for (let r = 0; r < 3; r++) {
      const { context, page, cdp } = await open(c, async (cdp) => {
        await cdp.send('Profiler.enable')
        await cdp.send('Profiler.setSamplingInterval', { interval: 100 })
        await cdp.send('Profiler.start')
      })
      await page.waitForTimeout(1000)
      const { profile } = await cdp.send('Profiler.stop')
      // self time per node from the samples
      const dt = new Map()
      for (let i = 0; i < profile.samples.length; i++) dt.set(profile.samples[i], (dt.get(profile.samples[i]) ?? 0) + (profile.timeDeltas[i] ?? 0))
      const byScript = new Map()
      const byFn = new Map()
      for (const n of profile.nodes) {
        const t = (dt.get(n.id) ?? 0) / 1000
        if (!t) continue
        const url = n.callFrame.url.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '') || `(${n.callFrame.functionName || 'native'})`
        const script = /devtools/.test(url) ? url : /\/@qatjs\/hmr|hmr\.js/.test(url) ? 'dev client (hmr)' : /node_modules|\/@modules\//.test(url) ? 'packages' : /\/src\//.test(url) ? 'app' : url.startsWith('(') ? url : 'other'
        byScript.set(script, (byScript.get(script) ?? 0) + t)
        if (/devtools|hmr/.test(url)) {
          const k = `${n.callFrame.functionName || '(anonymous)'} ${url.split('/').pop()}:${n.callFrame.lineNumber + 1}`
          byFn.set(k, (byFn.get(k) ?? 0) + t)
        }
      }
      runs.push({ byScript: Object.fromEntries(byScript), byFn: Object.fromEntries(byFn) })
      await context.close()
    }
    const med = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1]
    const keys = (k) => [...new Set(runs.flatMap((r) => Object.keys(r[k])))]
    out.blocking[c] = {
      byScript: Object.fromEntries(keys('byScript').map((k) => [k, +med(runs.map((r) => r.byScript[k] ?? 0)).toFixed(2)]).sort((a, b) => b[1] - a[1])),
      topDevtools: Object.fromEntries(keys('byFn').map((k) => [k, +med(runs.map((r) => r.byFn[k] ?? 0)).toFixed(2)]).sort((a, b) => b[1] - a[1]).slice(0, 15)),
    }
    console.log(`\nstartup CPU self time (ms, median of 3), ${c}`)
    console.table(out.blocking[c].byScript)
    console.table(out.blocking[c].topDevtools)
  }
}

// ---------------------------------------------------------------- owned

if (ONLY.includes('owned')) {
  out.owned = {}
  for (const c of ['package', 'closed']) {
    const { context, page } = await open(c)
    out.owned[c] = await page.evaluate(() => {
      const api = globalThis.__qat_hmr_client.dev.qat
      const N = 20000
      const el = document.createElement('div')
      document.body.append(el)
      const f = () => {}
      const listener = (n) => {
        for (let i = 0; i < n; i++) el.addEventListener('x', f), el.removeEventListener('x', f)
      }
      const timer = (n) => {
        for (let i = 0; i < n; i++) clearTimeout(setTimeout(f, 100000))
      }
      /** fn run inside `depth` nested roots, µs per call */
      const at = (depth, fn) => {
        let us = 0
        const go = (d) =>
          api.root((dispose) => {
            if (d > 1) go(d - 1)
            else {
              fn(2000)
              const t0 = performance.now()
              fn(N)
              us = ((performance.now() - t0) * 1000) / N
            }
            dispose()
          })
        go(depth)
        return us
      }
      const row = {}
      for (const d of [1, 10, 50, 200]) row[`listener depth ${d}`] = at(d, listener)
      for (const d of [1, 10, 50, 200]) row[`timer depth ${d}`] = at(d, timer)
      // 5,000 resources left open under one owner, then the same calls
      api.root((dispose) => {
        for (let i = 0; i < 5000; i++) setTimeout(f, 1e9)
        row['listener, 5,000 open'] = at(1, listener)
        row['timer, 5,000 open'] = at(1, timer)
        dispose()
      })
      el.remove()
      return row
    })
    await context.close()
  }
  console.log('\nµs per add+remove (listener) or set+clear (timer), inside nested owners')
  console.table(out.owned)
}

await servers.plain.close()
await servers.devtools.close()
await browser.close()
out.env.uptimeAfter = execFileSync('uptime', { encoding: 'utf8' }).trim()
const file = join(here, 'results', LABEL + '.json')
writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
console.log(`\n→ ${file}\n${out.env.uptimeBefore}\n${out.env.uptimeAfter}`)
