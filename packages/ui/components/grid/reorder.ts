// reorder() (DataGrid option, Phase 11a A2): columns in the order the user gives them — dragged by a
// header's grip (9b's on:drag), or by keyboard: Alt+Shift+←/→ on a header cell moves its column.
//   <DataGrid use={[reorder()]} … />          reorder({ order: ['total', 'id'] }) starts so
import { signal, type Signal } from '@qatjs/core'
import { drag } from '@qatjs/core/events'
import { el } from './dom.ts'
import type { GridColumn, GridOption } from './types.ts'

export function reorder<T = any>(o: { order?: string[] } = {}): GridOption<T> & { order: Signal<string[]>; move(key: string, by: number): void } {
  const order = signal<string[]>(o.order ?? [])
  let shown: GridColumn<T>[] = []
  const move = (key: string, by: number) => {
    const keys = shown.map((c) => c.key)
    const i = keys.indexOf(key)
    const j = Math.max(0, Math.min(keys.length - 1, i + by))
    if (i < 0 || i === j) return
    keys.splice(j, 0, ...keys.splice(i, 1))
    order.set(keys)
  }
  return {
    order,
    move,
    columns(cols) {
      const at = (k: string) => {
        const i = order().indexOf(k)
        return i < 0 ? order().length + cols.findIndex((c) => c.key === k) : i
      }
      return (shown = [...cols].sort((a, b) => at(a.key) - at(b.key)))
    },
    head(c, api) {
      // (a drag past half of the next column's width moves this one past it; the drag goes on from there)
      let used = 0
      const grip = el('<span class="ui-grid-grip" aria-hidden="true"></span>')
      drag(grip, (d: { phase: string; dx: number }) => {
        if (d.phase === 'start') return void (used = 0)
        const by = Math.sign(d.dx - used)
        const next = shown[shown.findIndex((x) => x.key === c.key) + by]
        if (by && next && Math.abs(d.dx - used) > api.width(next) / 2) (used += by * api.width(next)), move(c.key, by)
      })
      return grip
    },
    key(e, c) {
      if (!e.altKey || !e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return false
      move(c.key, e.key === 'ArrowLeft' ? -1 : 1)
      return true
    },
  }
}
