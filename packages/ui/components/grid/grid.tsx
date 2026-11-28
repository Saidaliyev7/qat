// <DataGrid> (qat/ui, 9b B2 wave 2), the .tsx twin of grid.qx: the same component, the same output.
import { For, If, derived, emits, mount, shallow, state, watch, type Events, type QatNode } from '@qatjs/core'
import '../_core/core.css'
import '../table/table.css'
import './grid.css'
import { say } from '../_core/core.ts'
import { virtual } from '../virtual/virtual.ts'

import type { GridApi, GridColumn, GridOption, GridSort } from './types.ts'
export type { GridApi, GridColumn, GridOption, GridSort } from './types.ts'

const compare = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''))
/** what the options give, sorted out once (an object: never read as a signal) */
const parts = <T,>(use: GridOption<T>[]) => ({
  use,
  sorter: use.find((o) => o.sort)?.sort,
  special: use.find((o) => o.row)?.row,
  bars: use.filter((o) => o.bar),
  heads: use.filter((o) => o.head),
})
/** rows drawn beyond the view on each side */
const OVERSCAN = 6
const HEAD = 40

export default function DataGrid<T extends Record<string, any>>(
  props: {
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
    /** options, each its own module (grid/options/): reorder, pin, visibility, group, facets, multiSort, density, csv */
    use?: GridOption<T>[]
  } & Events<{ 'update:selected': string[]; 'update:sort': GridSort; activate: string; resize: [string, number] }>,
) {
  const emit = emits<{
    'update:selected': string[]
    'update:sort': GridSort
    activate: string
    resize: [string, number]
  }>()
  const picked = shallow<string[]>(props.selected ?? [])
  watch(
    () => props.selected,
    (v) => picked.set(v ?? []),
  )
  const order = shallow<GridSort>(props.sort ?? null)
  watch(
    () => props.sort,
    (v) => order.set(v ?? null),
  )
  const widths = shallow<Record<string, number>>({})
  // (the active cell: its row in the sorted rows, -1 for the header; its column, the check column first)
  const ar = state(-1)
  const ac = state(0)
  let scroller!: HTMLDivElement
  const density = shallow<'comfortable' | 'compact'>(props.density ?? 'comfortable')
  watch(
    () => props.density,
    (d) => density.set(d ?? 'comfortable'),
  )
  // the options (Phase 11a A2): columns through each one's `columns`, rows through each one's stage
  const opt = { ...parts(props.use ?? []) }
  const sorted = derived(() =>
    !order() || props.manualSort || opt.sorter
      ? (props.rows ?? [])
      : [...(props.rows ?? [])].sort(
          (a, b) => compare(a[order()!.key], b[order()!.key]) * (order()!.dir === 'asc' ? 1 : -1),
        ),
  )
  const api: GridApi<T> = {
    columns: () => cols(),
    rows: () => shown(),
    data: () => data(),
    source: () => sorted(),
    density: density,
    label: props.label,
    rowKey: props.rowKey,
    width: (c) => width(c),
  }
  const cols = derived(() => opt.use.reduce((c, o) => (o.columns ? o.columns(c, api) : c), props.columns ?? []))
  const pipe = opt.use.reduce(
    (src, o) => (o.rows ? o.rows(src, api) : src),
    () => sorted(),
  )
  const shown = derived(() => pipe())
  const data = derived(() => (opt.special ? shown().filter((r) => !opt.special!.is(r)) : shown()))
  // (no row: the active one is past the rows there are now — they were filtered while it had the focus)
  const keyOf = (r: any) => (!r || opt.special?.is(r) ? '' : props.rowKey(r))
  const rh = () => (density() === 'compact' ? 36 : 44)
  const v = virtual(() => shown(), { size: rh, overscan: OVERSCAN, view: (props.height ?? 400) - HEAD })
  mount(() => v.attach(scroller))
  const view = derived(() => (props.height ?? 400) - HEAD)
  const extra = derived(() => (props.selectable ? 1 : 0))
  // (the one Tab stop: the active cell while its row is drawn, else the first drawn row's)
  const stop = derived(() => (ar() < 0 || (ar() >= v.first && ar() < v.last) ? ar() : v.first))
  const all = derived(() => data().length > 0 && data().every((r) => picked().includes(props.rowKey(r))))
  const width = (c: GridColumn<T>) => widths()[c.key] ?? c.width ?? 160
  const pick = (next: string[]) => {
    picked.set(next)
    emit('update:selected', next)
  }
  const toggle = (k: string) => pick(picked().includes(k) ? picked().filter((x) => x !== k) : [...picked(), k])
  const sortBy = (key: string, add = false) => {
    if (opt.sorter) return opt.sorter.toggle(key, add)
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
    ac.set(Math.max(0, Math.min(c, cols().length + extra() - 1)))
    if (ar() >= 0) v.scrollTo(ar())
    scroller.querySelector<HTMLElement>(`[data-cell="${ar()}:${ac()}"]`)?.focus()
  }
  const key = (e: KeyboardEvent) => {
    const k = e.key
    const page = Math.max(1, Math.floor(view() / rh()) - 1)
    const col = cols()[ac() - extra()]
    if (ar() < 0 && col && opt.use.some((o) => o.key?.(e, col, api))) return e.preventDefault()
    if (k === 'Enter' && ar() < 0 && col?.sortable) return (e.preventDefault(), sortBy(col.key))
    if (k === 'Enter' && ar() >= 0 && keyOf(shown()[ar()]))
      return (e.preventDefault(), emit('activate', keyOf(shown()[ar()])))
    if (k === ' ' && ar() >= 0 && props.selectable && keyOf(shown()[ar()]))
      return (e.preventDefault(), toggle(keyOf(shown()[ar()])))
    if (e.shiftKey && ar() < 0 && col && (k === 'ArrowLeft' || k === 'ArrowRight'))
      return (e.preventDefault(), setWidth(col.key, width(col) + (k === 'ArrowLeft' ? -16 : 16)))
    const to: [number, number] | null =
      k === 'ArrowDown'
        ? [ar() + 1, ac()]
        : k === 'ArrowUp'
          ? [ar() - 1, ac()]
          : k === 'ArrowRight'
            ? [ar(), ac() + 1]
            : k === 'ArrowLeft'
              ? [ar(), ac() - 1]
              : k === 'PageDown'
                ? [Math.max(0, ar() + page), ac()]
                : k === 'PageUp'
                  ? [Math.max(0, ar() - page), ac()]
                  : k === 'Home'
                    ? e.ctrlKey
                      ? [-1, 0]
                      : [ar(), 0]
                    : k === 'End'
                      ? e.ctrlKey
                        ? [shown().length - 1, 999]
                        : [ar(), 999]
                      : null
    if (to) (e.preventDefault(), go(...to))
  }
  // (a column's width when its drag started: one drag at a time)
  let base = 0
  const dragged = (d: { phase: string; dx: number }, c: GridColumn<T>) =>
    d.phase === 'start' ? (base = width(c)) : setWidth(c.key, base + d.dx)
  return (
    <div class={`ui-grid-outer ui-density-${density()}`}>
      <If when={opt.bars.length}>
        <div class="ui-grid-bar">{opt.bars.map((o) => o.bar!(api))}</div>
      </If>
      <div ref={scroller} class="ui-grid-wrap" style:height={(props.height ?? 400) + 'px'}>
        <table
          role="grid"
          class="ui-table ui-grid"
          aria-label={props.label}
          aria-rowcount={shown().length + 1}
          aria-colcount={cols().length + extra()}
          aria-multiselectable={props.selectable ? 'true' : undefined}
          on:keydown={key}
        >
          <colgroup>
            <If when={props.selectable}>
              <col style:width="44px" />
            </If>
            <For each={cols()}>{(c) => <col style:width={width(c) + 'px'} />}</For>
          </colgroup>
          <thead>
            <tr aria-rowindex="1">
              <If when={props.selectable}>
                <th
                  role="columnheader"
                  style:width="44px"
                  class="ui-col-check"
                  data-cell="-1:0"
                  tabindex={stop() === -1 && ac() === 0 ? '0' : '-1'}
                  on:focus={() => (ar.set(-1), ac.set(0))}
                >
                  <input
                    type="checkbox"
                    class="ui-table-check"
                    tabindex="-1"
                    aria-label={say('selectAll', 'Select all rows')}
                    checked={all()}
                    on:change={(e, el, v) => pick(v ? data().map(props.rowKey) : [])}
                  />
                </th>
              </If>
              <For each={cols()}>
                {(c, i) => (
                  <th
                    role="columnheader"
                    style:width={width(c) + 'px'}
                    data-pin={c.pin}
                    style:left={c.pin === 'left' ? c.at + 'px' : undefined}
                    style:right={c.pin === 'right' ? c.at + 'px' : undefined}
                    class:ui-pin-edge={c.edge}
                    class:ui-num={c.align === 'end'}
                    data-cell={`-1:${i() + extra()}`}
                    tabindex={stop() === -1 && ac() === i() + extra() ? '0' : '-1'}
                    aria-sort={
                      c.sortable
                        ? opt.sorter
                          ? opt.sorter.dir(c.key)
                          : order()?.key === c.key
                            ? order()!.dir === 'asc'
                              ? 'ascending'
                              : 'descending'
                            : 'none'
                        : undefined
                    }
                    on:focus={() => (ar.set(-1), ac.set(i() + extra()))}
                    on:click={(e) =>
                      c.sortable &&
                      !(e.target as Element).closest('.ui-grid-resize, .ui-grid-extra') &&
                      sortBy(c.key, e.shiftKey)
                    }
                  >
                    <span class="ui-grid-head">
                      {c.label}
                      <If when={c.sortable && !opt.sorter}>
                        <svg
                          viewBox="0 0 20 20"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          class:ui-sort-desc={order()?.key === c.key && order()!.dir === 'desc'}
                          class:ui-sort-off={order()?.key !== c.key}
                        >
                          <path d="M6 12l4-4 4 4"></path>
                        </svg>
                      </If>
                    </span>
                    <If when={opt.heads.length}>
                      <span class="ui-grid-extra">{opt.heads.map((o) => o.head!(c, api))}</span>
                    </If>
                    <span class="ui-grid-resize" aria-hidden="true" on:drag={(d) => dragged(d, c)}></span>
                  </th>
                )}
              </For>
            </tr>
          </thead>
          <tbody style:height={shown().length ? v.total + 'px' : undefined}>
            <If
              when={!shown().length}
              fallback={
                <>
                  <For each={v}>
                    {(row, k) => (
                      // qat-ignore QX-A11Y-CLICK — a row click is the mouse's shortcut; the keys are the grid's (Space selects)
                      <tr
                        aria-rowindex={k() + 2}
                        aria-selected={
                          props.selectable && keyOf(row())
                            ? picked().includes(keyOf(row()))
                              ? 'true'
                              : 'false'
                            : undefined
                        }
                        data-selected={keyOf(row()) && picked().includes(keyOf(row())) ? '' : undefined}
                        class:ui-grid-group={!keyOf(row())}
                        on:click={(e) =>
                          props.selectable &&
                          keyOf(row()) &&
                          !(e.target as Element).closest('a, button, input, select, textarea') &&
                          toggle(keyOf(row()))
                        }
                      >
                        <If when={props.selectable}>
                          <td
                            style:width="44px"
                            class="ui-col-check"
                            data-cell={`${k()}:0`}
                            tabindex={stop() === k() && ac() === 0 ? '0' : '-1'}
                            on:focus={() => (ar.set(k()), ac.set(0))}
                          >
                            <If when={keyOf(row())}>
                              <input
                                type="checkbox"
                                class="ui-table-check"
                                tabindex="-1"
                                aria-label={say('selectRow', 'Select {name}', {
                                  name: String(row()[cols()[0]?.key] ?? keyOf(row())),
                                })}
                                checked={picked().includes(keyOf(row()))}
                                on:change={() => toggle(keyOf(row()))}
                              />
                            </If>
                          </td>
                        </If>
                        <For each={cols()}>
                          {(c, i) => (
                            <td
                              style:width={width(c) + 'px'}
                              data-pin={c.pin}
                              style:left={c.pin === 'left' ? c.at + 'px' : undefined}
                              style:right={c.pin === 'right' ? c.at + 'px' : undefined}
                              class:ui-pin-edge={c.edge}
                              class:ui-num={c.align === 'end'}
                              class:ui-mono={c.mono}
                              data-cell={`${k()}:${i() + extra()}`}
                              tabindex={stop() === k() && ac() === i() + extra() ? '0' : '-1'}
                              on:focus={() => (ar.set(k()), ac.set(i() + extra()))}
                            >
                              {opt.special && opt.special.is(row())
                                ? i() === 0
                                  ? opt.special.label(row(), api)
                                  : opt.special.cell(row(), c)
                                : c.cell
                                  ? c.cell(row())
                                  : c.format
                                    ? c.format(row()[c.key])
                                    : String(row()[c.key] ?? '')}
                            </td>
                          )}
                        </For>
                      </tr>
                    )}
                  </For>
                </>
              }
            >
              <tr>
                <td colspan={cols().length + extra()} class="ui-table-state">
                  {props.empty ?? say('nothingYet', 'Nothing here yet')}
                </td>
              </tr>
            </If>
          </tbody>
        </table>
      </div>
      <If when={props.selectable && picked().length}>
        <p class="ui-table-foot" role="status">
          {say('selected', '{n} selected', { n: picked().length })}
        </p>
      </If>
    </div>
  )
}
