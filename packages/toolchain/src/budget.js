// `qatjs budget` (additions §6.3, Phase 8 B4): one table per route joining the build — the route's
// initial chunk set from dist/graph.json's route → chunk edges, the chunks' sizes from
// dist/report.json, and `page(p, { budget })` — with the field, p75 LCP, INP and CLS from the
// @qatjs/vitals rows over a window. The table itself is @qatjs/graph/budget's (the devtools Routes
// panel calls the same function); this file reads the files and the rows, and sets the exit code.
//
//   qatjs budget [dir] [--endpoint <url | file.ndjson>] [--window 28d] [--target LCP=2500,INP=200,CLS=0.1]
//              [--fail-on build|field|both] [--json] [--out dist]
//
// The rows: the endpoint is a local file of them, a path on the app's own server (`/vitals`), or an
// http(s) URL, answering GET with the stored rows (NDJSON, as docs/vitals.md's endpoint keeps them,
// or a JSON array; `?since=<ms>` is passed for the window). No endpoint, or one that cannot be read:
// the field columns are — and nothing fails for it. No config file (D175): the endpoint and window
// are `package.json#qat.vitals = { endpoint, window }` (D207), and `--endpoint`/`--window` override
// them. The endpoint must be the app's own: relative, a file, or a URL on the app's origin
// (`package.json#qat.site`; in dev, the dev server). Another origin is the warning
// QX-VITALS-FOREIGN-ENDPOINT, and one from package.json is not contacted (Qat sends nothing to
// anyone but the app's own server); one given as `--endpoint` is read, as asked, with the warning.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DAY, budgetCells, budgetTable as table, budgetText, parseRows } from '@qatjs/graph/budget'

/** the warning for a vitals endpoint on another origin (D207) */
export const FOREIGN = 'QX-VITALS-FOREIGN-ENDPOINT'

/**
 * `package.json#qat.vitals` (D207: `{ endpoint?, window? }`, beside `qat.site`), checked; null when
 * there is none. Also `site`, the app's URL (its origin is the app's own), and where `endpoint` is
 * in package.json (line and column, 1-based, for diagnostics).
 * @param {string} root
 * @returns {{ endpoint: string | null, window: string | number | undefined, site: string | null, at: { line: number, col: number } } | null}
 */
export function vitalsKey(root) {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return null
  const text = readFileSync(file, 'utf8')
  /** @type {any} */ let qat
  try {
    qat = JSON.parse(text).qat
  } catch {
    return null
  }
  const site = typeof qat?.site === 'string' ? qat.site : null
  const v = qat?.vitals
  if (v === undefined) return site ? { endpoint: null, window: undefined, site, at: { line: 1, col: 1 } } : null
  const bad = (/** @type {string} */ what) => new Error(`package.json#qat.vitals${what}: write it as "vitals": { "endpoint": "/vitals", "window": "28d" }`)
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(' is not an object')
  for (const k of Object.keys(v)) if (k !== 'endpoint' && k !== 'window') throw bad(`.${k} is not a key (endpoint, window)`)
  if (v.endpoint !== undefined && (typeof v.endpoint !== 'string' || !v.endpoint)) throw bad('.endpoint is not a string')
  if (v.window !== undefined && typeof v.window !== 'string' && typeof v.window !== 'number') throw bad('.window is not a string or a number')
  // (where it is: the "endpoint" key inside "vitals", else "vitals")
  const i = text.search(/"vitals"\s*:/)
  const j = i < 0 ? -1 : text.slice(i).search(/"endpoint"\s*:/)
  const pos = i < 0 ? 0 : j < 0 ? i : i + j
  const before = text.slice(0, pos).split('\n')
  return { endpoint: v.endpoint ?? null, window: v.window, site, at: { line: before.length, col: before[before.length - 1].length + 1 } }
}

/**
 * The origin of an endpoint that is a URL on another origin than the app's own, else null. A
 * relative URL, a path (`/vitals`) and a file are the app's own; an absolute URL is when its origin
 * is one of `origins` (the app's: `qat.site`'s, the dev server's).
 * @param {string} endpoint @param {(string | null | undefined)[]} origins
 */
export function foreignOrigin(endpoint, origins) {
  // (a Windows file path is a file)
  if (/^[a-z]:[\\/]/i.test(endpoint)) return null
  if (!/^[a-z][a-z\d+.-]*:/i.test(endpoint) && !endpoint.startsWith('//')) return null
  let u
  try {
    u = new URL(endpoint, 'http://x.invalid')
  } catch {
    return endpoint
  }
  const own = origins.flatMap((o) => {
    try {
      return o ? [new URL(o).origin] : []
    } catch {
      return []
    }
  })
  return own.includes(u.origin) ? null : u.origin
}

/** the warning's message */
const foreignMessage = (/** @type {string} */ endpoint, /** @type {string} */ origin, /** @type {string | null} */ site, /** @type {boolean} */ fromKey) =>
  `the vitals endpoint ${endpoint} is on another origin (${origin}) than the app's${site ? ` (${new URL(site).origin}, package.json#qat.site)` : ''}: Qat reads field data only from the app's own server${fromKey ? ', so it is not read' : ''}. Write it as a path, "/vitals", or a local file${site ? '' : ', or set package.json#qat.site to the app’s URL'}`

/**
 * `qatjs check`'s part (D207): package.json#qat.vitals, checked; QX-VITALS-FOREIGN-ENDPOINT for an
 * endpoint on another origin, an error for a key of the wrong shape.
 * @param {string} root
 * @param {{ origin?: string | null }} [o] `origin`: the server the app runs on now (qatjs dev's), also its own
 * @returns {{ file: string, line: number, col: number, endLine: number, endCol: number, start: number, end: number, code: string, severity: 'warning' | 'error', message: string }[]}
 */
export function checkVitals(root, { origin: running = null } = {}) {
  const at = (/** @type {{ line: number, col: number }} */ p) => ({ file: 'package.json', line: p.line, col: p.col, endLine: p.line, endCol: p.col, start: 0, end: 0 })
  let key
  try {
    key = vitalsKey(root)
  } catch (e) {
    return [{ ...at({ line: 1, col: 1 }), code: 'QX-VITALS-CONFIG', severity: 'error', message: /** @type {Error} */ (e).message }]
  }
  if (!key?.endpoint) return []
  const origin = foreignOrigin(key.endpoint, [key.site, running])
  return origin ? [{ ...at(key.at), code: FOREIGN, severity: 'warning', message: foreignMessage(key.endpoint, origin, key.site, true) }] : []
}

/**
 * A window (`28d`, `12h`, `2w`, or ms) in ms.
 * @param {string | number | undefined} w
 */
export function parseWindow(w) {
  if (w === undefined || w === '') return 28 * DAY
  if (typeof w === 'number') return w
  const m = /^(\d+(?:\.\d+)?)\s*(ms|h|d|w)?$/.exec(w.trim())
  if (!m) throw new Error(`qatjs budget: --window ${w}: write it as 28d, 12h, 2w or milliseconds`)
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
    if (!m) throw new Error(`qatjs budget: --target ${part}: write it as LCP=2500,INP=200,CLS=0.1`)
    out[/** @type {'LCP' | 'INP' | 'CLS'} */ (m[1])] = Number(m[2])
  }
  return out
}

/**
 * The vitals rows from an endpoint or a file; null when there is none or it cannot be read (with
 * why, for the log). A file wins (relative to `root`, or absolute); else a path (`/vitals`) is on
 * the app's server, `base` (the dev server, or `package.json#qat.site`), else an http(s) URL.
 * @param {string | null | undefined} endpoint @param {string} root @param {number} since
 * @param {{ base?: string | null }} [o]
 * @returns {Promise<{ rows: import('@qatjs/graph/budget').VitalsRow[] | null, error: string | null }>}
 */
export async function readRows(endpoint, root, since, { base = null } = {}) {
  if (!endpoint) return { rows: null, error: null }
  try {
    const local = !/^https?:\/\//.test(endpoint) ? resolve(root, endpoint) : null
    if (local && endpoint.startsWith('/') && !endpoint.startsWith('//') && !existsSync(local)) {
      if (!base) return { rows: null, error: `${endpoint}: a path on the app's server: set package.json#qat.site to the app's URL, or pass --endpoint <url | file>` }
      endpoint = new URL(endpoint, base).href
    }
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
 * The budget table of a built app (`qatjs compress` first: dist/graph.json and dist/report.json).
 * @param {{
 *   root?: string, out?: string, endpoint?: string | null, window?: string | number,
 *   targets?: string | Partial<Record<'LCP' | 'INP' | 'CLS', number>>,
 *   failOn?: 'build' | 'field' | 'both' | null, now?: number, origin?: string | null,
 * }} [o] `endpoint` and `window` override package.json#qat.vitals'; `origin`: the server the app
 *   runs on now (qatjs dev's), which a path endpoint is read from and which is the app's own origin
 * @returns {Promise<{ table: import('@qatjs/graph/budget').BudgetTable, error: string | null, warnings: { code: string, message: string }[] }>}
 *   `error`: why the field data is missing, when it was asked for; `warnings`: QX-VITALS-FOREIGN-ENDPOINT
 */
export async function budget(o = {}) {
  const root = resolve(o.root ?? process.cwd())
  const dist = resolve(root, o.out ?? 'dist')
  const graphFile = join(dist, 'graph.json')
  if (!existsSync(graphFile)) throw new Error(`qatjs budget: no ${join(o.out ?? 'dist', 'graph.json')}: run qatjs compress first`)
  const graph = JSON.parse(readFileSync(graphFile, 'utf8'))
  const reportFile = join(dist, 'report.json')
  const report = existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, 'utf8')) : null
  const now = o.now ?? Date.now()
  // (the flags win over package.json#qat.vitals, D207)
  const key = vitalsKey(root)
  const fromKey = o.endpoint == null && !!key?.endpoint
  const endpoint = o.endpoint ?? key?.endpoint ?? null
  const window = parseWindow(o.window ?? key?.window)
  /** @type {{ code: string, message: string }[]} */ const warnings = []
  const site = key?.site ?? null
  const origin = endpoint ? foreignOrigin(endpoint, [site, o.origin]) : null
  if (endpoint && origin) warnings.push({ code: FOREIGN, message: foreignMessage(endpoint, origin, site, fromKey) })
  // (one from package.json on another origin is not contacted: Qat reads only from the app's own server)
  const { rows, error } = origin && fromKey ? { rows: null, error: `${endpoint}: another origin (${FOREIGN})` } : await readRows(endpoint, root, now - window, { base: o.origin ?? site })
  const targets = typeof o.targets === 'string' ? parseTargets(o.targets) : o.targets
  return { table: table({ graph, report, rows, now, window, targets, source: endpoint, failOn: o.failOn ?? null }), error, warnings }
}

/**
 * The devtools Routes panel's rows (`qatjs dev --devtools` serves them at `/@qatjs/budget`): the same
 * table as `qatjs budget`, one row per route in the panel's shape — sizes in bytes, p75s in ms, the
 * target as printed, status `ok`, `over` or `—`. Null when the app has no build to read yet.
 * @param {Parameters<typeof budget>[0]} [o]
 * @returns {Promise<{ route: string, build: number | null, limit: number | null, lcp: number | null, inp: number | null, cls: number | null, target: string, status: string, over: string[] }[] | null>}
 */
export async function budgetTable(o = {}) {
  return (await budgetPanel(o)).rows
}

/**
 * What `qatjs dev --devtools` serves at `/@qatjs/budget` (D207): `budgetTable`'s rows, with the field
 * data's source (package.json#qat.vitals or the flags), why it is missing (`error`) and the
 * QX-VITALS-FOREIGN-ENDPOINT warning. `rows` is null when the app has no build to read yet.
 * @param {Parameters<typeof budget>[0]} [o]
 * @returns {Promise<{ rows: Awaited<ReturnType<typeof panelRows>> | null, source: string | null, samples: number, error: string | null, warnings: { code: string, message: string }[] }>}
 */
export async function budgetPanel(o = {}) {
  const dist = resolve(o.root ?? process.cwd(), o.out ?? 'dist')
  if (!existsSync(join(dist, 'graph.json'))) return { rows: null, source: null, samples: 0, error: null, warnings: [] }
  const { table, error, warnings } = await budget(o)
  return { rows: panelRows(table), source: table.source, samples: table.routes.reduce((n, r) => n + r.field.samples, 0), error, warnings }
}

/** the table in the panel's shape */
function panelRows(/** @type {import('@qatjs/graph/budget').BudgetTable} */ table) {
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
 * `qatjs budget` itself: prints the table (or `--json`) and returns the exit code — 1 when
 * `--fail-on` finds a route over, 2 when the build cannot be read.
 * @param {Parameters<typeof budget>[0] & { json?: boolean, log?: (s: string) => void, warn?: (s: string) => void }} o
 */
export async function runBudget(o) {
  const log = o.log ?? console.log
  const warn = o.warn ?? console.error
  if (o.failOn && !['build', 'field', 'both'].includes(o.failOn)) return warn(`qatjs budget: --fail-on ${o.failOn}: one of build, field, both`), 2
  try {
    const { table, error, warnings } = await budget(o)
    for (const w of warnings) warn(`qatjs budget: warning ${w.code}: ${w.message}`)
    if (error) warn(`qatjs budget: field data unavailable (${error}): p75 columns are —`)
    log(o.json ? JSON.stringify(table, null, 2) : budgetText(table))
    return table.failed.length ? 1 : 0
  } catch (e) {
    warn(/** @type {Error} */ (e).message)
    return 2
  }
}
