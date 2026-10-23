// Performance gates that run in CI (D232). A shared runner is not a quiet machine, so a gate there
// takes 9 samples and their median, against a limit calibrated once on a runner — ci.budgets.json's
// formula of the median it measured there, per runner OS; outside CI the gate keeps its own sample count and its local limit.
// With QAT_CALIBRATE=<file>, a gate records its median there (one JSON line) and passes:
// .github/workflows/calibrate.yml runs every gate so, and ci.budgets.json is written from it.
import { appendFileSync, readFileSync } from 'node:fs'

export const CI = !!process.env.CI
const calibrating = process.env.QAT_CALIBRATE

/** how many samples a gate takes: 9 in CI (and when calibrating), else its own count */
export const samples = (/** @type {number} */ local) => (CI || calibrating ? 9 : local)

/** the median of a list of numbers */
export function median(/** @type {number[]} */ xs) {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const budgets = JSON.parse(readFileSync(new URL('../../ci.budgets.json', import.meta.url), 'utf8'))

/**
 * The limit gate `name` holds `value` (a median) to: `local` outside CI; in CI the calibrated one
 * from ci.budgets.json; when calibrating, none (the median is recorded).
 */
export function limit(/** @type {string} */ name, /** @type {number} */ value, /** @type {number} */ local) {
  if (calibrating) {
    appendFileSync(calibrating, JSON.stringify({ name, median: value }) + '\n')
    return Infinity
  }
  if (!CI) return local
  // (per runner OS: a Windows runner is not an ubuntu one)
  const b = budgets.gates?.[name]?.[process.platform]
  if (!b) throw new Error(`ci.budgets.json has no gate '${name}' for ${process.platform}: run .github/workflows/calibrate.yml and record its median`)
  return limitOf(b.median)
}

/**
 * ci.budgets.json's `limit`, one formula for every gate (D233: `max(median * 1.5, median + 2)` — the
 * floor keeps a gate of a few milliseconds above the runner's noise), of a gate's calibrated median.
 * Only `median`, `max`, numbers and arithmetic: it is data, not code.
 */
export function limitOf(/** @type {number} */ median, formula = budgets.limit) {
  if (typeof formula !== 'string' || !/^[\s\d.+\-*/(),]*$/.test(formula.replace(/\b(median|max)\b/g, ''))) throw new Error(`ci.budgets.json: limit must be a formula of median (got ${JSON.stringify(formula)})`)
  return Function('median', 'max', `return (${formula})`)(median, Math.max)
}
