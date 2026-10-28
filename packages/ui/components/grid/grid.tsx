// <DataGrid> (qat/ui, 9b B2 wave 2), the .tsx twin of grid.qx: the same component, the same output.
import { For, If, derived, emits, shallow, state, watch, withModifiers, type Events, type QatNode } from 'qat'
import '../_core/core.css'
import '../table/table.css'
import './grid.css'
import { say } from '../_core/core.ts'

export interface GridColumn<T> {
  key: string
  label: string
  align?: 'start' | 'end'
  mono?: boolean
  sortable?: boolean
  /** px; 160 by default */
  width?: number
  /** the cell's content (the row's `key` field, as text, without it) */
  cell?: (row: T) => QatNode
}
export type GridSort = { key: string; dir: 'asc' | 'desc' } | null

const compare = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? '')))
/** rows drawn beyond the view on each side */
const OVERSCAN = 6
const HEAD = 40

export default function DataGrid<T extends Record<string, any>>(props: {
  label: string
  columns: GridColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  height?: number
  density?: 'comfortable' | 'compact'
  selectable?: boolean
  selected?: string[]
  sort?: GridSort
  /** the rows come sorted (the server sorts): emit update:sort, do not sort here */
  manualSort?: boolean
  empty?: QatNode
} & Events<{ 'update:selected': string[]; 'update:sort': GridSort; activate: string; resize: [string, number] }>) {
  const emit = emits<{ 'update:selected': string[]; 'update:sort': GridSort; activate: string; resize: [string, number] }>()
  const picked = shallow<string[]>(props.selected ?? [])
  watch(() => props.selected, (v) => picked.set(v ?? []))
  const order = shallow<GridSort>(props.sort ?? null)
  watch(() => props.sort, (v) => order.set(v ?? null))
  const widths = shallow<Record<string, number>>({})
  const top = state(0)
  // (the active cell: its row in the sorted rows, -1 for the header; its column, the check column first)
  const ar = state(-1)
  const ac = state(0)
  let scroller!: HTMLDivElement
  const shown = derived(() => (!order() || props.manualSort ? props.rows : [...props.rows].sort((a, b) => compare(a[order()!.key], b[order()!.key]) * (order()!.dir === 'asc' ? 1 : -1))))
  const rh = derived(() => (props.density === 'compact' ? 36 : 44))
  const view = derived(() => (props.height ?? 400) - HEAD)
  const first = derived(() => Math.max(0, Math.floor(top() / rh()) - OVERSCAN))
  const last = derived(() => Math.min(shown().length, Math.ceil((top() + view()) / rh()) + OVERSCAN))
  const win = derived(() => shown().slice(first(), last()))
  const extra = derived(() => (props.selectable ? 1 : 0))
  // (the one Tab stop: the active cell while its row is drawn, else the first drawn row's)
  const stop = derived(() => (ar() < 0 || (ar() >= first() && ar() < last()) ? ar() : first()))
  const all = derived(() => shown().length > 0 && shown().every((r) => picked().includes(props.rowKey(r))))
  const width = (c: GridColumn<T>) => widths()[c.key] ?? c.width ?? 160
  const pick = (next: string[]) => {
    picked.set(next)
    emit('update:selected', next)
  }
  const toggle = (k: string) => pick(picked().includes(k) ? picked().filter((x) => x !== k) : [...picked(), k])
  const sortBy = (key: string) => {
    order.set(order()?.key === key && order()!.dir === 'asc' ? { key, dir: 'desc' } : { key, dir: 'asc' })
    emit('update:sort', order())
  }
  const setWidth = (key: string, px: number) => {
    widths.set({ ...widths(), [key]: Math.max(48, Math.round(px)) })
    emit('resize', key, widths()[key])
  }
  /** make cell (r, c) the active one: scroll its row into view, then focus it */
  const go = (r: number, c: number) => {
    ar.set(Math.max(-1, Math.min(r, shown().length - 1)))
    ac.set(Math.max(0, Math.min(c, props.columns.length + extra() - 1)))
    if (ar() >= 0) {
      const y = ar() * rh()
      const to = y < top() ? y : y + rh() > top() + view() ? y + rh() - view() : top()
      if (to !== top()) top.set(to), (scroller.scrollTop = to)
    }
    scroller.querySelector<HTMLElement>(`[data-cell="${ar()}:${ac()}"]`)?.focus()
  }
  const key = (e: KeyboardEvent) => {
    const k = e.key
    const page = Math.max(1, Math.floor(view() / rh()) - 1)
    const col = props.columns[ac() - extra()]
    if (k === 'Enter' && ar() < 0 && col?.sortable) return e.preventDefault(), sortBy(col.key)
    if (k === 'Enter' && ar() >= 0) return e.preventDefault(), emit('activate', props.rowKey(shown()[ar()]))
    if (k === ' ' && ar() >= 0 && props.selectable) return e.preventDefault(), toggle(props.rowKey(shown()[ar()]))
    if (e.shiftKey && ar() < 0 && col && (k === 'ArrowLeft' || k === 'ArrowRight')) return e.preventDefault(), setWidth(col.key, width(col) + (k === 'ArrowLeft' ? -16 : 16))
    const to: [number, number] | null =
      k === 'ArrowDown' ? [ar() + 1, ac()] : k === 'ArrowUp' ? [ar() - 1, ac()] : k === 'ArrowRight' ? [ar(), ac() + 1] : k === 'ArrowLeft' ? [ar(), ac() - 1]
      : k === 'PageDown' ? [Math.max(0, ar() + page), ac()] : k === 'PageUp' ? [Math.max(0, ar() - page), ac()]
      : k === 'Home' ? (e.ctrlKey ? [-1, 0] : [ar(), 0]) : k === 'End' ? (e.ctrlKey ? [shown().length - 1, 999] : [ar(), 999]) : null
    if (to) e.preventDefault(), go(...to)
  }
  // (a column's width when its drag started: one drag at a time)
  let base = 0
  const dragged = (d: { phase: string; dx: number }, c: GridColumn<T>) => (d.phase === 'start' ? (base = width(c)) : setWidth(c.key, base + d.dx))
  return (
    <div class={`ui-grid-outer ui-density-${props.density ?? 'comfortable'}`}>
      <div ref={scroller} class="ui-grid-wrap" style:height={(props.height ?? 400) + 'px'} on:scroll={withModifiers((e: Event, el: HTMLDivElement) => top.set(el.scrollTop), ['passive', 'throttle:16'])}>
        <table
          role="grid"
          class="ui-table ui-grid"
          aria-label={props.label}
          aria-rowcount={shown().length + 1}
          aria-colcount={props.columns.length + extra()}
          aria-multiselectable={props.selectable ? 'true' : undefined}
          on:keydown={key}
        >
          <colgroup>
            <If when={props.selectable}><col style:width="44px" /></If>
            <For each={props.columns}>{(c) => <col style:width={width(c) + 'px'} />}</For>
          </colgroup>
          <thead>
            <tr aria-rowindex="1">
              <If when={props.selectable}>
                <th role="columnheader" class="ui-col-check" data-cell="-1:0" tabindex={stop() === -1 && ac() === 0 ? '0' : '-1'} on:focus={() => (ar.set(-1), ac.set(0))}>
                  <input type="checkbox" class="ui-table-check" tabindex="-1" aria-label={say('selectAll', 'Select all rows')} checked={all()} on:change={(e, el, v) => pick(v ? shown().map(props.rowKey) : [])} />
                </th>
              </If>
              <For each={props.columns}>
                {(c, i) => (
                  <th
                    role="columnheader"
                    class:ui-num={c.align === 'end'}
                    data-cell={`-1:${i() + extra()}`}
                    tabindex={stop() === -1 && ac() === i() + extra() ? '0' : '-1'}
                    aria-sort={c.sortable ? (order()?.key === c.key ? (order()!.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                    on:focus={() => (ar.set(-1), ac.set(i() + extra()))}
                    on:click={(e) => c.sortable && !(e.target as Element).closest('.ui-grid-resize') && sortBy(c.key)}
                  >
                    <span class="ui-grid-head">
                      {c.label}
                      <If when={c.sortable}>
                        <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" class:ui-sort-desc={order()?.key === c.key && order()!.dir === 'desc'} class:ui-sort-off={order()?.key !== c.key}><path d="M6 12l4-4 4 4"></path></svg>
                      </If>
                    </span>
                    <span class="ui-grid-resize" aria-hidden="true" on:drag={(d) => dragged(d, c)}></span>
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody>
            <If
              when={!shown().length}
              fallback={
                <>
                  <tr class="ui-grid-pad" aria-hidden="true" style:height={first() * rh() + 'px'}></tr>
                  <For each={win()} key={(row) => props.rowKey(row)}>
                    {(row, k) => (
                      // qat-ignore QX-A11Y-CLICK — a row click is the mouse's shortcut; the keys are the grid's (Space selects)
                      <tr
                        aria-rowindex={first() + k() + 2}
                        aria-selected={props.selectable ? (picked().includes(props.rowKey(row())) ? 'true' : 'false') : undefined}
                        data-selected={picked().includes(props.rowKey(row())) ? '' : undefined}
                        on:click={(e) => props.selectable && !(e.target as Element).closest('a, button, input, select, textarea') && toggle(props.rowKey(row()))}
                      >
                        <If when={props.selectable}>
                          <td class="ui-col-check" data-cell={`${first() + k()}:0`} tabindex={stop() === first() + k() && ac() === 0 ? '0' : '-1'} on:focus={() => (ar.set(first() + k()), ac.set(0))}>
                            <input type="checkbox" class="ui-table-check" tabindex="-1" aria-label={`Select ${String(row()[props.columns[0]?.key] ?? props.rowKey(row()))}`} checked={picked().includes(props.rowKey(row()))} on:change={() => toggle(props.rowKey(row()))} />
                          </td>
                        </If>
                        <For each={props.columns}>
                          {(c, i) => (
                            <td
                              class:ui-num={c.align === 'end'}
                              class:ui-mono={c.mono}
                              data-cell={`${first() + k()}:${i() + extra()}`}
                              tabindex={stop() === first() + k() && ac() === i() + extra() ? '0' : '-1'}
                              on:focus={() => (ar.set(first() + k()), ac.set(i() + extra()))}
                            >
                              {c.cell ? c.cell(row()) : String(row()[c.key] ?? '')}
                            </td>
                          )}
                        </For>
                      </tr>
                    )}
                  </For>
                  <tr class="ui-grid-pad" aria-hidden="true" style:height={(shown().length - last()) * rh() + 'px'}></tr>
                </>
              }
            >
              <tr><td colspan={props.columns.length + extra()} class="ui-table-state">{props.empty ?? say('nothingYet', 'Nothing here yet')}</td></tr>
            </If>
          </tbody>
        </table>
      </div>
      <If when={props.selectable && picked().length}><p class="ui-table-foot" role="status">{say('selected', '{n} selected', { n: picked().length })}</p></If>
    </div>
  )
}
