// visibility() (DataGrid option, Phase 11a A2): a "Columns" menu above the grid, a checkbox per
// column. Persisted when the app opts in: give it a signal it keeps — a `store({ persist })` field.
//   const ui = store({ name: 'orders-columns', state: { hidden: [] as string[] }, persist: 'local' })
//   <DataGrid use={[visibility({ hidden: ui.hidden })]} … />
import { component, signal, type QatNode, type Signal } from '@qatjs/core'
import { Menu } from '../menu/menu.qx'
import type { GridColumn, GridOption } from './types.ts'

export function visibility<T = any>(o: { hidden?: Signal<string[]>; label?: string } = {}): GridOption<T> & { hidden: Signal<string[]> } {
  const hidden = o.hidden ?? signal<string[]>([])
  const all = signal<GridColumn<T>[]>([])
  const flip = (k: string) => hidden.set(hidden().includes(k) ? hidden().filter((x) => x !== k) : [...hidden(), k])
  return {
    hidden,
    columns(cols) {
      all.set(cols)
      // (one column always stays: a grid of none is no grid)
      const shown = cols.filter((c) => !hidden().includes(c.key))
      return shown.length ? shown : cols.slice(0, 1)
    },
    bar: () =>
      component(Menu, {
        get label() {
          return o.label ?? 'Columns'
        },
        size: 'sm',
        get items() {
          return all().map((c) => ({ label: c.label, checked: !hidden().includes(c.key), onSelect: () => flip(c.key) }))
        },
      } as any) as unknown as QatNode,
  }
}
