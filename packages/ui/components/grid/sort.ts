// multiSort() (DataGrid option, Phase 11a A2): sorting by several columns. A header's click sorts
// by it alone (ascending, then descending); Shift+click adds it after the others (again: flips it,
// a third time: removes it). Each sorted header shows its direction and, with more than one, its
// priority (a badge: 1, 2, …); aria-sort says the direction.
//   <DataGrid use={[multiSort({ sort: [{ key: 'status', dir: 'asc' }] })]} … />
import { computed, signal, type Signal } from '@qatjs/core'
import { el } from './dom.ts'
import type { GridOption } from './types.ts'

type By = { key: string; dir: 'asc' | 'desc' }
const compare = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? '')))

export function multiSort<T = any>(o: { sort?: By[] } = {}): GridOption<T> & { by: Signal<By[]> } {
  const by = signal<By[]>(o.sort ?? [])
  const find = (k: string) => by().findIndex((s) => s.key === k)
  return {
    by,
    sort: {
      toggle(key, add) {
        const i = find(key)
        const s = by()[i]
        if (!add) return by.set([{ key, dir: s && by().length === 1 && s.dir === 'asc' ? 'desc' : 'asc' }])
        if (!s) return by.set([...by(), { key, dir: 'asc' }])
        by.set(s.dir === 'asc' ? by().map((x, j) => (j === i ? { key, dir: 'desc' } : x)) : by().filter((_, j) => j !== i))
      },
      dir: (key) => {
        const s = by()[find(key)]
        return s ? (s.dir === 'asc' ? 'ascending' : 'descending') : 'none'
      },
    },
    rows: (src) => {
      const sorted = computed(() => {
        const keys = by()
        const rows = src()
        // (stable: equal rows keep their order)
        return keys.length ? rows.map((r, i) => [r, i] as const).sort(([a, i], [b, j]) => keys.reduce((d, s) => d || compare(a[s.key], b[s.key]) * (s.dir === 'asc' ? 1 : -1), 0) || i - j).map(([r]) => r) : rows
      })
      return sorted
    },
    head: (c) =>
      el('<span class="ui-sort-badge" aria-hidden="true"></span>', {}, () => {
        const i = find(c.key)
        if (i < 0) return ''
        return (by()[i].dir === 'asc' ? '▲' : '▼') + (by().length > 1 ? String(i + 1) : '')
      }),
  }
}
