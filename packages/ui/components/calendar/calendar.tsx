// <Calendar> (qat/ui, 9b B2 wave 2; design: "Date and time"): a month to choose a day — or, with
// `range`, two — from. Its own module (10b B1, D284): a picker shows it in a popup, so it loads when
// one first opens, not with the page. Cells are 36 px: today outlined, the chosen day an accent fill,
// the days between a range's ends accent-soft, disabled days text-3; keys as WAI-APG's date picker.
//
//   <Calendar bind:value={day} min="2026-10-01" />
import { For, derived, emits, mount, state, watch, type Events } from '@qatjs/core'
import { pageLang, uid, say } from '../_core/core.ts'
import { add, cap, day, format, iso, pad, real, today } from '../date/days.ts'
import { Select } from '../select/select.tsx'
import '../_core/core.css'
import './calendar.css'

const lang = pageLang
/** 0 for Sunday … 6 for Saturday: the locale's first day of the week */
export const firstDay = (locale: string) => {
  const l: any = new Intl.Locale(locale)
  return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7
}
/** the six weeks shown for the month of `s`, each seven ISO days from the locale's first weekday */
export const weeks = (s: string, first: number) => {
  const d = day(s)
  d.setDate(1)
  d.setDate(1 - ((d.getDay() - first + 7) % 7))
  const start = iso(d)
  return [0, 1, 2, 3, 4, 5].map((w) => [0, 1, 2, 3, 4, 5, 6].map((k) => add(start, w * 7 + k)))
}

/** the header's choices: the months of `s`'s year, the years around it (or between min and max) */
const months = (s: string, locale: string) =>
  Array.from({ length: 12 }, (_, m) => ({
    value: String(m),
    label: cap(format(`${s.slice(0, 4)}-${pad(m + 1)}-01`, locale, 'mo'), locale),
  }))
const years = (s: string, min?: string, max?: string) => {
  const a = min ? +min.slice(0, 4) : +s.slice(0, 4) - 10
  return Array.from({ length: (max ? +max.slice(0, 4) : +s.slice(0, 4) + 10) - a + 1 }, (_, i) => ({
    value: String(a + i),
    label: String(a + i),
  }))
}

/** a month to choose a day — or, with `range`, two — from; `bind:value`, or `bind:start` and `bind:end` */
export function Calendar(
  props: {
    value?: string
    start?: string
    end?: string
    range?: boolean
    min?: string
    max?: string
    locale?: string
    autofocus?: boolean
  } & Events<{ 'update:value': string; 'update:start': string; 'update:end': string | undefined; pick: string }>,
) {
  const emit = emits<{
    'update:value': string
    'update:start': string
    'update:end': string | undefined
    pick: string
  }>()
  const locale = `${lang(props.locale)}` // (template literals: strings, not signals)
  const id = `${uid('calendar')}` // (a template literal: a string, not a signal)
  // (each date through real(): '' and a text that is no date are no date, D356)
  const a = state(real(props.range ? props.start : props.value))
  const b = state(real(props.end))
  watch(
    () => props.value,
    (v) => !props.range && a.set(real(v)),
  )
  watch(
    () => props.start,
    (v) => a.set(real(v)),
  )
  watch(
    () => props.end,
    (v) => b.set(real(v)),
  )
  const hover = state('')
  const at = state(a() ?? today())
  let grid!: HTMLTableElement
  // (the grid is the month's: a day chosen or moved to within it keeps every row and cell, 9c B2)
  const month = derived(() => at().slice(0, 7))
  const shown = derived(() => weeks(month() + '-01', firstDay(locale)))
  const off = (s: string) => (!!real(props.min) && s < real(props.min)!) || (!!real(props.max) && s > real(props.max)!)
  const go = (s: string) => {
    at.set(s)
    grid.querySelector<HTMLElement>(`[data-date="${s}"]`)?.focus()
  }
  const pick = (s: string) => {
    if (off(s)) return
    at.set(s)
    if (!props.range) return (a.set(s), emit('update:value', s), emit('pick', s))
    // (a range: the first pick starts it, the second ends it — before the start, they swap)
    // (… and takes the end of the range before it away, here and where it is bound: it stayed there, D348)
    if (!a() || b()) return (a.set(s), b.set(undefined), emit('update:start', s), emit('update:end', undefined))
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
      k === 'ArrowLeft'
        ? add(at(), -1)
        : k === 'ArrowRight'
          ? add(at(), 1)
          : k === 'ArrowUp'
            ? add(at(), -7)
            : k === 'ArrowDown'
              ? add(at(), 7)
              : k === 'PageUp'
                ? add(at(), 0, e.shiftKey ? -12 : -1)
                : k === 'PageDown'
                  ? add(at(), 0, e.shiftKey ? 12 : 1)
                  : k === 'Home'
                    ? add(at(), -wd)
                    : k === 'End'
                      ? add(at(), 6 - wd)
                      : null
    if (to) return (e.preventDefault(), go(to))
    if (k === 'Enter' || k === ' ') (e.preventDefault(), pick(at()))
  }
  mount(() => props.autofocus && go(at()))
  return (
    <div class="ui-calendar">
      <div class="ui-cal-head">
        <button
          type="button"
          class="ui-cal-nav"
          aria-label={say('prevMonth', 'Previous month')}
          on:click={() => at.set(add(at(), 0, -1))}
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M12 5l-5 5 5 5"></path>
          </svg>
        </button>
        {/* (the month and the year to choose, for a pointer and touch; the grid is named by the hidden title) */}
        <span class="ui-cal-title">
          <Select
            label={say('month', 'Month')}
            size="sm"
            value={String(+at().slice(5, 7) - 1)}
            options={months(at(), locale)}
            {...{ 'on:update:value': (m: string) => at.set(add(at(), 0, +m - +at().slice(5, 7) + 1)) }}
          />
          <Select
            label={say('year', 'Year')}
            size="sm"
            value={at().slice(0, 4)}
            options={years(at(), real(props.min), real(props.max))}
            {...{ 'on:update:value': (y: string) => at.set(add(at(), 0, (+y - +at().slice(0, 4)) * 12)) }}
          />
          <span id={id} class="ui-sr-only" aria-live="polite">
            {cap(format(at(), locale, 'm'), locale)}
          </span>
        </span>
        <button
          type="button"
          class="ui-cal-nav"
          aria-label={say('nextMonth', 'Next month')}
          on:click={() => at.set(add(at(), 0, 1))}
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M8 5l5 5-5 5"></path>
          </svg>
        </button>
      </div>
      <table ref={grid} role="grid" class="ui-cal-grid" aria-labelledby={id} on:keydown={key}>
        <thead>
          <tr>
            <For each={shown()[0]}>
              {(s) => (
                <th scope="col" abbr={format(s, locale, 'wl')}>
                  {format(s, locale, 'ws')}
                </th>
              )}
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
                        class:ui-between={
                          !!a() &&
                          ((!!b() && s > a()! && s < b()!) ||
                            (props.range &&
                              !b() &&
                              !!hover() &&
                              ((s > a()! && s <= hover()) || (s < a()! && s >= hover()))))
                        }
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
