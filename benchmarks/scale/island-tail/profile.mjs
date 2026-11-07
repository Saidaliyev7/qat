// The island tail (Phase 9a A1): /p500 in one mode, 200 requests after 50 warm-up, the same data,
// under a CPU profile taken in process (inspector), with each request's start and end. Slow
// requests (> 30 ms) are compared with normal ones by self time per function and GC share.
//
//   node generate.js --ssr        (benchmarks/scale, once)
//   node island-tail/profile.mjs <server|island> [--out results/…]   (writes <out>.cpuprofile and <out>.json)
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const here = import.meta.dirname
const app = join(here, '../app')
const mode = process.argv[2] ?? 'island'
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const out = arg('--out', join(here, `../results/island-tail-${mode}`))
const N = Number(arg('--requests', 200))
const SLOW = Number(arg('--slow', 30))
const build = !process.argv.includes('--no-build')

const load0 = loadavg()
if (build) execFileSync(process.execPath, [join(here, '../../../packages/toolchain/bin/qatjs.js'), 'compress', app], { env: { ...process.env, QAT_MODE: mode }, stdio: 'ignore' })
process.env.QAT_MODE = mode
const { handler } = await import(pathToFileURL(join(app, 'dist/server/entry.mjs')).href + '?' + mode)
const once = async () => {
  const r = await handler(new Request('http://localhost/p500'))
  return r.text()
}
for (let i = 0; i < 50; i++) await once()

const s = new Session()
s.connect()
await s.post('Profiler.enable')
await s.post('Profiler.setSamplingInterval', { interval: 100 })
await s.post('Profiler.start')
// (the profile's clock: µs on the same monotonic base as performance.now() × 1000 + origin)
const samples = []
let html = ''
for (let i = 0; i < N; i++) {
  const t0 = performance.now()
  html = await once()
  samples.push([t0, performance.now()])
}
const { profile } = await s.post('Profiler.stop')
s.disconnect()
writeFileSync(out + '.cpuprofile', JSON.stringify(profile))

// self time per function, in slow and in normal requests, by the profile's sample timestamps
const origin = performance.timeOrigin * 1000 // µs
const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
const fn = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`
const ms = samples.map(([a, b]) => b - a)
const slow = samples.map(([, ], i) => ms[i] > SLOW)
const agg = { slow: new Map(), normal: new Map() }
const tot = { slow: 0, normal: 0 }
let t = profile.startTime
let k = 0
for (let i = 0; i < profile.samples.length; i++) {
  t += profile.timeDeltas[i]
  const at = (t - (origin - performance.timeOrigin * 1000)) / 1000 // ms on performance.now()'s base (approx.)
  void at
  const now = (t - profile.startTime) / 1000 + samples[0][0] // ms, aligned on the first request
  while (k < samples.length - 1 && now > samples[k][1]) k++
  if (now < samples[k][0] || now > samples[k][1]) continue
  const which = slow[k] ? 'slow' : 'normal'
  const name = fn(nodes.get(profile.samples[i]))
  agg[which].set(name, (agg[which].get(name) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000)
  tot[which] += (profile.timeDeltas[i] ?? 0) / 1000
}
const nSlow = slow.filter(Boolean).length
const per = (which, n) => [...agg[which]].map(([f, v]) => [f, v / Math.max(1, n)]).sort((a, b) => b[1] - a[1])
const top = (which, n) => Object.fromEntries(per(which, n).slice(0, 25).map(([f, v]) => [f, +v.toFixed(3)]))
const sorted = [...ms].sort((a, b) => a - b)
const q = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(1)
const res = {
  mode,
  requests: N,
  loadavgBefore: load0,
  loadavgAfter: loadavg(),
  p50: q(0.5),
  p95: q(0.95),
  max: q(0.999),
  slowCount: nSlow,
  slowThresholdMs: SLOW,
  htmlBytes: Buffer.byteLength(html),
  // ms of self time per request, by function
  selfPerSlowRequest: top('slow', nSlow),
  selfPerNormalRequest: top('normal', N - nSlow),
  gcShare: { slow: +((agg.slow.get('(garbage collector) :0') ?? 0) / Math.max(1e-9, tot.slow)).toFixed(3), normal: +((agg.normal.get('(garbage collector) :0') ?? 0) / Math.max(1e-9, tot.normal)).toFixed(3) },
}
writeFileSync(out + '.json', JSON.stringify(res, null, 2) + '\n')
writeFileSync(out + '.html', html)
console.log(`${mode}: p50 ${res.p50} p95 ${res.p95} max ${res.max}; slow ${nSlow}/${N}; gc share slow ${res.gcShare.slow} normal ${res.gcShare.normal}; load ${load0.map((x) => x.toFixed(2)).join(' ')}`)
console.log('top self ms per normal request:', Object.entries(res.selfPerNormalRequest).slice(0, 10).map(([f, v]) => `${v} ${f}`).join('\n  '))
if (nSlow) console.log('top self ms per slow request:', Object.entries(res.selfPerSlowRequest).slice(0, 10).map(([f, v]) => `${v} ${f}`).join('\n  '))
