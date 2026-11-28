// Phase 10a's scale-app rows (D282), for one checkout of the repository (`--tree`, default this one),
// so that the same app, built by an older toolchain, gives the "before" numbers:
//   select — a 10k-row table (src/pages/table.qx, written here): the script time of one row
//            selection (median of 20 batches of 50) (`class:sel={sel === r.id}`: per row an effect before (c), a selector after);
//   create — /p500, the header's 300-component subtree: script duration and JS heap after a GC;
//   plan   — `qatjs compress` cold (--no-cache) and warm: what (f)'s plan costs a build.
// The app is HEAD's generated scale app (benchmarks/scale/app: `node generate.js` first), copied into
// the tree's benchmarks/scale/ (its packages resolve the imports), built there, served, measured.
//   node scripts/measure/scale.mjs [--tree <checkout>] [--label x] [--runs 7] [--only select|create|plan]
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, resolve } from 'node:path'

const repo = resolve(import.meta.dirname, '../..')
// (playwright-core is benchmarks/scale's dependency, as its measure.js uses it)
const { chromium } = createRequire(join(repo, 'benchmarks/scale/package.json'))('playwright-core')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const tree = resolve(arg('--tree', repo))
const label = arg('--label', 'head')
const RUNS = Number(arg('--runs', 7))
const only = arg('--only', null)
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const source = join(repo, 'benchmarks/scale/app')
if (!existsSync(join(source, 'src/pages'))) throw new Error('scale.mjs: generate the app first (cd benchmarks/scale && node generate.js)')

// the app, in the tree (its node_modules: benchmarks/scale's)
const app = join(tree, 'benchmarks/scale/.m10a-app')
rmSync(app, { recursive: true, force: true })
cpSync(source, app, { recursive: true, filter: (s) => !/[\\/](dist|node_modules)$/.test(s) })
writeFileSync(
  join(app, 'src/pages/table.qx'),
  `// 10a (c)'s scale row: a 10k-row table, the selection written as it reads
export default function Table() {
  let rows = shallow(Array.from({ length: 10000 }, (_, i) => ({ id: i, label: 'row ' + i })))
  let sel = state(-1)
  return (
    <table class="t10k">
      <tbody>
        {for (const r of rows)}
          <tr key={r.id} class:sel={sel === r.id} on:click={() => (sel = r.id)}>
            <td>{r.id}</td>
            <td>{r.label}</td>
          </tr>
        {/for}
      </tbody>
    </table>
  )
}
`,
)
const routes = join(app, 'src/routes.js')
writeFileSync(routes, readFileSync(routes, 'utf8').replace(`'/': page('./pages/p0.qx'`, `'/table': page('./pages/table.qx'),\n    '/': page('./pages/p0.qx'`))
const qat = join(tree, 'packages/toolchain/bin/qatjs.js')
const out = { tree, label, commit: execFileSync('git', ['-C', tree, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() }

/** one compress; the ms of the process */
const compress = (flags = []) => {
  const t0 = performance.now()
  execFileSync(process.execPath, [qat, 'compress', app, ...flags], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] })
  return Math.round(performance.now() - t0)
}

if (!only || only === 'plan') {
  const cold = []
  const warm = []
  for (let i = 0; i < Math.max(3, RUNS >> 1); i++) cold.push(compress(['--no-cache'])), warm.push(compress())
  out.compress = { cold: median(cold), warm: median(warm), coldRuns: cold, warmRuns: warm }
} else compress()

// serve dist/ (a page's path: index.html)
const dist = join(app, 'dist')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const server = createServer((req, res) => {
  let f = join(dist, decodeURIComponent(req.url.split('?')[0]))
  if (!existsSync(f) || statSync(f).isDirectory()) f = join(dist, 'index.html')
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' })
  res.end(readFileSync(f))
})
await new Promise((r) => server.listen(0, r))
const base = `http://localhost:${server.address().port}`
// (installed Chrome, as benchmarks/scale's measure.js and the js-framework-benchmark use)
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })

if (!only || only === 'select') {
  const page = await browser.newPage()
  await page.goto(base + '/table')
  await page.waitForFunction(() => document.querySelectorAll('.t10k tr').length === 10000, null, { timeout: 60_000 })
  // (warm up; then batches of 50 selections, each a click whose update runs synchronously: the
  // per-selection time is a batch's over 50 — one O(1) selection is below the timer's resolution)
  const times = await page.evaluate(async () => {
    const rows = document.querySelectorAll('.t10k tr')
    let k = 0
    const batch = (n) => {
      const t0 = performance.now()
      for (let i = 0; i < n; i++) rows[(k++ * 7919 + 13) % 10000].click()
      return (performance.now() - t0) / n
    }
    batch(50)
    const out = []
    for (let i = 0; i < 20; i++) out.push(batch(50))
    return out
  })
  out.select = { msPerSelection: +median(times).toFixed(4), min: +Math.min(...times).toFixed(4), max: +Math.max(...times).toFixed(4), batches: times.length }
  await page.close()
}

if (!only || only === 'create') {
  const script = []
  const heap = []
  for (let i = 0; i < RUNS; i++) {
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Performance.enable')
    await page.goto(base + '/p500')
    await page.waitForFunction(() => document.querySelectorAll('section').length >= 300, null, { timeout: 60_000 })
    await cdp.send('HeapProfiler.collectGarbage')
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]))
    script.push(m.ScriptDuration * 1000)
    heap.push(m.JSHeapUsedSize / 1024)
    await ctx.close()
  }
  out.create = { scriptMs: +median(script).toFixed(1), heapKB: Math.round(median(heap)), scriptRuns: script.map((x) => +x.toFixed(1)), heapRuns: heap.map(Math.round) }
}

await browser.close()
server.close()
rmSync(app, { recursive: true, force: true })
mkdirSync(join(repo, 'benchmarks/scale/results'), { recursive: true })
writeFileSync(join(repo, `benchmarks/scale/results/10a-${label}.json`), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify(out))
