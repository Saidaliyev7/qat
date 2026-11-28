// Phase 14's measurement day (Part A): every gate a phase left provisional, raised as measured, not
// measured, or pending Phase 14, measured once, each step 5 runs (median), the machine's load
// printed before and after every step and kept in its result. Run on an idle machine only — the
// owner restarts it, closes everything, and keeps the repository out of Spotlight — through
// scripts/measure/gates.sh. Each step's own script writes its own file; this one collects them, with
// the command, the load, the time and the exit status, into benchmarks/gates/results.json (schema 1).
//   node scripts/measure/gates.mjs [--only id,id] [--smoke]
// --smoke: one run of each, shortest settings — to check the steps run; its numbers are not results.
// The rows only CI can give (the CI runner's explore and merge times, Windows' dev cold start,
// Node 22.12's calibrated gates, dev on every OS) are .github/workflows/measure.yml's.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, platform, release, totalmem } from 'node:os'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const smoke = process.argv.includes('--smoke')
const only = arg('--only', null)?.split(',') ?? null
const R = smoke ? 1 : 5
const LABEL = smoke ? 'phase-14-smoke' : 'phase-14'
const outDir = join(repo, 'benchmarks/14')
const outFile = join(outDir, smoke ? 'results-smoke.json' : 'results.json')
const node = process.execPath
const qat = join(repo, 'packages/toolchain/bin/qatjs.js')
const load = () => loadavg().map((l) => Math.round(l * 100) / 100)
const newest = (dir, re) => (existsSync(dir) ? readdirSync(dir).filter((f) => re.test(f)).map((f) => join(dir, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null : null)
const json = (f) => {
  try {
    return f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
  } catch {
    return null
  }
}

/**
 * The steps: an id, the gates it measures, where it runs, its command, and the file its script
 * writes (read after it ran). Each gate's target and origin are in the phase's own table.
 */
const steps = [
  {
    id: 'js-framework-benchmark',
    gates: ['every row ≤ 1.05 time, ≤ 1.10 memory vs Solid (45 samples); the select baseline recorded as measured (7, 10a)'],
    cwd: 'benchmarks/js-framework-benchmark',
    run: () => [
      [node, ['build.js']],
      [node, ['bench.js', '--runs', smoke ? '1' : '45', '--mem-runs', smoke ? '1' : '45', '--only', 'qat,qat-qx,qat-tsx,solid', ...(smoke ? ['--ops', '01,04,22'] : [])]],
    ],
    result: () => json(newest(join(repo, 'benchmarks/js-framework-benchmark/results'), /^\d{4}-.*\.json$/)),
  },
  {
    id: 'run-memory-split',
    gates: ['run-memory ≤ 1.03 (from 1.07): bytes per row split into Proxy / signals / owner / selector map / residue (this phase)'],
    cwd: 'benchmarks/js-framework-benchmark',
    run: () => [
      [node, ['build.js'], { QAT_BENCH_NAMES: '1' }],
      [node, ['heap-split.mjs', 'qat', 'qat-qx', 'solid', '--json', join(outDir, 'heap-split.json')]],
      // (the timed builds back: never measure time on the names build)
      [node, ['build.js']],
    ],
    result: () => json(join(outDir, 'heap-split.json')),
  },
  {
    id: 'graph-store',
    gates: ['graph store build cost ≤ 5 % (the gate is 5.3 % until met; 8)'],
    cwd: 'benchmarks/scale',
    // (the graph's critical-path time — the main thread's part and the wait for its worker,
    // QAT_GRAPH_TIMES — against the build's: the same toolchain with and without its graph's share;
    // a checkout from before the graph would measure thirteen phases besides, D321)
    run: () => [[node, ['graph.mjs', '--only', 'stages', '--runs', String(R), '--label', `${LABEL}-graph`]]],
    result: () => json(join(repo, `benchmarks/scale/results/${LABEL}-graph.json`)),
  },
  {
    id: 'island-tail',
    gates: ['island vs server p95 ≤ 1.3× (confirm 1.03×; close 9a A1 without a profile)'],
    cwd: 'benchmarks/scale',
    run: () => [
      [node, ['generate.js', '--ssr']],
      [node, ['island-tail/profile.mjs', 'server', '--out', `results/${LABEL}-tail-server`]],
      [node, ['island-tail/profile.mjs', 'island', '--no-build', '--out', `results/${LABEL}-tail-island`]],
    ],
    result: () => ({ server: json(join(repo, `benchmarks/scale/results/${LABEL}-tail-server.json`)), island: json(join(repo, `benchmarks/scale/results/${LABEL}-tail-island.json`)) }),
  },
  {
    id: 'compress-one-file',
    gates: ['one-file compress ≤ 0.5 s (10a)', 'compress with the (f) plan, cold: its share (reported, no gate; 10a)'],
    cwd: '.',
    run: () => [
      [node, ['benchmarks/scale/generate.js']],
      [node, ['benchmarks/scale/compress.mjs', '--runs', String(R), '--label', LABEL, '--only', 'incremental']],
      [node, ['scripts/measure/scale.mjs', '--runs', String(R), '--label', LABEL, '--only', 'plan']],
    ],
    result: () => ({ compress: json(newest(join(repo, 'benchmarks/scale/results'), new RegExp(`^${LABEL}(-compress)?\\.json$`))), plan: json(newest(join(repo, 'benchmarks/scale/results'), new RegExp(`^10a-${LABEL}.*\\.json$|^${LABEL}-plan.*\\.json$`))) }),
  },
  {
    id: 'cold-store',
    gates: ['B3 cold store heap after 5 min idle ≥ 60 % lower (10b)'],
    cwd: '.',
    run: () => [[node, ['scripts/measure/cold.mjs', '--idle', smoke ? '5' : '300', '--label', LABEL]]],
    result: () => json(newest(join(repo, 'benchmarks/scale/results'), new RegExp(`cold.*${LABEL}.*\\.json$|${LABEL}.*cold.*\\.json$`))),
  },
  {
    id: 'incremental',
    gates: ['B6 incremental, 10k rows: one change ≤ 0.1 ms; first compute ≤ 1.1× (10b)'],
    cwd: '.',
    run: () => [[node, ['scripts/measure/collections.mjs', '--runs', String(R), '--label', LABEL]]],
    result: () => json(newest(join(repo, 'benchmarks/scale/results'), new RegExp(`collections.*${LABEL}.*\\.json$|${LABEL}.*collections.*\\.json$`))),
  },
  {
    id: 'island-inp',
    gates: ['10b B5: admin /orders, island against server — resume time, INP, JS (deferred window, reported)'],
    cwd: '.',
    run: () => [[node, ['scripts/measure/island.mjs', '--runs', String(R), '--label', LABEL]]],
    result: () => json(newest(join(repo, 'benchmarks/scale/results'), new RegExp(`island.*${LABEL}.*\\.json$|${LABEL}.*island.*\\.json$`))),
  },
  {
    id: 'virtual-100k',
    gates: ['100k virtual vs TanStack Virtual: the 11a A1 table, official'],
    cwd: '.',
    run: () => [[node, ['benchmarks/virtual/bench.mjs', '--runs', String(R), '--label', LABEL, ...(smoke ? ['--scroll-seconds', '3'] : [])]]],
    result: () => json(newest(join(repo, 'benchmarks/virtual/results'), new RegExp(`${LABEL}.*\\.json$`))),
  },
  {
    id: 'crdt-merge',
    gates: ['CRDT merge of 1,000 ops ≤ 50 ms (12; the CI runner too: measure.yml)'],
    cwd: '.',
    run: () => [[node, ['scripts/measure/crdt-merge.mjs', '--runs', String(R), '--out', join(outDir, 'crdt-merge.json')]]],
    result: () => json(join(outDir, 'crdt-merge.json')),
  },
  {
    id: 'explore',
    gates: ['--explore per component ≤ 15 s on the CI runner (9c): here, this machine’s time, for the record'],
    cwd: '.',
    run: () => ['shop', 'admin'].map((app) => [node, [qat, 'check', `examples/${app}`, '--explore', '--json'], {}, join(outDir, `explore-${app}.json`)]),
    result: () => Object.fromEntries(['shop', 'admin'].map((app) => [app, json(join(outDir, `explore-${app}.json`)) ?? { output: 'none' }])),
  },
  {
    id: 'lighthouse-everything',
    gates: ['examples/everything, its entry route: Lighthouse ≥ 95 in all four categories, light and dark (14 C)'],
    cwd: '.',
    run: () => [[node, ['scripts/measure/lighthouse-everything.mjs', '--out', join(outDir, 'lighthouse-everything.json')]]],
    result: () => json(join(outDir, 'lighthouse-everything.json')),
  },
  {
    id: 'ssr-scale',
    gates: ['SSR at scale, all routes: the Phase 7 table, re-run'],
    cwd: 'benchmarks/scale',
    run: () => [
      [node, ['generate.js', '--ssr']],
      [node, ['measure-ssr.js', '--runs', smoke ? '1' : '5', '--label', LABEL, ...(smoke ? ['--requests', '20', '--only', 'render'] : [])]],
    ],
    result: () => json(join(repo, `benchmarks/scale/results/${LABEL}-ssr.json`)),
  },
  {
    id: 'devtools',
    gates: ['devtools per event: shop vs heavy ≤ 0.02 ms apart (8)'],
    cwd: 'benchmarks/devtools',
    run: () => [[node, ['run.mjs', '--runs', String(R), '--label', LABEL, ...(smoke ? ['--loop', '20'] : [])]]],
    result: () => json(newest(join(repo, 'benchmarks/devtools/results'), new RegExp(`${LABEL}.*\\.json$`))),
  },
  {
    id: 'dev-scale',
    gates: ['dev transform, HMR, cold start — this OS (the others: measure.yml), the D233 formula (8)'],
    cwd: 'benchmarks/scale',
    run: () => [
      [node, ['generate.js']],
      [node, ['measure.js', '--runs', String(R), '--label', LABEL]],
    ],
    result: () => json(join(repo, `benchmarks/scale/results/${LABEL}.json`)),
  },
]

const previous = json(outFile)
const results = { schema: 1, smoke, started: new Date().toISOString(), machine: { platform: platform(), release: release(), cpus: cpus().length, cpu: cpus()[0]?.model, memory: totalmem(), node: process.version }, steps: { ...(only ? (previous?.steps ?? {}) : {}) } }
for (const s of steps.filter((s) => !only || only.includes(s.id))) {
  const record = { gates: s.gates, commands: [], load: { before: load() }, started: new Date().toISOString() }
  console.log(`\n== ${s.id} (load ${record.load.before.join(' ')})`)
  const t0 = performance.now()
  let status = 0
  for (const [cmd, args, env = {}, stdoutTo] of s.run()) {
    const r = spawnSync(cmd, args, { cwd: join(repo, s.cwd), env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28, stdio: stdoutTo ? ['ignore', 'pipe', 'pipe'] : 'inherit' })
    // (a step whose output is its result: its stdout kept, its stderr's last lines for the record)
    if (stdoutTo) writeFileSync(stdoutTo, r.stdout ?? ''), (record.stderr = (r.stderr ?? '').split('\n').slice(-20).join('\n'))
    record.commands.push({ cmd: [cmd === node ? 'node' : cmd, ...args].join(' '), env, status: r.status, load: load() })
    if (r.status !== 0) {
      status = r.status ?? 1
      // (an explore run that finds a race exits 1: its findings are its result)
      if (s.id !== 'explore') break
    }
  }
  record.ms = Math.round(performance.now() - t0)
  record.status = status
  record.load.after = load()
  try {
    record.result = s.result()
  } catch (e) {
    record.result = null
    record.error = String(e)
  }
  results.steps[s.id] = record
  console.log(`== ${s.id}: ${status ? `exit ${status}` : 'done'} in ${(record.ms / 1000).toFixed(1)} s (load after ${record.load.after.join(' ')})`)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(outFile, JSON.stringify(results, null, 2) + '\n')
}
results.finished = new Date().toISOString()
writeFileSync(outFile, JSON.stringify(results, null, 2) + '\n')
console.log(`\n${outFile.replace(repo + '/', '')} written`)
// (the commit measured, for the record)
try {
  results.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim()
  writeFileSync(outFile, JSON.stringify(results, null, 2) + '\n')
} catch {}
