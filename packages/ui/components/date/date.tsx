// <Calendar>, <DatePicker>, <DateRangePicker>, <TimePicker>, <RelativeTime> (qat/ui, 9b B2 wave 2), the .tsx twin of
// date.qx: the same components, the same output.
import { For, If, derived, emits, mount, state, watch, withModifiers, type Events, type QatNode } from 'qat'
import { float, trapTab, uid } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import { Select } from '../select/select.tsx'
import '../_core/core.css'
import '../input/input.css'
import '../menu/menu.css'
import '../listbox/listbox.css'
import '../select/select.css'
import './date.css'

// ---------------------------------------------------------------- dates as ISO strings

const pad = (n: number) => String(n).padStart(2, '0')
/** a Date (local, at midnight) as '2026-10-23' */
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** '2026-10-23' as a local Date */
export const day = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))
/** `s` moved by `n` days, or `m` months (clamped to the month's end: 31 Jan + 1 month is 28 Feb) */
export const add = (s: string, n: number, m = 0) => {
  const d = day(s)
  const want = d.getMonth() + m
  d.setMonth(want, Math.min(d.getDate(), new Date(d.getFullYear(), want + 1, 0).getDate()))
  d.setDate(d.getDate() + n)
  return iso(d)
}
const today = () => iso(new Date())
/** the page's language: <html lang>, else the browser's */
const lang = (l?: string) => l || document.documentElement.lang || navigator.language
/** 0 for Sunday … 6 for Saturday: the locale's first day of the week */
export const firstDay = (locale: string) => {
  const l: any = new Intl.Locale(locale)
  return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7
}
const cap = (s: string, locale: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1)
type Kind = 'n' | 'm' | 'mo' | 'ws' | 'wl' | 'f' | 'l' | 's'
/** what each kind of date text is: numeric (23.10.2026), month (oktyabr 2026), month alone, weekday short/long, full, long, short (23 okt) */
const OPTS: Record<Kind, Intl.DateTimeFormatOptions> = { n: { day: '2-digit', month: '2-digit', year: 'numeric' }, m: { month: 'long', year: 'numeric' }, mo: { month: 'long' }, ws: { weekday: 'short' }, wl: { weekday: 'long' }, f: { dateStyle: 'full' }, l: { dateStyle: 'long' }, s: { day: 'numeric', month: 'short' } }
/**
 * What Intl lacks for `locale`. Chromium ships a reduced ICU: for some languages, az among them, it
 * resolves the locale but answers with the root locale's data ("2026 M10", "Fri", "2026-10-23").
 * The names then come from the language's module, @qat/ui/intl-<lang>, if the app has it.
 */
export const extra = (locale: string) => (/^M\d/.test(new Intl.DateTimeFormat(locale, { month: 'long' }).format(0)) ? (globalThis as any).__qat_intl?.[locale.split('-')[0]] : undefined)
/** `s` as the kind of date text `k`, in `locale` */
export const format = (s: string, locale: string, k: Kind) => extra(locale)?.date(day(s), k) ?? new Intl.DateTimeFormat(locale, OPTS[k]).format(day(s))
/** "today" in `locale`, as the relative-time word */
const todayWord = (locale: string) => extra(locale)?.today ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day')
/** the six weeks shown for the month of `s`, each seven ISO days from the locale's first weekday */
export const weeks = (s: string, first: number) => {
  const d = day(s)
  d.setDate(1)
  d.setDate(1 - ((d.getDay() - first + 7) % 7))
  const start = iso(d)
  return [0, 1, 2, 3, 4, 5].map((w) => [0, 1, 2, 3, 4, 5, 6].map((k) => add(start, w * 7 + k)))
}
/** the date typed in the locale's numeric order (23.10.2026, 10/23/2026), or null */
export const parse = (text: string, locale: string) => {
  // (the order of day, month and year: where each stands in the locale's own 23.10.2026)
  const sample = format('2026-10-23', locale, 'n')
  const n = text.trim().split(/\D+/).map(Number)
  if (n.length !== 3) return null
  const at = (p: string) => n[['23', '10', '2026'].filter((q) => sample.indexOf(q) < sample.indexOf(p)).length]
  const s = `${at('2026')}-${pad(at('10'))}-${pad(at('23'))}`
  return /^\d{4}-/.test(s) && iso(day(s)) === s ? s : null
}

// ---------------------------------------------------------------- the month grid

/** the header's choices: the months of `s`'s year, the years around it (or between min and max) */
const months = (s: string, locale: string) => Array.from({ length: 12 }, (_, m) => ({ value: String(m), label: cap(format(`${s.slice(0, 4)}-${pad(m + 1)}-01`, locale, 'mo'), locale) }))
const years = (s: string, min?: string, max?: string) => {
  const a = min ? +min.slice(0, 4) : +s.slice(0, 4) - 10
  return Array.from({ length: (max ? +max.slice(0, 4) : +s.slice(0, 4) + 10) - a + 1 }, (_, i) => ({ value: String(a + i), label: String(a + i) }))
}

/** a month to choose a day — or, with `range`, two — from; `bind:value`, or `bind:start` and `bind:end` */
export function Calendar(props: { value?: string; start?: string; end?: string; range?: boolean; min?: string; max?: string; locale?: string; autofocus?: boolean } & Events<{ 'update:value': string; 'update:start': string; 'update:end': string; pick: string }>) {
  const emit = emits<{ 'update:value': string; 'update:start': string; 'update:end': string; pick: string }>()
  const locale = `${lang(props.locale)}` // (template literals: strings, not signals)
  const id = `${uid('calendar')}` // (a template literal: a string, not a signal)
  const a = state(props.range ? props.start : props.value)
  const b = state(props.end)
  watch(() => props.value, (v) => !props.range && a.set(v))
  watch(() => props.start, (v) => a.set(v))
  watch(() => props.end, (v) => b.set(v))
  const hover = state('')
  const at = state(a() ?? today())
  let grid!: HTMLTableElement
  const shown = derived(() => weeks(at(), firstDay(locale)))
  const off = (s: string) => (!!props.min && s < props.min) || (!!props.max && s > props.max)
  const go = (s: string) => {
    at.set(s)
    grid.querySelector<HTMLElement>(`[data-date="${s}"]`)?.focus()
  }
  const pick = (s: string) => {
    if (off(s)) return
    at.set(s)
    if (!props.range) return a.set(s), emit('update:value', s), emit('pick', s)
    // (a range: the first pick starts it, the second ends it — before the start, they swap)
    if (!a() || b()) return a.set(s), b.set(undefined), emit('update:start', s)
    const lo = s < a()! ? s : a()!
    b.set(s < a()! ? a() : s)
    a.set(lo)
    emit('update:start', a()!)
    emit('update:end', b()!)
    emit('pick', b()!)
  }
  const key = (e: KeyboardEvent) => {
    const k = e.key
    const wd = (day(at()).getDay() - firstDay(locale) + 7) % 7
    const to =
      k === 'ArrowLeft' ? add(at(), -1) : k === 'ArrowRight' ? add(at(), 1) : k === 'ArrowUp' ? add(at(), -7) : k === 'ArrowDown' ? add(at(), 7)
      : k === 'PageUp' ? add(at(), 0, e.shiftKey ? -12 : -1) : k === 'PageDown' ? add(at(), 0, e.shiftKey ? 12 : 1)
      : k === 'Home' ? add(at(), -wd) : k === 'End' ? add(at(), 6 - wd) : null
    if (to) return e.preventDefault(), go(to)
    if (k === 'Enter' || k === ' ') e.preventDefault(), pick(at())
  }
  mount(() => props.autofocus && go(at()))
  return (
    <div class="ui-calendar">
      <div class="ui-cal-head">
        <button type="button" class="ui-cal-nav" aria-label="Previous month" on:click={() => at.set(add(at(), 0, -1))}>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l-5 5 5 5"></path></svg>
        </button>
        {/* (the month and the year to choose, for a pointer and touch; the grid is named by the hidden title) */}
        <span class="ui-cal-title">
          <Select label="Month" size="sm" value={String(+at().slice(5, 7) - 1)} options={months(at(), locale)} {...{ 'on:update:value': (m: string) => at.set(add(at(), 0, +m - +at().slice(5, 7) + 1)) }} />
          <Select label="Year" size="sm" value={at().slice(0, 4)} options={years(at(), props.min, props.max)} {...{ 'on:update:value': (y: string) => at.set(add(at(), 0, (+y - +at().slice(0, 4)) * 12)) }} />
          <span id={id} class="ui-sr-only" aria-live="polite">{cap(format(at(), locale, 'm'), locale)}</span>
        </span>
        <button type="button" class="ui-cal-nav" aria-label="Next month" on:click={() => at.set(add(at(), 0, 1))}>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5l5 5-5 5"></path></svg>
        </button>
      </div>
      <table ref={grid} role="grid" class="ui-cal-grid" aria-labelledby={id} on:keydown={key}>
        <thead>
          <tr>
            <For each={shown()[0]}>
              {(s) => <th scope="col" abbr={format(s, locale, 'wl')}>{format(s, locale, 'ws')}</th>}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={shown()}>
            {(w) => (
              <tr>
                <For each={w}>
                  {(s) => (
                    <td aria-selected={s === a() || s === b() ? 'true' : undefined}>
                      <button
                        type="button"
                        class="ui-cal-day"
                        data-date={s}
                        tabindex={s === at() ? '0' : '-1'}
                        aria-label={format(s, locale, 'f')}
                        aria-current={s === today() ? 'date' : undefined}
                        aria-disabled={off(s) ? 'true' : undefined}
                        class:ui-other={s.slice(0, 7) !== at().slice(0, 7)}
                        class:ui-chosen={s === a() || s === b()}
                        class:ui-between={!!a() && ((!!b() && s > a()! && s < b()!) || (props.range && !b() && !!hover() && ((s > a()! && s <= hover()) || (s < a()! && s >= hover()))))}
                        on:click={() => pick(s)}
                        on:pointerenter={() => props.range && hover.set(s)}
                      >
                        {+s.slice(8)}
                      </button>
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  )
}

// ---------------------------------------------------------------- the pickers

const calendarIcon = () => <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><rect x="3" y="4.5" width="14" height="12" rx="2"></rect><path d="M3 8.5h14M7 3v3M13 3v3"></path></svg>

/** the popup of a picker: a dialog by its anchor, focus held inside, Esc and outside close it */
function Popup(props: { anchor: Element; label: string; close: (back: boolean) => void; children?: QatNode }) {
  let el!: HTMLDivElement
  mount(() => float(el, props.anchor, { gap: 4 }))
  return (
    <div
      ref={el}
      role="dialog"
      aria-label={props.label}
      class="ui-date-popup"
      on:outside={(e) => !props.anchor.contains(e.target as Node) && !(e.target as Element).closest('[role=listbox]') && props.close(false)}
      on:escape={withModifiers(() => props.close(true), ['stop'])}
      on:keydown={(e, me) => trapTab(e, me)}
    >
      {props.children}
    </div>
  )
}

interface FieldProps {
  label?: QatNode
  help?: QatNode
  error?: QatNode
  required?: boolean
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
}

/** one date: typed in the locale's numeric format, or chosen from the calendar; `bind:value` */
export function DatePicker(props: FieldProps & { value?: string; min?: string; max?: string; locale?: string; invalidText?: string } & Events<{ 'update:value': string | undefined }>) {
  const emit = emits<{ 'update:value': string | undefined }>()
  const locale = `${lang(props.locale)}` // (a template literal: a string, not a signal)
  const value = state(props.value)
  watch(() => props.value, (v) => value.set(v))
  const text = state(props.value ? format(props.value, locale, 'n') : '')
  const bad = state(false)
  const open = state(false)
  let control!: HTMLSpanElement
  let input!: HTMLInputElement
  const id = `${uid('date')}` // (a template literal: a string, not a signal)
  // (the format, as a hint: 23.10.2026 → dd.mm.yyyy)
  const hint = `${format('2026-10-23', locale, 'n').replace('23', 'dd').replace('10', 'mm').replace('2026', 'yyyy')}`
  const set = (s: string | undefined) => {
    value.set(s)
    bad.set(false)
    text.set(s ? format(s, locale, 'n') : '')
    emit('update:value', s)
  }
  const typed = (t: string) => {
    if (!t.trim()) return set(undefined)
    const s = parse(t, locale)
    if (s && !((props.min && s < props.min) || (props.max && s > props.max))) return set(s)
    bad.set(true)
  }
  return (
    <Field {...props} error={bad() ? (props.invalidText ?? `Enter a date as ${hint}`) : props.error} id={id}>
      <span ref={control} class="ui-control ui-date" class:ui-open={open()}>
        <input
          ref={input}
          id={id}
          class="ui-input ui-mono"
          inputmode="numeric"
          autocomplete="off"
          placeholder={hint}
          value={text()}
          aria-invalid={bad() || props.error ? 'true' : undefined}
          aria-describedby={bad() || props.error || props.help ? id + '-help' : undefined}
          required={props.required}
          disabled={props.disabled}
          on:change={(e, el, v: string) => typed(v)}
          on:keydown={(e) => e.key === 'ArrowDown' && e.altKey && (e.preventDefault(), open.set(true))}
        />
        <button type="button" class="ui-date-toggle" aria-label="Choose date" aria-haspopup="dialog" aria-expanded={open() ? 'true' : 'false'} disabled={props.disabled} on:click={() => open.set(!open())}>
          {calendarIcon()}
        </button>
      </span>
      <If when={open()}>
        <Popup anchor={control} label="Choose date" close={(back) => (open.set(false), back && input.focus())}>
          <Calendar value={value()} min={props.min} max={props.max} locale={locale} autofocus on:pick={(s) => (set(s), open.set(false), input.focus())} />
          <div class="ui-cal-foot">
            <span>{value() ? format(value()!, locale, 'l') : ''}</span>
            <button type="button" class="ui-cal-today" on:click={() => (set(today()), open.set(false), input.focus())}>{cap(todayWord(locale), locale)}</button>
          </div>
        </Popup>
      </If>
    </Field>
  )
}

export interface RangePreset {
  label: string
  /** the range from today: [start, end] */
  range: (today: string) => [string, string]
}

/** a range in short dates: "Oct 1 – 23", "1–23 okt" */
const span = (a: string, b: string, locale: string) => (extra(locale) ? `${format(a, locale, 's')} – ${format(b, locale, 's')}` : new Intl.DateTimeFormat(locale, OPTS.s).formatRange(day(a), day(b)))

/** the presets the design shows: today, the last seven days, this month */
export const PRESETS: RangePreset[] = [
  { label: 'Today', range: (t) => [t, t] },
  { label: 'Last 7 days', range: (t) => [add(t, -6), t] },
  { label: 'This month', range: (t) => [t.slice(0, 8) + '01', add(t.slice(0, 8) + '01', -1, 1)] },
]

/** two dates: a button showing the range, a popup with presets and the calendar; `bind:start`, `bind:end` */
export function DateRangePicker(props: { label: string; start?: string; end?: string; presets?: RangePreset[]; min?: string; max?: string; locale?: string; placeholder?: string } & Events<{ 'update:start': string; 'update:end': string }>) {
  const emit = emits<{ 'update:start': string; 'update:end': string }>()
  const locale = `${lang(props.locale)}` // (a template literal: a string, not a signal)
  const a = state(props.start)
  const b = state(props.end)
  watch(() => props.start, (v) => a.set(v))
  watch(() => props.end, (v) => b.set(v))
  const open = state(false)
  let button!: HTMLButtonElement
  const text = derived(() => (a() && b() ? span(a()!, b()!, locale) : (props.placeholder ?? 'Any date')))
  const set = (s: string, e: string) => {
    a.set(s)
    b.set(e)
    emit('update:start', s)
    emit('update:end', e)
  }
  return (
    <span class="ui-date-range">
      <button ref={button} type="button" class="ui-control ui-date-trigger" aria-label={`${props.label}: ${text()}`} aria-haspopup="dialog" aria-expanded={open() ? 'true' : 'false'} on:click={() => open.set(!open())}>
        {calendarIcon()}
        {text()}
      </button>
      <If when={open()}>
        <Popup anchor={button} label={props.label} close={(back) => (open.set(false), back && button.focus())}>
          <div class="ui-range-body">
            <div class="ui-range-presets" role="group" aria-label="Presets">
              <For each={props.presets ?? PRESETS}>
                {(p) => <button type="button" class="ui-range-preset" aria-pressed={a() === p.range(today())[0] && b() === p.range(today())[1] ? 'true' : 'false'} on:click={() => (set(...p.range(today())), open.set(false), button.focus())}>{p.label}</button>}
              </For>
            </div>
            <div class="ui-range-cal">
              <Calendar range bind:start={a} bind:end={b} min={props.min} max={props.max} locale={locale} autofocus on:pick={() => (set(a()!, b()!), open.set(false), button.focus())} />
              <p class="ui-cal-foot" aria-live="polite">{a() && b() ? `${span(a()!, b()!, locale)}, ${Math.round((+day(b()!) - +day(a()!)) / 864e5) + 1} days` : 'Choose the first day, then the last'}</p>
            </div>
          </div>
        </Popup>
      </If>
    </span>
  )
}

/** 0 … `n` by `step`, two digits: the hours (24, 1), the minutes (60, 15: 00, 15, 30, 45) */
const steps = (n: number, step: number) => Array.from({ length: Math.ceil(n / step) }, (_, i) => pad(i * step))

/** a time of day, 24 h: typed (14:30) or chosen from hour and minute columns; `bind:value` */
export function TimePicker(props: FieldProps & { value?: string; step?: number; invalidText?: string } & Events<{ 'update:value': string | undefined }>) {
  const emit = emits<{ 'update:value': string | undefined }>()
  const value = state(props.value)
  watch(() => props.value, (v) => value.set(v))
  const text = state(props.value ?? '')
  const bad = state(false)
  const open = state(false)
  let control!: HTMLSpanElement
  let input!: HTMLInputElement
  let cols!: HTMLDivElement
  const id = `${uid('time')}` // (a template literal: a string, not a signal)
  const set = (t: string | undefined) => {
    value.set(t)
    text.set(t ?? '')
    bad.set(false)
    emit('update:value', t)
  }
  const typed = (t: string) => {
    const m = /^(\d{1,2})\D?(\d{2})$/.exec(t.trim())
    if (!t.trim()) return set(undefined)
    if (m && +m[1] < 24 && +m[2] < 60) return set(`${pad(+m[1])}:${m[2]}`)
    bad.set(true)
  }
  // (a column's keys: ↑/↓ move and choose, ←/→ go to the other column, Enter closes)
  const key = (e: KeyboardEvent, list: string[], col: 0 | 1) => {
    const [h, m] = (value() ?? '00:00').split(':')
    const at = list.indexOf(col ? m : h)
    const k = e.key
    if (k === 'ArrowLeft' || k === 'ArrowRight') return e.preventDefault(), cols.querySelectorAll<HTMLElement>('[aria-selected="true"]')[col ? 0 : 1]?.focus()
    if (k === 'Enter') return e.preventDefault(), open.set(false), input.focus()
    const i = k === 'ArrowDown' ? Math.min(at + 1, list.length - 1) : k === 'ArrowUp' ? Math.max(at - 1, 0) : k === 'Home' ? 0 : k === 'End' ? list.length - 1 : -1
    if (i < 0) return
    e.preventDefault()
    set(col ? `${h}:${list[i]}` : `${list[i]}:${m}`)
    ;(cols.querySelectorAll('[role=listbox]')[col].children[i] as HTMLElement | undefined)?.focus()
  }
  return (
    <Field {...props} error={bad() ? (props.invalidText ?? 'Enter a time as hh:mm') : props.error} id={id}>
      <span ref={control} class="ui-control ui-date" class:ui-open={open()}>
        <input
          ref={input}
          id={id}
          class="ui-input ui-mono"
          inputmode="numeric"
          autocomplete="off"
          placeholder="hh:mm"
          value={text()}
          aria-invalid={bad() || props.error ? 'true' : undefined}
          aria-describedby={bad() || props.error || props.help ? id + '-help' : undefined}
          required={props.required}
          disabled={props.disabled}
          on:change={(e, el, v: string) => typed(v)}
        />
        <button type="button" class="ui-date-toggle" aria-label="Choose time" aria-haspopup="dialog" aria-expanded={open() ? 'true' : 'false'} disabled={props.disabled} on:click={() => open.set(!open())}>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7"></circle><path d="M10 6v4l3 2"></path></svg>
        </button>
      </span>
      <If when={open()}>
        <Popup anchor={control} label="Choose time" close={(back) => (open.set(false), back && input.focus())}>
          <div ref={cols} class="ui-time-cols">
            <For each={[steps(24, 1), steps(60, props.step ?? 15)]}>
              {(list, col) => (
                <div role="listbox" aria-label={col() ? 'Minutes' : 'Hours'} class="ui-time-col" on:keydown={(e) => key(e, list, col() ? 1 : 0)}>
                  <For each={list}>
                    {(v) => (
                      <div
                        role="option"
                        class="ui-time-cell"
                        aria-selected={(value() ?? '00:00').split(':')[col()] === v ? 'true' : 'false'}
                        tabindex={(value() ?? '00:00').split(':')[col()] === v ? '0' : '-1'}
                        on:click={() => set(col() ? `${(value() ?? '00:00').slice(0, 2)}:${v}` : `${v}:${(value() ?? '00:00').slice(3)}`)}
                      >
                        {v}
                      </div>
                    )}
                  </For>
                </div>
              )}
            </For>
          </div>
        </Popup>
      </If>
    </Field>
  )
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536e6], ['month', 2592e6], ['week', 6048e5], ['day', 864e5], ['hour', 36e5], ['minute', 6e4]]

/** `date` from `now` in words: "3 hours ago", "in 2 days", "yesterday" */
export const ago = (date: string, locale: string, now: number) => {
  const ms = new Date(date).getTime() - now
  const [unit, size] = UNITS.find(([, s]) => Math.abs(ms) >= s) ?? ['second', 1e3]
  const v = Math.round(ms / size)
  return extra(locale)?.ago(v, unit) ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(v, unit)
}

/** when something happened, in words ("3 hours ago"), the full date and time in its title */
export function RelativeTime(props: { date: string; locale?: string; now?: number }) {
  const locale = `${lang(props.locale)}` // (a template literal: a string, not a signal)
  return (
    <time class="ui-relative" datetime={props.date} title={extra(locale) ? `${format(props.date.slice(0, 10), locale, 'l')}, ${props.date.slice(11, 16)}` : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(props.date))}>
      {ago(props.date, locale, props.now ?? Date.now())}
    </time>
  )
}
