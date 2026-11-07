// group() (DataGrid option, Phase 11a A2): the rows grouped by a column, each group a row of its own
// — a toggle with the group's value and size, and its aggregates under their columns (sum, count,
// avg, min, max) — open or closed. The groups are 10b's delta mode: over a deep store, a row that
// changes moves between groups by itself, not by a regrouping of all rows.
//   <DataGrid use={[group({ by: 'status', aggregate: { total: 'sum', id: 'count' } })]} … />
import { computed, signal, untrack, type Signal } from '@qatjs/core'
import { incremental } from '@qatjs/core/collections/delta'
import { el } from './dom.ts'
import type { GridOption } from './types.ts'

type Agg = 'sum' | 'count' | 'avg' | 'min' | 'max'
const GROUP = Symbol('group')
/** a group's own row: one per group, kept while the group is (its rows and sums are signals) */
export interface GroupRow<T> {
  [GROUP]: true
  key: string
  rows: Signal<T[]>
  values: Signal<Record<string, number>>
}
const fold = (rows: any[], key: string, a: Agg) => {
  if (a === 'count') return rows.length
  let s = a === 'min' ? Infinity : a === 'max' ? -Infinity : 0
  for (const r of rows) {
    const v = Number(r[key])
    s = a === 'min' ? Math.min(s, v) : a === 'max' ? Math.max(s, v) : s + v
  }
  return a === 'avg' ? (rows.length ? s / rows.length : 0) : s
}

export function group<T = any>(o: { by: string; aggregate?: Record<string, Agg>; open?: boolean }): GridOption<T> & { closed: Signal<string[]>; toggle(key: string): void } {
  // (the groups closed — or, with `open: false`, the ones opened)
  const flipped = signal<string[]>([])
  const isOpen = (k: string) => flipped().includes(k) !== (o.open ?? true)
  const toggle = (k: string) => flipped.set(flipped().includes(k) ? flipped().filter((x) => x !== k) : [...flipped(), k])
  return {
    closed: flipped,
    toggle,
    rows(src) {
      const groups = incremental<Record<string, T[]>>(src, [], [5, (r: any) => r[o.by]])
      const heads = new Map<string, GroupRow<T>>()
      return computed(() => {
        const g = groups()
        const out: any[] = []
        for (const key in g) {
          const rows = g[key]
          let h = heads.get(key)
          if (!h) heads.set(key, (h = { [GROUP]: true, key, rows: signal(rows), values: signal({}) }))
          const values: Record<string, number> = {}
          for (const c in o.aggregate ?? {}) values[c] = fold(rows, c, o.aggregate![c])
          // (a group's row is the same while it is: its count and sums written only when they change)
          untrack(() => {
            h.rows.set(rows)
            if (Object.keys(values).some((c) => values[c] !== h.values()[c])) h.values.set(values)
          })
          out.push(h)
          if (isOpen(key)) for (const r of rows) out.push(r)
        }
        return out
      })
    },
    row: {
      is: (r) => !!r?.[GROUP],
      label: (r: GroupRow<T>) =>
        el('<button type="button" class="ui-grid-toggle"></button>', { click: () => toggle(r.key) }, () => `${isOpen(r.key) ? '▾' : '▸'} ${r.key} (${r.rows().length})`, { 'aria-expanded': () => String(isOpen(r.key)) }),
      cell: (r: GroupRow<T>, c) => () => {
        const v = r.values()[c.key]
        return v === undefined ? '' : c.format ? c.format(v) : String(+v.toFixed(2))
      },
    },
  }
}
