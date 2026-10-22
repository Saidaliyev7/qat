// `qat budget` (additions §6.3, Phase 8 B4): one table per route joining the build — the route's
// initial chunk set from dist/graph.json's route → chunk edges, the chunks' sizes from
// dist/report.json, and `page(p, { budget })` — with the field, p75 LCP, INP and CLS from the
// @qat/vitals rows over a window. The table itself is @qat/graph/budget's (the devtools Routes
// panel calls the same function); this file reads the files and the rows, and sets the exit code.
//
//   qat budget [dir] [--endpoint <url | file.ndjson>] [--window 28d] [--target LCP=2500,INP=200,CLS=0.1]
//              [--fail-on build|field|both] [--json] [--out dist]
//
// The rows: `--endpoint` is an http(s) URL answering GET with the stored rows (NDJSON, as
// docs/vitals.md's endpoint keeps them, or a JSON array; `?since=<ms>` is passed for the window), or
// a local file of them. No endpoint, or one that cannot be read: the field columns are — and
// nothing fails for it. No config file (D175): the endpoint and window are flags.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DAY, budgetCells, budgetTable as table, budgetText, parseRows } from '@qat/graph/budget'

/**
 * A window (`28d`, `12h`, `2w`, or ms) in ms.
 * @param {string | number | undefined} w
 */
export function parseWindow(w) {
  if (w === undefined || w === '') return 28 * DAY
  if (typeof w === 'number') return w
  const m = /^(\d+(?:\.\d+)?)\s*(ms|h|d|w)?$/.exec(w.trim())
  if (!m) throw new Error(`qat budget: --window ${w}: write it as 28d, 12h, 2w or milliseconds`)
  const n = Number(m[1])
  return Math.round(n * { ms: 1, h: 3_600_000, d: DAY, w: 7 * DAY }[/** @type {'ms' | 'h' | 'd' | 'w'} */ (m[2] ?? 'ms')])
}

/**
 * Field targets from `LCP=2500,INP=200,CLS=0.1` (any of them; ms, CLS a score).
 * @param {string | undefined} s
 * @returns {Partial<Record<'LCP' | 'INP' | 'CLS', number>>}
 */
export function parseTargets(s) {
  /** @type {Partial<Record<'LCP' | 'INP' | 'CLS', number>>} */ const out = {}
  for (const part of (s ?? '').split(',').filter(Boolean)) {
    const m = /^(LCP|INP|CLS)=(\d+(?:\.\d+)?)$/.exec(part.trim())
    if (!m) throw new Error(`qat budget: --target ${part}: write it as LCP=2500,INP=200,CLS=0.1`)
    out[/** @type {'LCP' | 'INP' | 'CLS'} */ (m[1])] = Number(m[2])
  }
  return out
}

/**
 * The vitals rows from an endpoint or a file; null when there is none or it cannot be read (with
 * why, for the log).
 * @param {string | null | undefined} endpoint @param {string} root @param {number} since
 * @returns {Promise<{ rows: import('@qat/graph/budget').VitalsRow[] | null, error: string | null }>}
 */
export async function readRows(endpoint, root, since) {
  if (!endpoint) return { rows: null, error: null }
  try {
    if (/^https?:\/\//.test(endpoint)) {
      const url = new URL(endpoint)
      url.searchParams.set('since', String(since))
      const res = await fetch(url, { headers: { accept: 'application/x-ndjson, application/json' }, signal: AbortSignal.timeout(15_000) })
      if (!res.ok) return { rows: null, error: `${endpoint}: HTTP ${res.status}` }
      return { rows: parseRows(await res.text()), error: null }
    }
    const file = resolve(root, endpoint)
    if (!existsSync(file)) return { rows: null, error: `${endpoint}: no such file` }
    return { rows: parseRows(readFileSync(file, 'utf8')), error: null }
  } catch (e) {
    return { rows: null, error: `${endpoint}: ${/** @type {Error} */ (e).message}` }
  }
}

/**
 * The budget table of a built app (`qat compress` first: dist/graph.json and dist/report.json).
 * @param {{
 *   root?: string, out?: string, endpoint?: string | null, window?: string | number,
 *   targets?: string | Partial<Record<'LCP' | 'INP' | 'CLS', number>>,
 *   failOn?: 'build' | 'field' | 'both' | null, now?: number,
 * }} [o]
 * @returns {Promise<{ table: import('@qat/graph/budget').BudgetTable, error: string | null }>}
 *   `error`: why the field data is missing, when it was asked for
 */
export async function budget(o = {}) {
  const root = resolve(o.root ?? process.cwd())
  const dist = resolve(root, o.out ?? 'dist')
  const graphFile = join(dist, 'graph.json')
  if (!existsSync(graphFile)) throw new Error(`qat budget: no ${join(o.out ?? 'dist', 'graph.json')}: run qat compress first`)
  const graph = JSON.parse(readFileSync(graphFile, 'utf8'))
  const reportFile = join(dist, 'report.json')
  const report = existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : null
  const now = o.now ?? Date.now()
  const window = parseWindow(o.window)
  const { rows, error } = await readRows(o.endpoint, root, now - window)
  const targets = typeof o.targets === 'string' ? parseTargets(o.targets) : o.targets
  return { table: table({ graph, report, rows, now, window, targets, source: o.endpoint ?? null, failOn: o.failOn ?? null }), error }
}

/**
 * The devtools Routes panel's rows (`qat dev --devtools` serves them at `/@qat/budget`): the same
 * table as `qat budget`, one row per route in the panel's shape — sizes in bytes, p75s in ms, the
 * target as printed, status `ok`, `over` or `—`. Null when the app has no build to read yet.
 * @param {Parameters<typeof budget>[0]} [o]
 * @returns {Promise<{ route: string, build: number | null, limit: number | null, lcp: number | null, inp: number | null, cls: number | null, target: string, status: string, over: string[] }[] | null>}
 */
export async function budgetTable(o = {}) {
  const dist = resolve(o.root ?? process.cwd(), o.out ?? 'dist')
  if (!existsSync(join(dist, 'graph.json'))) return null
  const { table } = await budget(o)
  const { rows } = budgetCells(table)
  return table.routes.map((r, i) => ({
    route: r.path,
    build: r.build.gzip,
    limit: r.build.limit,
    lcp: r.field.LCP,
    inp: r.field.INP,
    cls: r.field.CLS,
    target: rows[i][6],
    status: r.status.over.length ? 'over' : r.status.build || r.status.field ? 'ok' : '—',
    over: r.status.over,
  }))
}

/**
 * `qat budget` itself: prints the table (or `--json`) and returns the exit code — 1 when
 * `--fail-on` finds a route over, 2 when the build cannot be read.
 * @param {Parameters<typeof budget>[0] & { json?: boolean, log?: (s: string) => void, warn?: (s: string) => void }} o
 */
export async function runBudget(o) {
  const log = o.log ?? console.log
  const warn = o.warn ?? console.error
  if (o.failOn && !['build', 'field', 'both'].includes(o.failOn)) return warn(`qat budget: --fail-on ${o.failOn}: one of build, field, both`), 2
  try {
    const { table, error } = await budget(o)
    if (error) warn(`qat budget: field data unavailable (${error}): p75 columns are —`)
    log(o.json ? JSON.stringify(table, null, 2) : budgetText(table))
    return table.failed.length ? 1 : 0
  } catch (e) {
    warn(/** @type {Error} */ (e).message)
    return 2
  }
}
