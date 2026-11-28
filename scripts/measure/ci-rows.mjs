// Phase 14 A's rows only a CI runner gives (.github/workflows/measure.yml runs it on each OS):
//   cold   — `qatjs dev` cold start on examples/shop: the median of 9 new processes (each prints its
//            own time); ≤ 100 ms on Windows (9a). Over it, one more start runs with --cpu-prof and the
//            profile is kept, to find where the time goes;
//   merge  — @qatjs/core/sync's merge of 1,000 operations (scripts/measure/crdt-merge.mjs): ≤ 50 ms (12);
//   explore — `qatjs check --explore` on examples/shop and examples/admin: seconds per component
//            explored, ≤ 15 s (9c) — Linux only, as the gate is the CI runner's.
//   node scripts/measure/ci-rows.mjs [--out ci-rows.json] [--explore]
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, platform, tmpdir } from 'node:os'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const out = arg('--out', 'ci-rows.json')
const qat = join(repo, 'packages/toolchain/bin/qatjs.js')
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const result = { schema: 1, platform: platform(), node: process.version, cpus: cpus().length, load: loadavg() }

/** one `qatjs dev` start: the time it prints */
const start = (extra = []) =>
  new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [...extra, qat, 'dev', join(repo, 'examples/shop'), '--port', '0'], { env: { ...process.env, QAT_NO_OPEN: '1' }, cwd: repo })
    let text = ''
    p.stdout.on('data', (d) => {
      text += d
      const m = /qatjs dev on \S+ \((\d+) ms/.exec(text)
      if (m) p.kill(), resolve(Number(m[1]))
    })
    p.on('exit', (code) => reject(new Error(`qatjs dev exited (${code}): ${text}`)))
  })
const cold = []
for (let i = 0; i < 9; i++) cold.push(await start())
result.cold = { ms: median(cold), samples: cold, gate: platform() === 'win32' ? 100 : null }
if (platform() === 'win32' && result.cold.ms > 100) {
  // (the profile of one start, for the report: where the time goes)
  mkdirSync(join(repo, 'profiles'), { recursive: true })
  await start(['--cpu-prof', '--cpu-prof-dir', join(repo, 'profiles')]).catch(() => {})
  result.cold.profiles = readdirSync(join(repo, 'profiles'))
}
console.log(`qatjs dev cold start (examples/shop): ${result.cold.ms} ms, median of 9`)

const merged = join(tmpdir(), `qat-crdt-merge-${process.pid}.json`)
execFileSync(process.execPath, [join(repo, 'scripts/measure/crdt-merge.mjs'), '--runs', '5', '--out', merged], { stdio: 'inherit' })
result.merge = JSON.parse(readFileSync(merged, 'utf8'))

if (process.argv.includes('--explore')) {
  result.explore = {}
  for (const app of ['shop', 'admin']) {
    const t0 = performance.now()
    let text = ''
    try {
      text = execFileSync(process.execPath, [qat, 'check', join(repo, 'examples', app), '--explore', '--json'], { encoding: 'utf8', maxBuffer: 1 << 28 })
    } catch (e) {
      // (findings exit 1: the run is still the time)
      text = /** @type {any} */ (e).stdout ?? ''
    }
    const ms = performance.now() - t0
    let components = null
    try {
      const j = JSON.parse(text)
      components = j.explore?.components?.length ?? j.components?.length ?? null
    } catch {}
    result.explore[app] = { seconds: Math.round(ms / 100) / 10, components, perComponent: components ? Math.round(ms / components / 100) / 10 : null, gate: 15 }
    console.log(`qatjs check --explore examples/${app}: ${result.explore[app].seconds} s${components ? `, ${result.explore[app].perComponent} s per component` : ''}`)
  }
}
writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
