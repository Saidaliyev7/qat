// pin() (DataGrid option, Phase 11a A2): columns pinned to the left or right edge — they stay while
// the grid scrolls sideways (sticky), with a shadow at the edge of the pinned ones.
//   <DataGrid use={[pin({ left: ['id'], right: ['total'] })]} … />    p.left.set([…]) changes them
import { signal, type Signal } from '@qatjs/core'
import type { GridColumn, GridOption } from './types.ts'

export function pin<T = any>(o: { left?: string[]; right?: string[] } = {}): GridOption<T> & { left: Signal<string[]>; right: Signal<string[]> } {
  const left = signal(o.left ?? [])
  const right = signal(o.right ?? [])
  return {
    left,
    right,
    columns(cols, api) {
      const L = left().map((k) => cols.find((c) => c.key === k)).filter(Boolean) as GridColumn<T>[]
      const R = right().map((k) => cols.find((c) => c.key === k)).filter(Boolean) as GridColumn<T>[]
      const rest = cols.filter((c) => !L.includes(c) && !R.includes(c))
      let x = 0
      const l = L.map((c, i) => ((x += i ? api.width(L[i - 1]) : 0), { ...c, pin: 'left' as const, at: x, edge: i === L.length - 1 }))
      let y = 0
      const r = R.map((c, i) => ({ ...c, pin: 'right' as const, edge: i === 0 })).reverse().map((c, i, all) => ((y += i ? api.width(all[i - 1]) : 0), { ...c, at: y })).reverse()
      return [...l, ...rest, ...r]
    },
  }
}
