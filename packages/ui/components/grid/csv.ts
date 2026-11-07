// csv() (DataGrid option, Phase 11a A2): an "Export CSV" button above the grid — the current view
// (its columns as shown, its rows as filtered and sorted; a group's own rows left out), each value
// as its column formats it, written in the browser: nothing is sent anywhere. A value that a
// spreadsheet would run as a formula (= + - @) is written as text; a plain number stays one.
//   <DataGrid use={[csv({ filename: 'orders.csv' })]} … />
import { el } from './dom.ts'
import type { GridColumn, GridOption } from './types.ts'

const cell = (s: string) => {
  // (a plain number, -12.50 a refund, runs as nothing: it stays a number the spreadsheet sums)
  const t = /^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d.,]*$/.test(s) ? "'" + s : s
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

/** the view as CSV text (RFC 4180: CRLF lines, quoted where needed) */
export function toCSV<T = any>(cols: GridColumn<T>[], rows: T[]): string {
  const text = (c: GridColumn<T>, r: any) => (c.format ? c.format(r[c.key]) : r[c.key] == null ? '' : String(r[c.key]))
  return [cols.map((c) => cell(c.label)).join(','), ...rows.map((r) => cols.map((c) => cell(text(c, r))).join(','))].join('\r\n')
}

export function csv<T = any>(o: { filename?: string; label?: string } = {}): GridOption<T> {
  const save = (text: string) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
    a.download = o.filename ?? 'export.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href))
  }
  return {
    bar: (api) => el('<button type="button" class="ui-button ui-button-secondary ui-size-sm"></button>', { click: () => save(toCSV(api.columns(), api.data())) }, o.label ?? 'Export CSV'),
  }
}
