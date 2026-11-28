// island vs server /p500: per-sample time, and the GC that overlaps each sample
import { execFileSync } from 'node:child_process'
import { PerformanceObserver, performance } from 'node:perf_hooks'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const scale = new URL('..', import.meta.url).pathname.replace(/\/$/, ''), app = join(scale, 'app'), qat = join(scale, '../../packages/toolchain/bin/qatjs.js')
const mode = process.argv[2], N = 200
execFileSync(process.execPath, [qat, 'compress', app], { env: { ...process.env, QAT_MODE: mode }, stdio: 'ignore' })
process.env.QAT_MODE = mode
const { handler } = await import(pathToFileURL(join(app, 'dist/server/entry.mjs')).href + '?' + mode)
const gcs = []
new PerformanceObserver((l) => { for (const e of l.getEntries()) gcs.push({ s: e.startTime, d: e.duration, kind: e.detail?.kind }) }).observe({ entryTypes: ['gc'] })
const time = async (p) => { const t = performance.now(); const r = await handler(new Request('http://localhost' + p)); await r.text(); return [t, performance.now()] }
for (let i = 0; i < 30; i++) await time('/p' + i * 31)
const s = []
for (let i = 0; i < N; i++) s.push(await time('/p500'))
await new Promise((r) => setTimeout(r, 50))
const KIND = { 1: 'scavenge', 2: 'mark-compact', 4: 'incremental', 8: 'weak' }
const rows = s.map(([a, b]) => { const g = gcs.filter((x) => x.s < b && x.s + x.d > a); return { ms: b - a, gc: g.reduce((n, x) => n + x.d, 0), kinds: [...new Set(g.map((x) => KIND[x.kind] ?? x.kind))].join('+') } })
const sorted = [...rows].sort((a, b) => a.ms - b.ms), q = (p) => sorted[Math.floor(p * (N - 1))].ms
console.log(mode, 'p50', q(0.5).toFixed(1), 'p95', q(0.95).toFixed(1), 'max', sorted.at(-1).ms.toFixed(1), 'heap MB', (process.memoryUsage().heapUsed / 2 ** 20).toFixed(0))
console.log('slowest 8:', sorted.slice(-8).map((r) => `${r.ms.toFixed(1)}ms gc ${r.gc.toFixed(1)} ${r.kinds}`).join(' | '))
const slow = rows.filter((r) => r.ms > q(0.5) * 1.8)
console.log(`samples > 1.8×p50: ${slow.length}; with a mark-compact: ${slow.filter((r) => /mark/.test(r.kinds)).length}; their time minus GC, median: ${(slow.map((r) => r.ms - r.gc).sort((a, b) => a - b)[slow.length >> 1] ?? 0).toFixed(1)} ms`)
console.log('all GC during samples:', Object.entries(gcs.reduce((o, x) => ((o[KIND[x.kind] ?? x.kind] = (o[KIND[x.kind] ?? x.kind] ?? 0) + 1), o), {})).map(([k, v]) => k + ' ' + v).join(', '))
