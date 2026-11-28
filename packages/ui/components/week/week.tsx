// <WeekView> (qat/ui, 9b B2 wave 3), the .tsx twin of week.qx: the same component, the same output.
import { For, If, derived, emits, shallow, withModifiers, type Events } from '@qatjs/core'
import { pageLang, say } from '../_core/core.ts'
import { add, format, iso } from '../date/days.ts'
import '../_core/core.css'
import './week.css'

export interface WeekEvent {
  id: string
  title: string
  /** '2026-10-23T09:00', or a day ('2026-10-23') with `allDay` */
  start: string
  end?: string
  allDay?: boolean
  tone?: 'accent' | 'neutral' | 'success' | 'warning' | 'danger'
}

const pad = (n: number) => String(n).padStart(2, '0')
/** minutes since midnight of '…T14:30' */
export const minutes = (t: string) => +t.slice(11, 13) * 60 + +t.slice(14, 16)
/** a day and minutes as '2026-10-23T14:30' */
export const at = (d: string, m: number) => `${d}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`
/** px per hour */
const HOUR = 48

export default function WeekView(
  props: {
    label: string
    start: string
    days?: number
    hours?: [number, number]
    events: WeekEvent[]
    now?: string
    locale?: string
    height?: number
  } & Events<{ open: string; create: { start: string; end: string } }>,
) {
  const emit = emits<{ open: string; create: { start: string; end: string } }>()
  const locale = `${pageLang(props.locale)}` // (a template literal: a string, not a signal)
  const dates = derived(() => Array.from({ length: props.days ?? 7 }, (_, i) => add(props.start, i)))
  const from = derived(() => (props.hours ?? [8, 20])[0] * 60)
  const to = derived(() => (props.hours ?? [8, 20])[1] * 60)
  const now = derived(() => props.now ?? `${iso(new Date())}T${new Date().toTimeString().slice(0, 5)}`)
  // (a new event being drawn: its day, where the drag started and where it is, in minutes)
  const draft = shallow<{ d: string; a: number; b: number } | null>(null)
  const y = (m: number) => ((m - from()) / 60) * HOUR
  const snap = (px: number) => Math.min(to(), Math.max(from(), from() + Math.round(((px / HOUR) * 60) / 15) * 15))
  const drawn = (dd: { phase: string; dy: number; event: PointerEvent }, d: string, el: HTMLElement) => {
    const top = el.getBoundingClientRect().top
    if (dd.phase === 'start') draft.set({ d, a: snap(dd.event.clientY - dd.dy - top), b: snap(dd.event.clientY - top) })
    else if (draft()) draft.set({ ...draft()!, b: snap(dd.event.clientY - top) })
    if (dd.phase !== 'end' || !draft()) return
    const [a, b] = draft()!.a <= draft()!.b ? [draft()!.a, draft()!.b] : [draft()!.b, draft()!.a]
    draft.set(null)
    emit('create', { start: at(d, a), end: at(d, Math.max(b, a + 15)) })
  }
  const span = (e: WeekEvent) => `${e.start.slice(11, 16)}–${(e.end ?? e.start).slice(11, 16)}`
  return (
    <section class="ui-week" aria-label={props.label}>
      <div class="ui-week-head" style:grid-template-columns={`48px repeat(${dates().length}, minmax(0, 1fr))`}>
        <span></span>
        <For each={dates()}>
          {(d) => (
            <span class="ui-week-day" class:ui-today={d === now().slice(0, 10)}>
              {format(d, locale, 'ws')} {+d.slice(8)}
            </span>
          )}
        </For>
      </div>
      <div class="ui-week-allday" style:grid-template-columns={`48px repeat(${dates().length}, minmax(0, 1fr))`}>
        <span class="ui-week-hour">{say('allDay', 'All day')}</span>
        <For each={dates()}>
          {(d) => (
            <ul class="ui-week-list" aria-label={say('allDayOn', '{date}, all day', { date: format(d, locale, 'f') })}>
              <For each={(props.events ?? []).filter((x) => x.allDay && x.start.slice(0, 10) === d)}>
                {(e) => (
                  <li>
                    <button
                      type="button"
                      class={`ui-week-event ui-tone-${e.tone ?? 'accent'}`}
                      on:click={() => emit('open', e.id)}
                    >
                      {e.title}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          )}
        </For>
      </div>
      <div class="ui-week-scroll" style:height={(props.height ?? 384) + 'px'}>
        <div
          class="ui-week-grid"
          style:grid-template-columns={`48px repeat(${dates().length}, minmax(0, 1fr))`}
          style:height={y(to()) + 'px'}
        >
          <div class="ui-week-hours" aria-hidden="true">
            <For each={Array.from({ length: (to() - from()) / 60 }, (_, i) => from() / 60 + i)}>
              {(h) => (
                <span class="ui-week-hour" style:top={(h - from() / 60) * HOUR + 'px'}>
                  {pad(h)}:00
                </span>
              )}
            </For>
          </div>
          <For each={dates()}>
            {(d) => (
              <div
                class="ui-week-col"
                on:drag={withModifiers(
                  (dd: { phase: string; dy: number; event: PointerEvent }, el: HTMLDivElement) => drawn(dd, d, el),
                  ['threshold:4'],
                )}
              >
                <button
                  type="button"
                  class="ui-week-new"
                  on:click={() => emit('create', { start: at(d, from() + 60), end: at(d, from() + 120) })}
                >
                  {say('newEventOn', 'New event on {date}', { date: format(d, locale, 'f') })}
                </button>
                <ul class="ui-week-list" aria-label={format(d, locale, 'f')}>
                  <For each={(props.events ?? []).filter((x) => !x.allDay && x.start.slice(0, 10) === d)}>
                    {(e) => (
                      <li>
                        <button
                          type="button"
                          class={`ui-week-event ui-week-timed ui-tone-${e.tone ?? 'accent'}`}
                          style:top={y(minutes(e.start)) + 'px'}
                          style:height={Math.max(20, y(minutes(e.end ?? e.start)) - y(minutes(e.start))) + 'px'}
                          on:pointerdown={withModifiers(() => {}, ['capture', 'stop'])}
                          on:click={() => emit('open', e.id)}
                        >
                          <span>{e.title}</span>
                          <span class="ui-week-time">{span(e)}</span>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
                <If when={draft()?.d === d}>
                  <span
                    class="ui-week-draft"
                    aria-hidden="true"
                    style:top={y(Math.min(draft()!.a, draft()!.b)) + 'px'}
                    style:height={Math.max(12, Math.abs(y(draft()!.b) - y(draft()!.a))) + 'px'}
                  >
                    {say('newEvent', 'New event')}
                  </span>
                </If>
              </div>
            )}
          </For>
          <If when={dates().includes(now().slice(0, 10)) && minutes(now()) >= from() && minutes(now()) <= to()}>
            <span class="ui-week-now" aria-hidden="true" style:top={y(minutes(now())) + 'px'}></span>
          </If>
        </div>
      </div>
    </section>
  )
}
