// A column's `format` (DataGrid, Phase 11a A2): its values as text in the page's locale (@qatjs/core/i18n's
// `locale`: the text follows a change of locale), the formatters made once per locale and options.
//   { key: 'total', label: 'Total', align: 'end', format: currency('AZN') }
//   number({ maximumFractionDigits: 1 }), percent(), date({ dateStyle: 'medium' })
import { locale } from '@qatjs/core/i18n'

const made = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()
const fmt =
  (kind: 'n' | 'd', o: object) =>
  (v: unknown): string => {
    if (v == null || v === '') return ''
    const l = locale()
    const k = kind + l + JSON.stringify(o)
    let f = made.get(k)
    if (!f) made.set(k, (f = kind === 'd' ? new Intl.DateTimeFormat(l, o) : new Intl.NumberFormat(l, o)))
    return f.format((kind === 'd' ? new Date(v as any) : Number(v)) as any)
  }

/** a number: `number({ maximumFractionDigits: 1 })` */
export const number = (o: Intl.NumberFormatOptions = {}) => fmt('n', o)
/** an amount: `currency('AZN')` */
export const currency = (code: string, o: Intl.NumberFormatOptions = {}) => fmt('n', { style: 'currency', currency: code, ...o })
/** a share, 0.25 → 25%: `percent()` */
export const percent = (o: Intl.NumberFormatOptions = {}) => fmt('n', { style: 'percent', ...o })
/** a date or a time (a Date, a timestamp, an ISO string): `date({ dateStyle: 'medium' })` */
export const date = (o: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) => fmt('d', o)
