/** What a language module (@qatjs/ui/intl-<lang>) gives qat/ui: its words, and its dates where Intl has no data for the language. */
export interface IntlNames {
  /** a date as a kind of text: n numeric, m month and year, mo the month alone, ws/wl weekday short/long, s short, l long, f full */
  date(d: Date, kind: 'n' | 'm' | 'mo' | 'ws' | 'wl' | 'f' | 'l' | 's'): string
  /** "today", as the relative-time word */
  today: string
  /** `v` units from now ("3 saat öncə") */
  ago(v: number, unit: 'year' | 'month' | 'week' | 'day' | 'hour' | 'minute' | 'second'): string
  /** qat/ui's own words, by key (the keys and their English: @qatjs/ui/intl-en); `{name}` holes are filled at the call */
  words?: Record<string, string>
}
