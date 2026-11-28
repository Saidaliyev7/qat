// 10b B6's gate rows on the scale app (D291): a 10k-row report, its total a derived chain
// (filter → map → reduce(sum)), in delta mode (`{ incremental: true }`) and as written:
//   change — the script time of one price change (a click; median of 20 batches of 50): ≤ 0.1 ms,
//            beside the chain as written;
//   first  — the first computation of the total, timed in the page: delta mode within 10 % of the
//            untouched derived (median of --runs page loads);
//   build  — the computation after the first, which builds the per-element graph (once);
//   heap   — the JS heap after a GC, the graph built (the spec's ≈ 2× the collection).
// The app is benchmarks/scale/app (`node generate.js` first), copied with the two pages added, built,
// served, measured in installed Chrome. Run on an idle machine (the end-of-10b window).
//   node scripts/measure/collections.mjs [--runs 7] [--label x]
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '../..')
const { chromium } = createRequire(join(repo, 'benchmarks/scale/package.json'))('playwright-core')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const RUNS = Number(arg('--runs', 7))
const label = arg('--label', 'head')
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const source = join(repo, 'benchmarks/scale/app')
if (!existsSync(join(source, 'src/pages'))) throw new Error('collections.mjs: generate the app first (cd benchmarks/scale && node generate.js)')

const app = join(repo, 'benchmarks/scale/.m10b-app')
rmSync(app, { recursive: true, force: true })
cpSync(source, app, { recursive: true, filter: (s) => !/[\\/](dist|node_modules)$/.test(s) })
const page = (options) => `// 10b B6's scale row: a 10k-row report, its total ${options ? 'in delta mode' : 'as written'}
import { sum } from '@qatjs/core/collections'

export default function Report() {
  let rows = state(Array.from({ length: 10000 }, (_, i) => ({ id: i, price: i % 97, qty: i % 5, open: i % 3 > 0 })))
  let total = derived(rows.filter((r) => r.open).map((r) => r.price * r.qty).reduce(sum, 0)${options})
  let k = 1
  const t0 = performance.now()
  const first = total
  globalThis.__first = performance.now() - t0
  return (
    <div>
      <p class="total">{total}</p>
      <p class="first">{first}</p>
      <button class="bump" on:click={() => ((k = (k * 7919 + 13) % 10000), (rows[k].price += 1))}>bump</button>
      <button class="warm" on:click={() => (rows[1].price += 1)}>warm</button>
    </div>
  )
}
`
writeFileSync(join(app, 'src/pages/report.qx'), page(', { incremental: true }'))
writeFileSync(join(app, 'src/pages/report-plain.qx'), page(''))
const routes = join(app, 'src/routes.js')
writeFileSync(routes, readFileSync(routes, 'utf8').replace(`'/': page('./pages/p0.qx'`, `'/report': page('./pages/report.qx'),\n    '/report-plain': page('./pages/report-plain.qx'),\n    '/': page('./pages/p0.qx'`))
execFileSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'compress', app], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 })

const dist = join(app, 'dist')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }
const server = createServer((req, res) => {
  let f = join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!existsSync(f) || statSync(f).isDirectory()) f = join(dist, 'index.html')
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' })
  res.end(readFileSync(f))
})
await new Promise((r) => server.listen(0, r))
const base = `http://localhost:${server.address().port}`
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })

const out = { label, commit: execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() }
for (const [name, path] of [
  ['delta', '/report'],
  ['written', '/report-plain'],
]) {
  const first = []
  const heap = []
  let change = null
  let build = null
  for (let run = 0; run < RUNS; run++) {
    const ctx = await browser.newContext()
    const p = await ctx.newPage()
    const cdp = await ctx.newCDPSession(p)
    await p.goto(base + path)
    await p.waitForSelector('.bump')
    first.push(await p.evaluate(() => globalThis.__first))
    // (the first change, of a row the chain reads: in delta mode, the computation that builds the graph)
    const b = await p.evaluate(() => {
      const t0 = performance.now()
      document.querySelector('.warm').click()
      return performance.now() - t0
    })
    if (run === 0) build = b
    await cdp.send('HeapProfiler.collectGarbage')
    heap.push((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024)
    if (run === 0) {
      const times = await p.evaluate(() => {
        const button = document.querySelector('.bump')
        const batch = (n) => {
          const t0 = performance.now()
          for (let i = 0; i < n; i++) button.click()
          return (performance.now() - t0) / n
        }
        batch(50)
        const res = []
        for (let i = 0; i < 20; i++) res.push(batch(50))
        return res
      })
      change = { ms: +median(times).toFixed(4), min: +Math.min(...times).toFixed(4), max: +Math.max(...times).toFixed(4) }
    }
    await ctx.close()
  }
  out[name] = { change, firstMs: +median(first).toFixed(3), firstRuns: first.map((x) => +x.toFixed(3)), buildMs: +build.toFixed(2), heapKB: Math.round(median(heap)) }
}
out.gate = {
  change: out.delta.change.ms <= 0.1,
  first: out.delta.firstMs <= out.written.firstMs * 1.1,
  firstRatio: +(out.delta.firstMs / out.written.firstMs).toFixed(3),
}
await browser.close()
server.close()
rmSync(app, { recursive: true, force: true })
mkdirSync(join(repo, 'benchmarks/scale/results'), { recursive: true })
writeFileSync(join(repo, `benchmarks/scale/results/10b-collections-${label}.json`), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(out))
