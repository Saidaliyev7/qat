// 10b B3's gate (D288, option B: stores only): the scale app with a store holding 50 pages' data
// (50 × 400 rows, filled by an action, as a load would), a page showing a summary of it, then idle:
//   heap    — the data's share of the JS heap (after a GC: the heap after --idle seconds without a
//             read, default 300 — the spec's 5 min — less the heap before the fill), the store
//             `cold: true` against the same store without it: ≥ 60 % lower;
//   restore — the first read after it went cold while the browser still has the value (the WeakRef,
//             the in-memory index): ≤ 20 ms; and from IndexedDB after a GC (reported, not gated).
// On a throttled device (CDP CPU ×4). The app is benchmarks/scale/app (`node generate.js` first),
// copied with the store and the page added, built, served. Run on an idle machine.
//   node scripts/measure/cold.mjs [--idle 300] [--after 60000] [--label x]
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '../..')
const { chromium } = createRequire(join(repo, 'benchmarks/scale/package.json'))('playwright-core')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const IDLE = Number(arg('--idle', 300))
const AFTER = Number(arg('--after', 60_000))
const label = arg('--label', 'head')
const source = join(repo, 'benchmarks/scale/app')
if (!existsSync(join(source, 'src/pages'))) throw new Error('cold.mjs: generate the app first (cd benchmarks/scale && node generate.js)')

const out = { label, idleS: IDLE, afterMs: AFTER, commit: execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() }
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

for (const [name, cold] of [
  ['cold', `cold: { after: ${AFTER} },`],
  ['plain', ''],
]) {
  const app = join(repo, `benchmarks/scale/.m10b-cold-${name}`)
  rmSync(app, { recursive: true, force: true })
  cpSync(source, app, { recursive: true, filter: (s) => !/[\\/](dist|node_modules)$/.test(s) })
  writeFileSync(
    join(app, 'src/stores/catalog.js'),
    `// 10b B3's scale row: 50 pages' data in one store${cold ? ', cold' : ''}
import { store } from '@qatjs/store'

export const catalog = store({
  name: 'catalog',
  state: { pages: [] },
  ${cold}
  actions: {
    fill(s) {
      s.pages = Array.from({ length: 50 }, (_, p) => ({ page: p, rows: Array.from({ length: 400 }, (_, i) => ({ id: p * 400 + i, name: 'item ' + p + '-' + i, price: (i * 37) % 101, tags: ['a' + (i % 7), 'b' + (i % 5)] })) }))
    },
  },
})
`,
  )
  writeFileSync(
    join(app, 'src/pages/catalog.qx'),
    `// 10b B3's scale row: the 50 pages filled, a summary shown once, then nothing reads them
import { catalog } from '../stores/catalog.js'

export default function Catalog() {
  return (
    <div>
      <button class="fill" on:click={() => catalog.fill()}>fill</button>
      <p class="count">{catalog.pages.length}</p>
      <button class="read" on:click={() => { const t0 = performance.now(); globalThis.__n = catalog.pages.length + catalog.pages[0].rows.length; globalThis.__restore = performance.now() - t0 }}>read</button>
    </div>
  )
}
`,
  )
  const routes = join(app, 'src/routes.js')
  writeFileSync(routes, readFileSync(routes, 'utf8').replace(`'/': page('./pages/p0.qx'`, `'/catalog': page('./pages/catalog.qx'),\n    '/': page('./pages/p0.qx'`))
  execFileSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'compress', app], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 })
  const dist = join(app, 'dist')
  const server = createServer((req, res) => {
    let f = join(dist, decodeURIComponent(req.url.split('?')[0]))
    if (!existsSync(f) || statSync(f).isDirectory()) f = join(dist, 'index.html')
    res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' })
    res.end(readFileSync(f))
  })
  await new Promise((r) => server.listen(0, r))
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.goto(`http://localhost:${server.address().port}/catalog`)
  await page.waitForSelector('.fill')
  const heap = async () => (await cdp.send('HeapProfiler.collectGarbage'), Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024))
  const r = { baseKB: await heap() }
  await page.click('.fill')
  await page.waitForFunction(() => document.querySelector('.count')?.textContent === '50')
  r.filledKB = await heap()
  // (idle: no read; the store goes cold after `after`, the GC may clear it)
  await sleep(Math.min(IDLE * 1000, AFTER * 1.6 + 2000))
  if (cold) {
    // the first read while the browser still has the value (no GC forced since it went cold)
    await page.click('.read')
    r.restoreInIndexMs = +(await page.evaluate(() => globalThis.__restore)).toFixed(2)
    await sleep(AFTER * 1.6 + 2000)
  }
  await sleep(Math.max(0, IDLE * 1000 - (cold ? 2 : 1) * (AFTER * 1.6 + 2000)))
  r.idleKB = await heap()
  r.dataKB = r.idleKB - r.baseKB
  if (cold) {
    // after the GC: from IndexedDB (asynchronous: until the value is back)
    const t0 = Date.now()
    await page.click('.read')
    await page.waitForFunction(() => globalThis.__n === 450, null, { timeout: 30_000, polling: 5 })
    r.restoreFromDbMs = Date.now() - t0
  }
  out[name] = r
  await ctx.close()
  server.close()
  rmSync(app, { recursive: true, force: true })
}
out.gate = {
  dataLower: +(1 - out.cold.dataKB / out.plain.dataKB).toFixed(3),
  heap: out.cold.dataKB <= out.plain.dataKB * 0.4,
  restore: out.cold.restoreInIndexMs <= 20,
}
await browser.close()
mkdirSync(join(repo, 'benchmarks/scale/results'), { recursive: true })
writeFileSync(join(repo, `benchmarks/scale/results/10b-cold-${label}.json`), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(out))
