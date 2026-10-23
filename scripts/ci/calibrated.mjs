// The ci.budgets.json entries from a calibration run (calibrate.yml, D232): each gate's median of 9
// samples for this runner's OS, and the limit ci.budgets.json's formula gives it (D233).
import { limitOf } from './perf.mjs'
import { readFileSync } from 'node:fs'

const lines = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const out = Object.fromEntries(lines.map(({ name, median }) => [name, { [process.platform]: { median: Math.round(median * 10) / 10, runner: process.env.ImageOS ?? process.env.RUNNER_OS ?? 'local', measured: new Date().toISOString().slice(0, 10) } }]))
console.log(JSON.stringify(out, null, 2))
for (const { name, median } of lines) console.log(`${name}: limit ${limitOf(median)} (median ${median})`)
