// ci.budgets.json's entries from calibration runs (calibrate.yml, D233): every file given is one
// run's medians (one JSON line per gate: name, platform, median); per gate and OS, the medians of
// all runs and their largest, `median_max`, and the limit ci.budgets.json's formula gives it.
//
//   node scripts/ci/calibrated.mjs calibration-*/calibration.ndjson   (prints the `gates` object)
import { readFileSync } from 'node:fs'
import { limitOf } from './perf.mjs'

/** @type {Record<string, Record<string, number[]>>} */
const runs = {}
for (const file of process.argv.slice(2))
  for (const line of readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)) {
    const { name, platform, median } = JSON.parse(line)
    ;((runs[name] ??= {})[platform] ??= []).push(Math.round(median * 10) / 10)
  }
const measured = new Date().toISOString().slice(0, 10)
const gates = Object.fromEntries(
  Object.entries(runs)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, byOS]) => [name, Object.fromEntries(Object.entries(byOS).map(([os, medians]) => [os, { median_max: Math.max(...medians), medians, measured }]))]),
)
console.log(JSON.stringify(gates, null, 2))
for (const [name, byOS] of Object.entries(gates)) for (const [os, g] of Object.entries(byOS)) console.log(`${name} · ${os}: limit ${limitOf(g.median_max)} (median_max ${g.median_max} of ${g.medians.length} runs: ${g.medians.join(', ')})`)
