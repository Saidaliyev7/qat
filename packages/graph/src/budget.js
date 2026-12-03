// SPDX-License-Identifier: MIT
/**
 * `@qatjs/graph/budget`: the table `qatjs budget` prints and the devtools Routes panel shows (additions
 * §6.3, Phase 8 B4) — one row per route joining what the build made with what visitors measured:
 *
 *   route · build kB · limit · p75 LCP · p75 INP · p75 CLS · target · status
 *
 * - **build kB**: the route's initial chunk set, read from the program graph (its `chunk` edges,
 *   the chunks they import, and the entry's chunks), each chunk's gzip size from report.json.
 * - **limit**: `page(p, { budget })`, the route node's `budget`.
 * - **p75 LCP / INP / CLS**: over the `@qatjs/vitals` rows (D164's payload, stored with the time it
 *   arrived, `t`) inside the window, per metric over the rows that have it.
 * - **target**: the field targets (default: the "good" thresholds, LCP 2.5 s, INP 200 ms, CLS 0.1).
 * - **status**: `ok`, `over: build`, `over: LCP, INP`, …; `—` when there is nothing to compare.
 *
 * Missing field data is `null` (printed `—`) and never fails. Pure: no I/O, so a browser panel
 * calls it with what it fetched, and `qatjs budget` with what it read.
 *
 *   import { budgetTable, budgetText } from '@qatjs/graph/budget'
 *   const table = budgetTable({ graph, report, rows, now: Date.now(), window: 28 * DAY })
 *   console.log(budgetText(table))
 */
import { stamp } from '@qatjs/schemas'
import { Graph } from './index.js'

/** one day, in ms */
export const DAY = 86_400_000
/** the field metrics in the table, in its order */
export const METRICS = /** @type {const} */ (['LCP', 'INP', 'CLS'])
/** the default field targets: the "good" thresholds of the web vitals (ms; CLS a score) */
export const TARGETS = Object.freeze({ LCP: 2500, INP: 200, CLS: 0.1 })

/**
 * @typedef {'LCP' | 'INP' | 'CLS'} Metric
 * @typedef {{ t?: number, route: string, LCP?: number, INP?: number, CLS?: number, TTFB?: number }} VitalsRow
 *   a stored beacon: the payload's route and metrics, and the time it arrived (ms since the epoch)
 * @typedef {{
 *   route: string, path: string,
 *   build: { gzip: number | null, limit: number | null, chunks: number },
 *   field: { samples: number, LCP: number | null, INP: number | null, CLS: number | null },
 *   status: { build: 'ok' | 'over' | null, field: 'ok' | 'over' | null, over: string[] },
 * }} BudgetRow
 *   `build.gzip` null: the route has no chunks of this build (a remote's); `field.*` null: no rows
 * @typedef {{
 *   $schema: string, version: 1,
 *   window: { from: number, to: number },
 *   source: string | null,
 *   field: 'ok' | 'missing',
 *   targets: { LCP: number, INP: number, CLS: number },
 *   routes: BudgetRow[],
 *   unmatched: { route: string, samples: number }[],
 *   skipped: number,
 *   failed: ('build' | 'field')[],
 * }} BudgetTable
 *   `field: 'missing'`: no rows were read (no source, or it could not be read); `unmatched`: field
 *   routes that are no route of the graph; `skipped`: rows outside the window, without a time, or
 *   malformed; `failed`: what `failOn` asked for and found over
 */

/**
 * The p75 of some values (nearest rank: the smallest value at or above 75 % of them), or null.
 * @param {number[]} values
 */
export function p75(values) {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  return s[Math.ceil(0.75 * s.length) - 1]
}

/**
 * The budget table.
 * @param {{
 *   graph: Graph | object,
 *   report?: { chunks?: { name: string, gzip: number }[] } | null,
 *   rows?: VitalsRow[] | null,
 *   now?: number,
 *   window?: number,
 *   targets?: Partial<Record<Metric, number>>,
 *   source?: string | null,
 *   failOn?: 'build' | 'field' | 'both' | null,
 * }} o
 *   `graph`: dist/graph.json (or a Graph); `report`: dist/report.json, the chunks' sizes; `rows`:
 *   the vitals rows (null: none could be read); `window`: ms back from `now` (default 28 days);
 *   `source`: where the rows came from (shown, not read)
 * @returns {BudgetTable}
 */
export function budgetTable(o) {
  const g = o.graph instanceof Graph ? o.graph : new Graph(/** @type {any} */ (o.graph))
  const now = o.now ?? Date.now()
  const window = o.window ?? 28 * DAY
  const targets = { ...TARGETS, ...(o.targets ?? {}) }
  /** chunk id → gzip bytes (report.json names a chunk by its import map key, `cart.js`) */
  const gzip = new Map((o.report?.chunks ?? []).map((c) => [`chunk:${c.name.replace(/\.js$/, '')}`, c.gzip]))
  // the initial set: the route's chunks, the entry's, and what they import (graph edges only)
  /** @type {Map<string, Set<string>>} */ const memo = new Map()
  const closure = (/** @type {string} */ c) => {
    let s = memo.get(c)
    if (s) return s
    // (walked whole, then kept: in a cycle a chunk's set was kept half filled, and its route counted less, D367)
    s = new Set([c])
    for (const x of s) for (const e of g.out(x, 'imports')) if (e[2].startsWith('chunk:')) s.add(e[2])
    memo.set(c, s)
    return s
  }
  const entry = new Set(g.nodes.filter((n) => n.kind === 'chunk' && n.entry).flatMap((n) => [...closure(n.id)]))
  // the field rows inside the window, by route pattern
  /** @type {Map<string, VitalsRow[]>} */ const byRoute = new Map()
  let skipped = 0
  for (const r of o.rows ?? []) {
    if (!r || typeof r.route !== 'string' || typeof r.t !== 'number' || r.t < now - window || r.t > now) {
      skipped++
      continue
    }
    const l = byRoute.get(r.route)
    if (l) l.push(r)
    else byRoute.set(r.route, [r])
  }
  /** @type {BudgetRow[]} */ const routes = []
  const seen = new Set()
  for (const n of g.nodes) {
    if (n.kind !== 'route') continue
    const path = typeof n.path === 'string' ? n.path : n.id.slice(n.id.indexOf('#') + 1)
    const own = g.out(n.id, 'chunk').map((e) => e[2])
    /** @type {number | null} */ let size = null
    let count = 0
    if (own.length && !n.remote) {
      const set = new Set(entry)
      for (const c of own) for (const x of closure(c)) set.add(x)
      size = 0
      for (const c of set) size += gzip.get(c) ?? 0
      count = set.size
    }
    const limit = typeof n.budget === 'number' ? n.budget : null
    const rows = byRoute.get(path) ?? []
    seen.add(path)
    const field = { samples: rows.length, LCP: metric(rows, 'LCP'), INP: metric(rows, 'INP'), CLS: metric(rows, 'CLS') }
    /** @type {string[]} */ const over = []
    const build = size === null || limit === null ? null : size > limit ? 'over' : 'ok'
    if (build === 'over') over.push('build')
    /** @type {'ok' | 'over' | null} */ let fieldStatus = null
    for (const m of METRICS) {
      const v = field[m]
      if (v === null) continue
      fieldStatus ??= 'ok'
      if (v > targets[m]) over.push(m), (fieldStatus = 'over')
    }
    routes.push({ route: n.id, path, build: { gzip: size, limit, chunks: count }, field, status: { build, field: fieldStatus, over } })
  }
  const unmatched = [...byRoute].filter(([r]) => !seen.has(r)).map(([route, rows]) => ({ route, samples: rows.length }))
  /** @type {('build' | 'field')[]} */ const failed = []
  const on = o.failOn ?? null
  if ((on === 'build' || on === 'both') && routes.some((r) => r.status.build === 'over')) failed.push('build')
  if ((on === 'field' || on === 'both') && routes.some((r) => r.status.field === 'over')) failed.push('field')
  return /** @type {BudgetTable} */ (stamp('budget', {
    window: { from: now - window, to: now },
    source: o.source ?? null,
    field: o.rows ? 'ok' : 'missing',
    targets,
    routes,
    unmatched,
    skipped,
    failed,
  }))
}

/** a metric's p75 over the rows that have it */
function metric(/** @type {VitalsRow[]} */ rows, /** @type {Metric} */ m) {
  /** @type {number[]} */ const v = []
  for (const r of rows) {
    const x = r[m]
    if (typeof x === 'number' && Number.isFinite(x) && x >= 0) v.push(x)
  }
  return p75(v)
}

const kB = (/** @type {number} */ b) => (b / 1000).toFixed(2)
const ms = (/** @type {number} */ v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`)
const dash = '—'

/**
 * The table's cells, as `qatjs budget` prints them (and a panel may show them): one array per
 * route, in the columns' order, numbers formatted, missing values `—`.
 * @param {BudgetTable} t
 * @returns {{ head: string[], rows: string[][] }}
 */
export function budgetCells(t) {
  const target = `${ms(t.targets.LCP)} · ${ms(t.targets.INP)} · ${t.targets.CLS}`
  return {
    head: ['route', 'build kB', 'limit', 'p75 LCP', 'p75 INP', 'p75 CLS', 'target', 'status'],
    rows: t.routes.map((r) => [
      r.path,
      r.build.gzip === null ? dash : kB(r.build.gzip),
      r.build.limit === null ? dash : kB(r.build.limit),
      r.field.LCP === null ? dash : ms(r.field.LCP),
      r.field.INP === null ? dash : ms(r.field.INP),
      r.field.CLS === null ? dash : r.field.CLS.toFixed(2),
      target,
      r.status.over.length ? `over: ${r.status.over.join(', ')}` : r.status.build || r.status.field ? 'ok' : dash,
    ]),
  }
}

/**
 * The table as text: aligned columns, then what the field data covered.
 * @param {BudgetTable} t
 */
export function budgetText(t) {
  const { head, rows } = budgetCells(t)
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)))
  // (numbers right-aligned; the route, target and status left)
  const right = new Set([1, 2, 3, 4, 5])
  const line = (/** @type {string[]} */ r) => r.map((c, i) => (right.has(i) ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ').trimEnd()
  const L = [line(head), ...rows.map(line)]
  const days = Math.round((t.window.to - t.window.from) / DAY)
  const samples = t.routes.reduce((n, r) => n + r.field.samples, 0)
  if (t.field === 'missing') L.push('', `field: no data${t.source ? ` from ${t.source}` : ' (no endpoint: --endpoint or package.json#qat.vitals)'}: p75 columns are —`)
  else L.push('', `field: ${samples} visit${samples === 1 ? '' : 's'} in the last ${days} day${days === 1 ? '' : 's'}${t.source ? ` from ${t.source}` : ''}${t.skipped ? `, ${t.skipped} row${t.skipped === 1 ? '' : 's'} outside the window or unreadable` : ''}`)
  if (t.unmatched.length) L.push(`field routes the build does not have: ${t.unmatched.map((u) => `${u.route} (${u.samples})`).join(', ')}`)
  for (const f of t.failed) L.push(`--fail-on: ${f} over budget (${t.routes.filter((r) => r.status[f] === 'over').map((r) => r.path).join(', ')})`)
  return L.join('\n')
}

/**
 * Vitals rows from a response or file body: NDJSON (one row per line, as docs/vitals.md's
 * endpoint stores them) or a JSON array. Lines that are not JSON objects are dropped.
 * @param {string} text
 * @returns {VitalsRow[]}
 */
export function parseRows(text) {
  const s = text.trim()
  if (s.startsWith('[')) {
    try {
      const a = JSON.parse(s)
      return Array.isArray(a) ? a.filter((x) => x && typeof x === 'object') : []
    } catch {
      return []
    }
  }
  /** @type {VitalsRow[]} */ const out = []
  for (const l of s.split('\n')) {
    if (!l.trim()) continue
    try {
      const x = JSON.parse(l)
      if (x && typeof x === 'object' && !Array.isArray(x)) out.push(x)
    } catch {}
  }
  return out
}
