// Head-to-head harness modelled on krausest/js-framework-benchmark (keyed):
// same operations, warmups and CPU throttling. Each sample is a fresh page. Timing is measured
// in-page as script + style + layout of the click (forced synchronous layout), which excludes
// paint (identical DOM for every framework). Memory is JS heap after a forced GC (CDP).
//
//   node bench.js [--runs 15] [--only qat,solid] [--ops 01,07,22] [--op-runs 03:30] [--strict: exit 1 if over budget]
import { serve } from './serve.js'
import { writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]?.startsWith('--') ? true : all[i + 1]]] : a), []),
)
const RUNS = Number(args.runs || 15)
const FRAMEWORKS = (args.only || 'qat,solid').split(',')
const ONLY_OPS = args.ops ? args.ops.split(',') : null // e.g. --ops 01,07,22
// per-row run counts, e.g. --op-runs 03:30 (the partial-update row is noisy: collect more and report the spread)
const OP_RUNS = Object.fromEntries((args['op-runs'] || '').split(',').filter(Boolean).map((x) => x.split(':')).map(([k, v]) => [k, Number(v)]))
// the memory rows' samples (default 5; Phase 14's measurement day takes 45 of every row)
const MEM_RUNS = Number(args['mem-runs'] || 5)

const { server, base } = serve()

const click = (sel) => `document.querySelector(${JSON.stringify(sel)}).click()`
const row = (n, col) => `tbody>tr:nth-of-type(${n})>td:nth-of-type(${col})>a`
const OPS = [
  { id: '01_run1k', name: 'create rows', cpu: 1, warm: [], warmCycles: 5, warmOps: ['#run', '#clear'], op: '#run' },
  { id: '02_replace1k', name: 'replace all rows', cpu: 1, warmCycles: 5, warmOps: ['#run'], op: '#run' },
  { id: '03_update10th1k', name: 'partial update', cpu: 4, setup: ['#run'], warmCycles: 3, warmOps: ['#update'], op: '#update' },
  { id: '04_select1k', name: 'select row', cpu: 4, setup: ['#run'], warmCycles: 5, warmOps: (i) => [row(i + 5, 2)], op: row(2, 2) },
  { id: '05_swap1k', name: 'swap rows', cpu: 4, setup: ['#run'], warmCycles: 5, warmOps: ['#swaprows'], op: '#swaprows' },
  { id: '06_remove-one-1k', name: 'remove row', cpu: 2, setup: ['#run'], warmCycles: 5, warmOps: (i) => [row(10 - i, 3)], op: row(4, 3) },
  { id: '07_create10k', name: 'create many rows', cpu: 1, warmCycles: 5, warmOps: ['#run', '#clear'], op: '#runlots' },
  { id: '08_create1k-after1k_x2', name: 'append rows to large table', cpu: 1, setup: ['#run'], warmCycles: 5, warmOps: ['#add', '#clear', '#run'], op: '#add' },
  { id: '09_clear1k_x8', name: 'clear rows', cpu: 4, warmCycles: 5, warmOps: ['#run', '#clear'], setupAfter: ['#run'], op: '#clear' },
]

const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), headless: true, args: ['--js-flags=--expose-gc'] })

async function fresh(fw) {
  const page = await browser.newPage()
  await page.goto(`${base}/${fw}/`)
  await page.waitForSelector('#run')
  const cdp = await page.context().newCDPSession(page)
  return { page, cdp }
}

async function measure(fw, op) {
  const { page, cdp } = await fresh(fw)
  for (const s of op.setup || []) await page.evaluate(click(s))
  for (let i = 0; i < op.warmCycles; i++) {
    const ops = typeof op.warmOps === 'function' ? op.warmOps(i) : op.warmOps
    for (const s of ops) await page.evaluate(click(s))
  }
  for (const s of op.setupAfter || []) await page.evaluate(click(s))
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20))))
  await page.evaluate(() => window.gc && window.gc())
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: op.cpu })
  const ms = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    const t0 = performance.now()
    el.click()
    document.body.offsetHeight // force style + layout
    return performance.now() - t0
  }, op.op)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  // sanity check: the operation did something visible
  const rows = await page.evaluate(() => document.querySelectorAll('tbody>tr').length)
  await page.close()
  return { ms, rows }
}

async function memory(fw, ops) {
  const { page, cdp } = await fresh(fw)
  for (const s of ops) await page.evaluate(click(s))
  await cdp.send('HeapProfiler.enable')
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage')
  const { usedSize } = await cdp.send('Runtime.getHeapUsage')
  await page.close()
  return usedSize / 1024 / 1024
}

const median = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)))

const results = {}
const runsOf = (op) => Object.entries(OP_RUNS).find(([k]) => op.id.startsWith(k))?.[1] ?? RUNS
/** one row measured: `runs` samples a framework, the frameworks in turn */
async function time(op, runs) {
  const samples = Object.fromEntries(FRAMEWORKS.map((f) => [f, []]))
  const rowCounts = {}
  for (let r = 0; r < runs; r++)
    for (const fw of r % 2 ? [...FRAMEWORKS].reverse() : FRAMEWORKS) {
      const { ms, rows } = await measure(fw, op)
      samples[fw].push(ms)
      rowCounts[fw] = rows
    }
  const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.round(p * (a.length - 1)))]
  return Object.fromEntries(
    FRAMEWORKS.map((f) => [
      f,
      { runs, median: median(samples[f]), mean: mean(samples[f]), sd: sd(samples[f]), spread: [0, 0.25, 0.5, 0.75, 1].map((p) => q(samples[f], p)), rows: rowCounts[f], samples: samples[f] },
    ]),
  )
}
for (const op of OPS.filter((o) => !ONLY_OPS || ONLY_OPS.some((p) => o.id.startsWith(p)))) {
  const runs = runsOf(op)
  results[op.id] = await time(op, runs)
  const rowCounts = Object.fromEntries(FRAMEWORKS.map((f) => [f, results[op.id][f].rows]))
  // the spread for rows run more often, and always for select (sub-millisecond, noisy: owner, 2026-10-19)
  if (runs !== RUNS || op.id.startsWith('04'))
    for (const f of FRAMEWORKS) console.log(`   ${op.id} ${f}: ${runs} runs, min/p25/median/p75/max = ${results[op.id][f].spread.map((x) => x.toFixed(2)).join(' / ')} ms`)
  console.log(
    op.id.padEnd(26),
    FRAMEWORKS.map((f) => `${f} ${results[op.id][f].median.toFixed(2)}ms ±${results[op.id][f].sd.toFixed(2)} (${rowCounts[f]} rows)`).join('   '),
  )
}

const MEM = [
  { id: '21_ready-memory', ops: [] },
  { id: '22_run-memory', ops: ['#run'] },
  { id: '25_run-clear-memory', ops: ['#run', '#clear', '#run', '#clear', '#run', '#clear', '#run', '#clear', '#run', '#clear'] },
]
for (const m of MEM.filter((o) => !ONLY_OPS || ONLY_OPS.some((p) => o.id.startsWith(p)))) {
  const samples = Object.fromEntries(FRAMEWORKS.map((f) => [f, []]))
  for (let r = 0; r < MEM_RUNS; r++) for (const fw of FRAMEWORKS) samples[fw].push(await memory(fw, m.ops))
  results[m.id] = Object.fromEntries(FRAMEWORKS.map((f) => [f, { runs: MEM_RUNS, median: median(samples[f]), unit: 'MB', samples: samples[f] }]))
  console.log(m.id.padEnd(26), FRAMEWORKS.map((f) => `${f} ${results[m.id][f].median.toFixed(3)}MB`).join('   '))
}

let over = 0
if (FRAMEWORKS.includes('solid'))
  for (const fw of FRAMEWORKS.filter((f) => f !== 'solid')) {
    console.log(`\n${fw} / solid (median; < 1.05 is within budget for time, < 1.10 for memory)`)
    for (const [id, r] of Object.entries(results)) {
      let ratio = r[fw].median / r.solid.median
      const limit = id.includes('memory') ? 1.1 : 1.05
      const op = OPS.find((o) => o.id === id)
      // A time row over its budget is measured once more, with twice the samples, and that second
      // measurement decides: on a shared runner one row in twelve is a few percent over by chance
      // (the nightly run was red every night for it), and a slower Qat is over both times. Both
      // ratios are printed and kept.
      if (ratio > limit && op && 'strict' in args) {
        const again = await time(op, runsOf(op) * 2)
        const second = again[fw].median / again.solid.median
        console.log(id.padEnd(26), ratio.toFixed(3), `over, measured again (${runsOf(op) * 2} runs): ${second.toFixed(3)}`)
        r.first = { ratio, [fw]: r[fw], solid: r.solid }
        Object.assign(r, again)
        ratio = second
      }
      ;(r.ratio ||= {})[fw] = ratio
      ratio <= limit || over++
      console.log(id.padEnd(26), ratio.toFixed(3), ratio <= limit ? 'ok' : 'OVER')
    }
  }
mkdirSync('results', { recursive: true })
writeFileSync(`results/${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, JSON.stringify({ runs: RUNS, chrome: browser.version(), results }, null, 2))
await browser.close()
server.close()
if ('strict' in args && over) {
  console.error(`${over} row(s) over budget`)
  process.exit(1)
}
