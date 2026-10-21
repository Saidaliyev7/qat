// `qat compress` on the scale app (Phase 7b, additions §6.2.1):
//   invalidation — after one edit, the JavaScript a returning visitor downloads again (the files
//                  whose names are new), for a leaf component, the shared header and the store;
//   incremental  — a clean build, a build with no change, and one after a one-file change.
//   node compress.mjs [--qat <path to bin/qat.js>] [--runs 5] [--label phase-7b] [--only invalidation|incremental]
// `--qat` measures another toolchain (an older checkout, for the "before" numbers) on the same app.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const here = import.meta.dirname
const app = join(here, 'app')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const qat = arg('--qat', join(here, '../../packages/toolchain/bin/qat.js'))
const RUNS = Number(arg('--runs', 5))
const label = arg('--label', null)
const only = arg('--only', null)
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]

/** one build; the time compress reports (in-process) and the process's wall time */
function build(flags = []) {
  const t0 = performance.now()
  const out = execFileSync(process.execPath, [qat, 'compress', app, ...flags], { encoding: 'utf8', maxBuffer: 64 << 20 })
  const wall = performance.now() - t0
  const ms = Number(/in ([\d.]+) s/.exec(out)?.[1]) * 1000
  return { ms: Math.round(ms), wall: Math.round(wall) }
}
/** dist/assets/*.js → gzip bytes, and index.html's (it is never cached: always downloaded) */
function snapshot() {
  const dir = join(app, 'dist/assets')
  const js = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => [f, gzipSync(readFileSync(join(dir, f))).length]))
  return { js, html: gzipSync(readFileSync(join(app, 'dist/index.html'))).length }
}
const edit = (file, from, to) => {
  const f = join(app, file)
  const text = readFileSync(f, 'utf8')
  if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
  writeFileSync(f, text.replace(from, to))
  return () => writeFileSync(f, text)
}
const SCENARIOS = [
  ['leaf component', 'src/components/c299.qx', '>Add<', '>Add one<'],
  ['shared component (the header, c0)', 'src/components/c0.qx', '>Add<', '>Add one<'],
  ['store', 'src/stores/session.js', "user: 'Ada'", "user: 'Grace'"],
]
const out = { toolchain: qat, runs: RUNS }

execFileSync(process.execPath, [join(here, 'generate.js')], { stdio: 'ignore' })
if (!only || only === 'invalidation') {
  out.invalidation = []
  build()
  for (const [name, file, from, to] of SCENARIOS) {
    const before = snapshot()
    const undo = edit(file, from, to)
    build()
    const after = snapshot()
    undo()
    build()
    const total = Object.values(after.js).reduce((a, b) => a + b, 0)
    const fresh = Object.entries(after.js).filter(([f]) => !(f in before.js))
    const bytes = fresh.reduce((a, [, n]) => a + n, 0)
    const row = { scenario: name, file, totalJS: total, chunks: Object.keys(after.js).length, changedFiles: fresh.length, redownload: bytes, percent: +((100 * bytes) / total).toFixed(2), indexHtml: after.html }
    out.invalidation.push(row)
    console.log(`${name.padEnd(36)} ${String(fresh.length).padStart(5)} files, ${(bytes / 1000).toFixed(1).padStart(7)} kB of ${(total / 1000).toFixed(1)} kB JS gzip = ${row.percent}%  (+ index.html ${(after.html / 1000).toFixed(1)} kB)`)
  }
}
if (!only || only === 'incremental') {
  const clean = []
  const none = []
  const one = []
  for (let i = 0; i < RUNS; i++) {
    clean.push(build(['--no-cache']))
    none.push(build())
    const undo = edit('src/components/c299.qx', '>Add<', `>Add ${i}<`)
    one.push(build())
    undo()
    build()
  }
  const s = (a) => ({ ms: median(a.map((x) => x.ms)), wall: median(a.map((x) => x.wall)), all: a.map((x) => x.ms) })
  out.incremental = { clean: s(clean), noChange: s(none), oneFile: s(one) }
  for (const [k, v] of Object.entries(out.incremental)) console.log(`${k.padEnd(10)} ${String(v.ms).padStart(6)} ms (compress), ${String(v.wall).padStart(6)} ms (the process)  runs: ${v.all.join(', ')}`)
}
if (label) writeFileSync(join(here, 'results', label + '.json'), JSON.stringify(out, null, 2) + '\n')
