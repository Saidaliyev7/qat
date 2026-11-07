// SPDX-License-Identifier: MIT
import type { Graph } from './index.js'

export type Metric = 'LCP' | 'INP' | 'CLS'
/** a stored @qatjs/vitals beacon: its route and metrics, and when it arrived (`t`, ms since the epoch) */
export interface VitalsRow {
  t?: number
  route: string
  LCP?: number
  INP?: number
  CLS?: number
  TTFB?: number
}
export interface BudgetRow {
  /** the route's graph id (`src/routes.js#/checkout`) */
  route: string
  /** its pattern (`/checkout`), what the field rows are keyed by */
  path: string
  /** `gzip`: the initial chunk set's size (null: no chunks of this build, a remote's route); `limit`: `page(p, { budget })` */
  build: { gzip: number | null; limit: number | null; chunks: number }
  /** p75 per metric over the window's rows that have it (null: none) */
  field: { samples: number; LCP: number | null; INP: number | null; CLS: number | null }
  /** null: nothing to compare; `over`: 'build' and the metrics over their targets */
  status: { build: 'ok' | 'over' | null; field: 'ok' | 'over' | null; over: ('build' | Metric)[] }
}
/** schema `budget` v1 (@qatjs/schemas) */
export interface BudgetTable {
  $schema: 'https://qat.dev/schema/budget/v1.json'
  version: 1
  window: { from: number; to: number }
  source: string | null
  field: 'ok' | 'missing'
  targets: Record<Metric, number>
  routes: BudgetRow[]
  unmatched: { route: string; samples: number }[]
  skipped: number
  failed: ('build' | 'field')[]
}
export declare const DAY: number
export declare const METRICS: readonly Metric[]
/** the default targets: LCP 2500 ms, INP 200 ms, CLS 0.1 */
export declare const TARGETS: Readonly<Record<Metric, number>>
/** nearest-rank p75, or null for no values */
export declare function p75(values: number[]): number | null
/** the table (pure: the devtools Routes panel calls it with what it fetched) */
export declare function budgetTable(o: {
  graph: Graph | object
  report?: { chunks?: { name: string; gzip: number }[] } | null
  rows?: VitalsRow[] | null
  now?: number
  window?: number
  targets?: Partial<Record<Metric, number>>
  source?: string | null
  failOn?: 'build' | 'field' | 'both' | null
}): BudgetTable
/** the cells as printed: missing values '—' */
export declare function budgetCells(t: BudgetTable): { head: string[]; rows: string[][] }
/** the table as aligned text, with the field coverage below it */
export declare function budgetText(t: BudgetTable): string
/** rows from NDJSON or a JSON array */
export declare function parseRows(text: string): VitalsRow[]
