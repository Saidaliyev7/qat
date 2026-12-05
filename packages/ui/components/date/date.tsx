// <Calendar>, <DatePicker>, <DateRangePicker>, <TimePicker>, <RelativeTime> (qat/ui, 9b B2 wave 2), the .tsx twin of
// date.qx: the same components, the same output.
import { For, If, derived, emits, mount, state, watch, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { float, pageLang, trapTab, uid, say } from '../_core/core.ts'
import { OPTS, add, cap, day, extra, format, iso, pad, real, today } from './days.ts'
import { Field } from '../input/input.tsx'
import { Calendar } from '../calendar/calendar.tsx'
import '../_core/core.css'
import '../input/input.css'
import './date.css'

// ---------------------------------------------------------------- dates as ISO strings

// (the plain helpers — no stylesheet with them — are days.ts: the week view needs no more)
export { add, day, extra, format, iso } from './days.ts'

const lang = pageLang
/** "today" in `locale`, as the relative-time word */
const todayWord = (locale: string) =>
  extra(locale)?.today ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day')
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

// ---------------------------------------------------------------- the pickers

const calendarIcon = () => (
  <svg
    viewBox="0 0 20 20"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
  >
    <rect x="3" y="4.5" width="14" height="12" rx="2"></rect>
    <path d="M3 8.5h14M7 3v3M13 3v3"></path>
  </svg>
)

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
      on:outside={(e) =>
        !props.anchor.contains(e.target as Node) &&
        !(e.target as Element).closest('[role=listbox]') &&
        props.close(false)
      }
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
export function DatePicker(
  props: FieldProps & { value?: string; min?: string; max?: string; locale?: string; invalidText?: string } & Events<{
      'update:value': string | undefined
    }>,
) {
  const emit = emits<{ 'update:value': string | undefined }>()
  const locale = `${lang(props.locale)}` // (a template literal: a string, not a signal)
  // (the value through real(): a text that is no date is no date, D356)
  const first = `${real(props.value) ?? ''}` // (a template literal: a string, not a signal)
  const value = state(first || undefined)
  const text = state(first ? format(first, locale, 'n') : '')
  const bad = state(false)
  const open = state(false)
  let control!: HTMLSpanElement
  let input!: HTMLInputElement
  const id = `${uid('date')}` // (a template literal: a string, not a signal)
  // (the format, as a hint: 23.10.2026 → dd.mm.yyyy)
  const hint = `${format('2026-10-23', locale, 'n').replace('23', 'dd').replace('10', 'mm').replace('2026', 'yyyy')}`
  const show = (s: string | undefined) => {
    value.set((s = real(s)))
    bad.set(false)
    text.set(s ? format(s, locale, 'n') : '')
  }
  // (a value set or taken away from outside is shown: the field kept the date before it, D348)
  watch(() => props.value, show)
  const set = (s: string | undefined) => {
    show(s)
    emit('update:value', s)
  }
  const typed = (t: string) => {
    if (!t.trim()) return set(undefined)
    const s = parse(t, locale)
    if (s && !((props.min && s < props.min) || (props.max && s > props.max))) return set(s)
    // (what was typed is the field's text now: the next date shown replaces it)
    text.set(t)
    bad.set(true)
  }
  return (
    <Field
      {...props}
      error={bad() ? (props.invalidText ?? say('dateFormat', 'Enter a date as {hint}', { hint })) : props.error}
      id={id}
    >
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
        <button
          type="button"
          class="ui-date-toggle"
          aria-label={say('chooseDate', 'Choose date')}
          aria-haspopup="dialog"
          aria-expanded={open() ? 'true' : 'false'}
          disabled={props.disabled}
          on:click={() => open.set(!open())}
        >
          {calendarIcon()}
        </button>
      </span>
      <If when={open()}>
        <Popup
          anchor={control}
          label={say('chooseDate', 'Choose date')}
          close={(back) => (open.set(false), back && input.focus())}
        >
          <Calendar
            value={value()}
            min={props.min}
            max={props.max}
            locale={locale}
            autofocus
            on:pick={(s) => (set(s), open.set(false), input.focus())}
          />
          <div class="ui-cal-foot">
            <span>{value() ? format(value()!, locale, 'l') : ''}</span>
            <button type="button" class="ui-cal-today" on:click={() => (set(today()), open.set(false), input.focus())}>
              {cap(todayWord(locale), locale)}
            </button>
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
const span = (a: string, b: string, locale: string) =>
  extra(locale)
    ? `${format(a, locale, 's')} – ${format(b, locale, 's')}`
    : new Intl.DateTimeFormat(locale, OPTS.s).formatRange(day(a), day(b))

/** the presets the design shows: today, the last seven days, this month */
export const PRESETS: RangePreset[] = [
  {
    get label() {
      return say('today', 'Today')
    },
    range: (t) => [t, t],
  },
  {
    get label() {
      return say('last7', 'Last 7 days')
    },
    range: (t) => [add(t, -6), t],
  },
  {
    get label() {
      return say('thisMonth', 'This month')
    },
    range: (t) => [t.slice(0, 8) + '01', add(t.slice(0, 8) + '01', -1, 1)],
  },
]

/** two dates: a button showing the range, a popup with presets and the calendar; `bind:start`, `bind:end` */
export function DateRangePicker(
  props: {
    label: string
    start?: string
    end?: string
    presets?: RangePreset[]
    min?: string
    max?: string
    locale?: string
    placeholder?: string
  } & Events<{ 'update:start': string; 'update:end': string }>,
) {
  const emit = emits<{ 'update:start': string; 'update:end': string }>()
  const locale = `${lang(props.locale)}` // (a template literal: a string, not a signal)
  const a = state(props.start)
  const b = state(props.end)
  watch(
    () => props.start,
    (v) => a.set(v),
  )
  watch(
    () => props.end,
    (v) => b.set(v),
  )
  const open = state(false)
  let button!: HTMLButtonElement
  const text = derived(() =>
    a() && b() ? span(a()!, b()!, locale) : (props.placeholder ?? say('anyDate', 'Any date')),
  )
  const set = (s: string, e: string) => {
    a.set(s)
    b.set(e)
    emit('update:start', s)
    emit('update:end', e)
  }
  // (closed with one end chosen: the range is the one it had — half of another was left, D348)
  const shut = (back: boolean) => {
    open.set(false)
    if (!b()) (a.set(props.start), b.set(props.end))
    back && button.focus()
  }
  return (
    <span class="ui-date-range">
      <button
        ref={button}
        type="button"
        class="ui-control ui-date-trigger"
        aria-label={props.label ? `${props.label}: ${text()}` : text()}
        aria-haspopup="dialog"
        aria-expanded={open() ? 'true' : 'false'}
        on:click={() => open.set(!open())}
      >
        {calendarIcon()}
        {text()}
      </button>
      <If when={open()}>
        <Popup anchor={button} label={props.label} close={shut}>
          <div class="ui-range-body">
            <div class="ui-range-presets" role="group" aria-label={say('presets', 'Presets')}>
              <For each={props.presets ?? PRESETS}>
                {(p) => (
                  <button
                    type="button"
                    class="ui-range-preset"
                    aria-pressed={a() === p.range(today())[0] && b() === p.range(today())[1] ? 'true' : 'false'}
                    on:click={() => (set(...p.range(today())), open.set(false), button.focus())}
                  >
                    {p.label}
                  </button>
                )}
              </For>
            </div>
            <div class="ui-range-cal">
              <Calendar
                range
                bind:start={a}
                bind:end={b}
                min={props.min}
                max={props.max}
                locale={locale}
                autofocus
                on:pick={() => (set(a()!, b()!), open.set(false), button.focus())}
              />
              <p class="ui-cal-foot" aria-live="polite">
                {a() && b()
                  ? say('rangeDays', '{range}, {n} days', {
                      range: span(a()!, b()!, locale),
                      n: Math.round((+day(b()!) - +day(a()!)) / 864e5) + 1,
                    })
                  : say('pickRange', 'Choose the first day, then the last')}
              </p>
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
export function TimePicker(
  props: FieldProps & { value?: string; step?: number; invalidText?: string } & Events<{
      'update:value': string | undefined
    }>,
) {
  const emit = emits<{ 'update:value': string | undefined }>()
  const value = state(props.value)
  const text = state(props.value ?? '')
  const bad = state(false)
  const open = state(false)
  let control!: HTMLSpanElement
  let input!: HTMLInputElement
  let cols!: HTMLDivElement
  const id = `${uid('time')}` // (a template literal: a string, not a signal)
  const show = (t: string | undefined) => {
    value.set(t)
    text.set(t ?? '')
    bad.set(false)
  }
  // (a value set or taken away from outside is shown, as a date's is)
  watch(() => props.value, show)
  const set = (t: string | undefined) => {
    show(t)
    emit('update:value', t)
  }
  const typed = (t: string) => {
    const m = /^(\d{1,2})\D?(\d{2})$/.exec(t.trim())
    if (!t.trim()) return set(undefined)
    if (m && +m[1] < 24 && +m[2] < 60) return set(`${pad(+m[1])}:${m[2]}`)
    text.set(t)
    bad.set(true)
  }
  // (a column's keys: ↑/↓ move and choose, ←/→ go to the other column, Enter closes)
  const key = (e: KeyboardEvent, list: string[], col: 0 | 1) => {
    const [h, m] = (value() ?? '00:00').split(':')
    const at = list.indexOf(col ? m : h)
    const k = e.key
    if (k === 'ArrowLeft' || k === 'ArrowRight')
      return (e.preventDefault(), cols.querySelectorAll<HTMLElement>('[aria-selected="true"]')[col ? 0 : 1]?.focus())
    if (k === 'Enter') return (e.preventDefault(), open.set(false), input.focus())
    const i =
      k === 'ArrowDown'
        ? Math.min(at + 1, list.length - 1)
        : k === 'ArrowUp'
          ? Math.max(at - 1, 0)
          : k === 'Home'
            ? 0
            : k === 'End'
              ? list.length - 1
              : -1
    if (i < 0) return
    e.preventDefault()
    set(col ? `${h}:${list[i]}` : `${list[i]}:${m}`)
    ;(cols.querySelectorAll('[role=listbox]')[col].children[i] as HTMLElement | undefined)?.focus()
  }
  return (
    <Field
      {...props}
      error={bad() ? (props.invalidText ?? say('timeFormat', 'Enter a time as hh:mm')) : props.error}
      id={id}
    >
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
        <button
          type="button"
          class="ui-date-toggle"
          aria-label={say('chooseTime', 'Choose time')}
          aria-haspopup="dialog"
          aria-expanded={open() ? 'true' : 'false'}
          disabled={props.disabled}
          on:click={() => open.set(!open())}
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <circle cx="10" cy="10" r="7"></circle>
            <path d="M10 6v4l3 2"></path>
          </svg>
        </button>
      </span>
      <If when={open()}>
        <Popup
          anchor={control}
          label={say('chooseTime', 'Choose time')}
          close={(back) => (open.set(false), back && input.focus())}
        >
          <div ref={cols} class="ui-time-cols">
            <For each={[steps(24, 1), steps(60, props.step ?? 15)]}>
              {(list, col) => (
                <div
                  role="listbox"
                  aria-label={col() ? say('minutes', 'Minutes') : say('hours', 'Hours')}
                  class="ui-time-col"
                  on:keydown={(e) => key(e, list, col() ? 1 : 0)}
                >
                  <For each={list}>
                    {(v) => (
                      <div
                        role="option"
                        class="ui-time-cell"
                        aria-selected={(value() ?? '00:00').split(':')[col()] === v ? 'true' : 'false'}
                        tabindex={(value() ?? '00:00').split(':')[col()] === v ? '0' : '-1'}
                        on:click={() =>
                          set(
                            col()
                              ? `${(value() ?? '00:00').slice(0, 2)}:${v}`
                              : `${v}:${(value() ?? '00:00').slice(3)}`,
                          )
                        }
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

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 31536e6],
  ['month', 2592e6],
  ['week', 6048e5],
  ['day', 864e5],
  ['hour', 36e5],
  ['minute', 6e4],
]

/** a moment as its ISO text: a string that is a date as it is, a Date as its own; '' for anything else */
export const moment = (date: unknown): string =>
  date instanceof Date
    ? isNaN(+date)
      ? ''
      : date.toISOString()
    : typeof date === 'string' && !isNaN(+new Date(date))
      ? date
      : ''

/** `date` from `now` in words: "3 hours ago", "in 2 days", "yesterday" */
export const ago = (date: string, locale: string, now: number) => {
  const ms = new Date(date).getTime() - now
  const [unit, size] = UNITS.find(([, s]) => Math.abs(ms) >= s) ?? ['second', 1e3]
  const v = Math.round(ms / size)
  return extra(locale)?.ago(v, unit) ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(v, unit)
}

/** how long until the words may change: seconds under a minute, half a minute under an hour, ten minutes after */
const pace = (date: string, now: number) => {
  const ms = date ? Math.abs(new Date(date).getTime() - now) : 36e5
  return ms < 6e4 ? 1e3 : ms < 36e5 ? 3e4 : 6e5
}

/**
 * When something happened, in words ("3 hours ago"), the full date and time in its title. The
 * words follow the clock while the element is on the page (they were said once, as it was made,
 * and "5 seconds ago" stayed for an hour); with `now` given they are of that moment and stay.
 */
export function RelativeTime(props: { date: string; locale?: string; now?: number }) {
  const locale = `${lang(props.locale)}` // (a template literal: a string, not a signal)
  // (D356: the date as its ISO text — a Date is taken too — and '' when there is none yet, a load's,
  // or it is no date: the element is there and empty. It threw a RangeError, or of a Date "slice is
  // not a function", and was not rendered)
  const at = derived(() => moment(props.date))
  const clock = state(Date.now())
  mount(() => {
    if (props.now !== undefined) return
    let timer: ReturnType<typeof setTimeout>
    const next = () => (timer = setTimeout(() => (clock.set(Date.now()), next()), pace(at(), clock())))
    next()
    return () => clearTimeout(timer)
  })
  return (
    <time
      class="ui-relative"
      datetime={at() || undefined}
      title={
        !at()
          ? undefined
          : extra(locale)
            ? `${format(at().slice(0, 10), locale, 'l')}, ${at().slice(11, 16)}`
            : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(at()))
      }
    >
      {at() ? ago(at(), locale, props.now ?? clock()) : ''}
    </time>
  )
}
