// <DataGrid>'s types (qat/ui), shared by its two surfaces and by its options (Phase 11a A2, D294):
// each option is a module of its own (`grid/options/`), passed in `use={[…]}` and imported only
// when used. The core threads them: columns through each option's `columns`, rows through each
// option's `rows` stage, and it draws what an option adds to a header cell, above the grid, or as a
// row of its own (a group's).
import type { QatNode, Signal } from '@qatjs/core'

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
  /** the value as text (`grid/options/format.ts`: number, currency, date, in the page's locale) */
  format?: (value: any) => string
  /** pinned to an edge (the `pin` option sets it, with its offset and the edge's shadow) */
  pin?: 'left' | 'right'
  at?: number
  edge?: boolean
}
export type GridSort = { key: string; dir: 'asc' | 'desc' } | null

/** what an option sees of the grid */
export interface GridApi<T> {
  /** the columns as shown, after every option's `columns` */
  columns: () => GridColumn<T>[]
  /** the rows as shown (a group's own rows among them) */
  rows: () => any[]
  /** the data rows of the view, in its order (what the CSV export writes) */
  data: () => T[]
  /** the rows before any option's stage (sorted by the grid) */
  source: () => T[]
  density: Signal<'comfortable' | 'compact'>
  label: string
  rowKey: (row: T) => string
  /** a column's width, px */
  width: (c: GridColumn<T>) => number
}

/** one option: what it adds; each part optional */
export interface GridOption<T = any> {
  /** the column list transformed: order, visibility, pinning */
  columns?(cols: GridColumn<T>[], api: GridApi<T>): GridColumn<T>[]
  /** one stage of the rows: a source in, a source out (a filter, a sort, groups) */
  rows?(src: () => any[], api: GridApi<T>): () => any[]
  /** sorting taken over (multi-sort): a header's click, and its aria-sort */
  sort?: { toggle(key: string, add: boolean): void; dir(key: string): 'ascending' | 'descending' | 'none' }
  /** more in a header cell: a grip, a badge, a filter */
  head?(c: GridColumn<T>, api: GridApi<T>): QatNode
  /** a control above the grid: a menu, a toggle, an export */
  bar?(api: GridApi<T>): QatNode
  /** rows of its own (a group's): told apart, their first cell, and each other column's cell */
  row?: { is(r: any): boolean; label(r: any, api: GridApi<T>): QatNode; cell(r: any, c: GridColumn<T>): QatNode }
  /** a key on a header cell; true when the option took it */
  key?(e: KeyboardEvent, c: GridColumn<T>, api: GridApi<T>): boolean
}
