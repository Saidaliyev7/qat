// <Table> (qat/ui, 9b B2), the .tsx twin of table.qx: the same component, the same output.
import { For, If, derived, effect, emits, mount, shallow, watch, type Events, type QatNode } from '@qatjs/core'
import '../_core/core.css'
import './table.css'
import { say } from '../_core/core.ts'
import { virtual } from '../virtual/virtual.ts'

export interface Column<T> {
  key: string
  label: string
  align?: 'start' | 'end'
  mono?: boolean
  sortable?: boolean
  width?: string
  /** the cell's content (the row's `key` field, as text, without it) */
  cell?: (row: T) => QatNode
}
export type Sort = { key: string; dir: 'asc' | 'desc' } | null

const compare = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''))

export default function Table<T extends Record<string, any>>(
  props: {
    label: string
    columns: Column<T>[]
    rows: T[]
    rowKey: (row: T) => string
    selectable?: boolean
    selected?: string[]
    sort?: Sort
    /** the rows come sorted (the server sorts): emit update:sort, do not sort here */
    manualSort?: boolean
    density?: 'comfortable' | 'compact'
    /** px: the body scrolls within it, and only the rows in view are drawn (many rows) */
    height?: number
    actions?: (row: T) => QatNode
    actionsLabel?: string
    loading?: boolean
    empty?: QatNode
    error?: QatNode
  } & Events<{ 'update:selected': string[]; 'update:sort': Sort }>,
) {
  const emit = emits<{ 'update:selected': string[]; 'update:sort': Sort }>()
  const picked = shallow<string[]>(props.selected ?? [])
  watch(
    () => props.selected,
    (v) => picked.set(v ?? []),
  )
  const order = shallow<Sort>(props.sort ?? null)
  watch(
    () => props.sort,
    (v) => order.set(v ?? null),
  )
  const shown = derived(() =>
    !order() || props.manualSort
      ? (props.rows ?? [])
      : [...(props.rows ?? [])].sort(
          (a, b) => compare(a[order()!.key], b[order()!.key]) * (order()!.dir === 'asc' ? 1 : -1),
        ),
  )
  const all = derived(() => shown().length > 0 && shown().every((r) => picked().includes(props.rowKey(r))))
  const some = derived(() => !all() && shown().some((r) => picked().includes(props.rowKey(r))))
  let head!: HTMLInputElement
  effect(() => head && (head.indeterminate = some()))
  const v = virtual(() => shown(), { size: props.density === 'compact' ? 36 : 44, view: (props.height ?? 0) - 40 })
  let scroller!: HTMLDivElement
  mount(() => props.height && v.attach(scroller))
  const span = () => (props.columns ?? []).length + (props.selectable ? 1 : 0) + (props.actions ? 1 : 0)
  const pick = (next: string[]) => {
    picked.set(next)
    emit('update:selected', next)
  }
  const toggle = (k: string) => pick(picked().includes(k) ? picked().filter((x) => x !== k) : [...picked(), k])
  const sortBy = (key: string) => {
    order.set(order()?.key === key && order()!.dir === 'asc' ? { key, dir: 'desc' } : { key, dir: 'asc' })
    emit('update:sort', order())
  }
  return (
    <div
      ref={scroller}
      class={`ui-table-wrap ui-density-${props.density ?? 'comfortable'}`}
      class:ui-table-virtual={!!props.height}
      style:height={props.height ? props.height + 'px' : undefined}
    >
      <table
        class="ui-table"
        aria-busy={props.loading ? 'true' : undefined}
        aria-rowcount={props.height ? shown().length + 1 : undefined}
      >
        <caption class="ui-sr-only">{props.label}</caption>
        <thead>
          <tr>
            <If when={props.selectable}>
              <th scope="col" class="ui-col-check">
                <input
                  ref={head}
                  type="checkbox"
                  class="ui-table-check"
                  aria-label={say('selectAll', 'Select all rows')}
                  checked={all()}
                  on:change={(e, el, v) => pick(v ? shown().map(props.rowKey) : [])}
                />
              </th>
            </If>
            <For each={props.columns ?? []}>
              {(c) => (
                <th
                  scope="col"
                  class:ui-num={c.align === 'end'}
                  style={{ width: c.width }}
                  aria-sort={
                    c.sortable
                      ? order()?.key === c.key
                        ? order()!.dir === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                      : undefined
                  }
                >
                  <If when={c.sortable} fallback={c.label}>
                    <button type="button" class="ui-sort" on:click={() => sortBy(c.key)}>
                      {c.label}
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
                    </button>
                  </If>
                </th>
              )}
            </For>
            <If when={props.actions}>
              <th scope="col" class="ui-col-actions">
                <span class="ui-sr-only">{props.actionsLabel ?? say('actions', 'Actions')}</span>
              </th>
            </If>
          </tr>
        </thead>
        <tbody style:height={props.height && shown().length ? v.total + 'px' : undefined}>
          <If
            when={props.loading}
            fallback={
              <If
                when={props.error}
                fallback={
                  <If
                    when={!shown().length}
                    fallback={
                      <If
                        when={props.height}
                        fallback={
                          <For each={shown()} key={(row) => props.rowKey(row)}>
                            {(row) => (
                              // qat-ignore QX-A11Y-CLICK — a row click is the mouse's shortcut; the keys use the row's checkbox
                              <tr
                                data-selected={picked().includes(props.rowKey(row())) ? '' : undefined}
                                on:click={(e) =>
                                  props.selectable &&
                                  !(e.target as Element).closest('a, button, input, select, textarea') &&
                                  toggle(props.rowKey(row()))
                                }
                              >
                                <If when={props.selectable}>
                                  <td class="ui-col-check">
                                    <input
                                      type="checkbox"
                                      class="ui-table-check"
                                      aria-label={say('selectRow', 'Select {name}', {
                                        name: String(row()[(props.columns ?? [])[0]?.key] ?? props.rowKey(row())),
                                      })}
                                      checked={picked().includes(props.rowKey(row()))}
                                      on:change={() => toggle(props.rowKey(row()))}
                                    />
                                  </td>
                                </If>
                                <For each={props.columns ?? []}>
                                  {(c) => (
                                    <td class:ui-num={c.align === 'end'} class:ui-mono={c.mono} data-label={c.label}>
                                      {c.cell ? c.cell(row()) : String(row()[c.key] ?? '')}
                                    </td>
                                  )}
                                </For>
                                <If when={props.actions}>
                                  <td class="ui-row-actions">{props.actions!(row())}</td>
                                </If>
                              </tr>
                            )}
                          </For>
                        }
                      >
                        <For each={v}>
                          {(row, i) => (
                            // qat-ignore QX-A11Y-CLICK — a row click is the mouse's shortcut; the keys use the row's checkbox
                            <tr
                              aria-rowindex={i() + 2}
                              data-selected={picked().includes(props.rowKey(row())) ? '' : undefined}
                              on:click={(e) =>
                                props.selectable &&
                                !(e.target as Element).closest('a, button, input, select, textarea') &&
                                toggle(props.rowKey(row()))
                              }
                            >
                              <If when={props.selectable}>
                                <td class="ui-col-check">
                                  <input
                                    type="checkbox"
                                    class="ui-table-check"
                                    aria-label={say('selectRow', 'Select {name}', {
                                      name: String(row()[(props.columns ?? [])[0]?.key] ?? props.rowKey(row())),
                                    })}
                                    checked={picked().includes(props.rowKey(row()))}
                                    on:change={() => toggle(props.rowKey(row()))}
                                  />
                                </td>
                              </If>
                              <For each={props.columns ?? []}>
                                {(c) => (
                                  <td class:ui-num={c.align === 'end'} class:ui-mono={c.mono} data-label={c.label}>
                                    {c.cell ? c.cell(row()) : String(row()[c.key] ?? '')}
                                  </td>
                                )}
                              </For>
                              <If when={props.actions}>
                                <td class="ui-row-actions">{props.actions!(row())}</td>
                              </If>
                            </tr>
                          )}
                        </For>
                      </If>
                    }
                  >
                    <tr>
                      <td colspan={span()} class="ui-table-state">
                        {props.empty ?? say('nothingYet', 'Nothing here yet')}
                      </td>
                    </tr>
                  </If>
                }
              >
                <tr>
                  <td colspan={span()} class="ui-table-state">
                    {props.error}
                  </td>
                </tr>
              </If>
            }
          >
            <For each={[0, 1, 2]} key={(n) => n}>
              {/* eslint-disable-next-line @typescript-eslint/no-unused-vars -- the item is named as in the .qx (parity) */}
              {(n) => (
                <tr class="ui-skeleton-row">
                  <td colspan={span()}>
                    <span class="ui-skeleton"></span>
                  </td>
                </tr>
              )}
            </For>
          </If>
        </tbody>
      </table>
      <If when={props.selectable && picked().length}>
        <p class="ui-table-foot" role="status">
          {say('selected', '{n} selected', { n: picked().length })}
        </p>
      </If>
    </div>
  )
}
