// The dates' plain helpers (qat/ui, 9b B5, D248): ISO strings, moved by days and months, and their
// text in a locale — with what Intl lacks from @qatjs/ui/intl-<lang>. No component and no stylesheet:
// the week view and an app's own code take them without the date pickers' styles.

export const pad = (n: number) => String(n).padStart(2, '0')
/** a Date (local, at midnight) as '2026-10-23' */
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** '2026-10-23' as a local Date */
export const day = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))
/**
 * `s` when it is a day that exists, as '2026-10-23' (a time after it is left off); else undefined.
 * What a date prop is read through (D356): '' — no date, as a form and a database say it — and a
 * text that is no date threw a RangeError, and the component given it was not rendered.
 */
export const real = (s: unknown): string | undefined =>
  typeof s === 'string' && /^\d{4}-\d\d-\d\d/.test(s) && iso(day(s)) === s.slice(0, 10) ? s.slice(0, 10) : undefined
/** `s` moved by `n` days, or `m` months (clamped to the month's end: 31 Jan + 1 month is 28 Feb) */
export const add = (s: string, n: number, m = 0) => {
  const d = day(s)
  const want = d.getMonth() + m
  d.setMonth(want, Math.min(d.getDate(), new Date(d.getFullYear(), want + 1, 0).getDate()))
  d.setDate(d.getDate() + n)
  return iso(d)
}
export type Kind = 'n' | 'm' | 'mo' | 'ws' | 'wl' | 'f' | 'l' | 's'
/** what each kind of date text is: numeric (23.10.2026), month (oktyabr 2026), month alone, weekday short/long, full, long, short (23 okt) */
export const OPTS: Record<Kind, Intl.DateTimeFormatOptions> = { n: { day: '2-digit', month: '2-digit', year: 'numeric' }, m: { month: 'long', year: 'numeric' }, mo: { month: 'long' }, ws: { weekday: 'short' }, wl: { weekday: 'long' }, f: { dateStyle: 'full' }, l: { dateStyle: 'long' }, s: { day: 'numeric', month: 'short' } }
/**
 * What Intl lacks for `locale`. Chromium ships a reduced ICU: for some languages, az among them, it
 * resolves the locale but answers with the root locale's data ("2026 M10", "Fri", "2026-10-23").
 * The names then come from the language's module, @qatjs/ui/intl-<lang>, if the app has it.
 */
export const extra = (locale: string) => (/^M\d/.test(new Intl.DateTimeFormat(locale, { month: 'long' }).format(0)) ? (globalThis as any).__qat_intl?.[locale.split('-')[0]] : undefined)
/** `s` as the kind of date text `k`, in `locale` */
export const format = (s: string, locale: string, k: Kind) => extra(locale)?.date(day(s), k) ?? new Intl.DateTimeFormat(locale, OPTS[k]).format(day(s))

/** today, as '2026-10-23' */
export const today = () => iso(new Date())
/** `s` with its first letter in capitals, in `locale` */
export const cap = (s: string, locale: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
