// Performance gates that run in CI (D232, D233). A shared runner is not a quiet machine, so a gate
// there takes 9 samples and their median, against a limit calibrated on runners: ci.budgets.json's
// formula of the largest median 5 calibration runs measured on that OS. Outside CI a gate keeps
// its own sample count and its local limit. With QAT_CALIBRATE=<file>, a gate records its median
// there (one JSON line) and passes: .github/workflows/calibrate.yml runs every gate so, 5 times per
// OS, and scripts/ci/calibrated.mjs turns the runs into ci.budgets.json's entries.
import { appendFileSync, readFileSync } from 'node:fs'

export const CI = !!process.env.CI
const calibrating = process.env.QAT_CALIBRATE

/** where a gate's limit is kept: the runner's OS, and the job's QAT_PERF_KEY when it has one (`linux@node22.12`) */
const key = process.platform + (process.env.QAT_PERF_KEY ? '@' + process.env.QAT_PERF_KEY : '')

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
    appendFileSync(calibrating, JSON.stringify({ name, platform: key, median: value }) + '\n')
    return Infinity
  }
  if (!CI) return local
  // (per runner OS — a Windows runner is not an ubuntu one — and per job where it differs: the
  // minimum Node's `linux@node22.12`, D235)
  const b = budgets.gates?.[name]?.[key]
  if (!b) throw new Error(`ci.budgets.json has no gate '${name}' for ${key}: run .github/workflows/calibrate.yml and record its median`)
  const max = limitOf(b.median_max)
  // (what a run measured, in its log whether it passed or not: a gate that fails once is then read
  // against the runs before it — a drift or one slow runner, D378)
  console.log(`[perf] ${name} ${key}: ${Math.round(value * 10) / 10} (limit ${Math.round(max * 10) / 10}, calibrated ${b.median_max})`)
  return max
}

/**
 * ci.budgets.json's `limit`, one formula for every gate (D233, amended: `max(median_max * 1.5,
 * median_max + 3)`), of a gate's `median_max` — the largest of its medians over 5 calibration runs on
 * that OS, so runner-to-runner spread is in it; the 3 ms floor covers that spread on a gate of a few
 * milliseconds, and on a gate of 100 ms the × 1.5 is the larger. Only `median_max`, `max`, numbers
 * and arithmetic: it is data, not code.
 */
export function limitOf(/** @type {number} */ median_max, formula = budgets.limit) {
  if (typeof formula !== 'string' || !/^[\s\d.+\-*/(),]*$/.test(formula.replace(/\b(median_max|max)\b/g, ''))) throw new Error(`ci.budgets.json: limit must be a formula of median_max (got ${JSON.stringify(formula)})`)
  return Function('median_max', 'max', `return (${formula})`)(median_max, Math.max)
}
