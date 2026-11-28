// <Slider>, <RangeSlider>, <Rating> (qat/ui, 9b B2 wave 3), the .tsx twin of slider.qx: the same components, the same output.
import { For, If, emits, shallow, state, watch, type Events } from '@qatjs/core'
import { count, finite, uid, say } from '../_core/core.ts'
import '../_core/core.css'
import './slider.css'

/** `v` on the grid of `step` from `min`, inside [min, max] */
export const snap = (v: number, min: number, max: number, step: number) =>
  Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min))

/**
 * a range's two values when they are two numbers, else undefined (D358: a value that is NaN — a
 * number not yet known, 0 of 0 — was drawn, and said to a screen reader, as "NaN")
 */
const pair = (v: unknown) =>
  Array.isArray(v) && finite(v[0]) !== undefined && finite(v[1]) !== undefined ? (v as [number, number]) : undefined

/** the track and its thumbs (one, or two for a range): keys, pointer, the value over a thumb */
function Rail(props: {
  label: string
  values: number[]
  min: number
  max: number
  step: number
  ticks?: number
  names?: string[]
  text?: (v: number) => string
  disabled?: boolean
  set: (i: number, v: number) => void
}) {
  let track!: HTMLDivElement
  const held = state(-1)
  const id = `${uid('slider')}` // (a template literal: a string, not a signal)
  // (a track of no length — min and max the same — is all at its start: it was NaN %, D348)
  const pct = (v: number) => ((v - props.min) / (props.max - props.min || 1)) * 100
  const at = (x: number) => {
    const r = track.getBoundingClientRect()
    return snap(props.min + ((x - r.left) / (r.width || 1)) * (props.max - props.min), props.min, props.max, props.step)
  }
  const key = (e: KeyboardEvent, i: number) => {
    const v = props.values[i]
    const s = props.step
    const k = e.key
    const to =
      k === 'ArrowLeft' || k === 'ArrowDown'
        ? v - s
        : k === 'ArrowRight' || k === 'ArrowUp'
          ? v + s
          : k === 'PageDown'
            ? v - 10 * s
            : k === 'PageUp'
              ? v + 10 * s
              : k === 'Home'
                ? props.min
                : k === 'End'
                  ? props.max
                  : null
    if (to !== null) (e.preventDefault(), props.set(i, snap(to, props.min, props.max, s)))
  }
  // (a press on the track: the nearer thumb comes, takes the focus, and follows the pointer)
  const dragged = (d: { phase: string; event: PointerEvent }) => {
    if (props.disabled) return
    const v = at(d.event.clientX)
    if (d.phase === 'start') {
      // (held back: the press would otherwise take the focus off the thumb it gives it to)
      d.event.preventDefault()
      const near = props.values.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(props.values[b] - v) ? i : b), 0)
      held.set(near)
      track.querySelectorAll<HTMLElement>('[role=slider]')[near]?.focus()
    }
    if (held() >= 0) props.set(held(), v)
    if (d.phase === 'end') held.set(-1)
  }
  return (
    <div class="ui-slider" class:ui-disabled={props.disabled}>
      <span id={id} class="ui-field-label">
        {props.label}
      </span>
      <div ref={track} class="ui-rail" on:drag={(d) => dragged(d)}>
        <span
          class="ui-rail-fill"
          style:left={(props.values.length > 1 ? pct(props.values[0]) : 0) + '%'}
          style:right={100 - pct(props.values[props.values.length - 1]) + '%'}
        ></span>
        <If when={props.ticks}>
          <For each={Array.from({ length: count(props.ticks) }, (_, k) => k)}>
            {(t) => <span class="ui-tick" style:left={(t / (props.ticks! - 1 || 1)) * 100 + '%'}></span>}
          </For>
        </If>
        {/* (by index, never by value: a thumb is the same node while its value changes, and keeps the focus) */}
        <For each={props.values.length > 1 ? [0, 1] : [0]}>
          {(i) => (
            <span
              role="slider"
              tabindex={props.disabled ? undefined : '0'}
              class="ui-thumb"
              data-held={held() === i ? '' : undefined}
              style:left={pct(props.values[i]) + '%'}
              aria-labelledby={props.names ? undefined : id}
              aria-label={props.names ? [props.label, props.names[i]].filter(Boolean).join(', ') : undefined}
              aria-valuemin={i ? props.values[0] : props.min}
              aria-valuemax={i < props.values.length - 1 ? props.values[i + 1] : props.max}
              aria-valuenow={props.values[i]}
              aria-valuetext={props.text?.(props.values[i])}
              aria-disabled={props.disabled ? 'true' : undefined}
              on:keydown={(e) => !props.disabled && key(e, i)}
            >
              <span class="ui-thumb-value" aria-hidden="true">
                {props.text?.(props.values[i]) ?? props.values[i]}
              </span>
            </span>
          )}
        </For>
      </div>
    </div>
  )
}

/** one value on a track; `bind:value` */
export function Slider(
  props: {
    label: string
    value?: number
    min?: number
    max?: number
    step?: number
    ticks?: number
    text?: (v: number) => string
    disabled?: boolean
  } & Events<{ 'update:value': number }>,
) {
  const emit = emits<{ 'update:value': number }>()
  const v = state(finite(props.value) ?? finite(props.min) ?? 0)
  watch(
    () => props.value,
    (x) => v.set(finite(x) ?? v()),
  )
  return (
    <Rail
      label={props.label}
      values={[v()]}
      min={finite(props.min) ?? 0}
      max={finite(props.max) ?? 100}
      step={props.step ?? 1}
      ticks={props.ticks}
      text={props.text}
      disabled={props.disabled}
      set={(i, x) => x !== v() && (v.set(x), emit('update:value', x))}
    />
  )
}

/** a range between two thumbs that never cross; `bind:value` ([low, high]) */
export function RangeSlider(
  props: {
    label: string
    value?: [number, number]
    min?: number
    max?: number
    step?: number
    ticks?: number
    text?: (v: number) => string
    names?: [string, string]
    disabled?: boolean
  } & Events<{ 'update:value': number[] }>,
) {
  const emit = emits<{ 'update:value': number[] }>()
  const v = shallow<[number, number]>(pair(props.value) ?? [finite(props.min) ?? 0, finite(props.max) ?? 100])
  watch(
    () => props.value,
    (x) => v.set(pair(x) ?? v()),
  )
  const set = (i: number, x: number) => {
    const next: [number, number] = i ? [v()[0], Math.max(x, v()[0])] : [Math.min(x, v()[1]), v()[1]]
    if (next[0] === v()[0] && next[1] === v()[1]) return
    v.set(next)
    emit('update:value', next)
  }
  return (
    <Rail
      label={props.label}
      values={v()}
      min={finite(props.min) ?? 0}
      max={finite(props.max) ?? 100}
      step={props.step ?? 1}
      ticks={props.ticks}
      text={props.text}
      names={props.names ?? [say('minimum', 'minimum'), say('maximum', 'maximum')]}
      disabled={props.disabled}
      set={set}
    />
  )
}

/** stars as diamonds: 1 to `max` (5), in halves with `half`; a slider ("3.5 of 5"); `bind:value` */
export function Rating(
  props: { label: string; value?: number; max?: number; half?: boolean; disabled?: boolean } & Events<{
    'update:value': number
  }>,
) {
  const emit = emits<{ 'update:value': number }>()
  const v = state(finite(props.value) ?? 0)
  watch(
    () => props.value,
    (x) => v.set(finite(x) ?? v()),
  )
  const max = `${count(props.max ?? 5, 100) || 5}` // (a template literal: a string, not a signal)
  const step = () => (props.half ? 0.5 : 1)
  const set = (x: number) => {
    const n = Math.min(+max, Math.max(step(), x))
    if (n !== v()) (v.set(n), emit('update:value', n))
  }
  const key = (e: KeyboardEvent) => {
    const k = e.key
    const to =
      k === 'ArrowLeft' || k === 'ArrowDown'
        ? v() - step()
        : k === 'ArrowRight' || k === 'ArrowUp'
          ? v() + step()
          : k === 'Home'
            ? step()
            : k === 'End'
              ? +max
              : null
    if (to !== null) (e.preventDefault(), set(to))
  }
  return (
    <span class="ui-rating" class:ui-disabled={props.disabled}>
      <span
        role="slider"
        tabindex={props.disabled ? undefined : '0'}
        class="ui-rating-stars"
        aria-label={props.label}
        aria-valuemin={step()}
        aria-valuemax={max}
        aria-valuenow={v() || undefined}
        aria-valuetext={say('outOf', '{n} of {count}', { n: v(), count: max })}
        aria-disabled={props.disabled ? 'true' : undefined}
        on:keydown={(e) => !props.disabled && key(e)}
      >
        <For each={Array.from({ length: +max }, (_, k) => k)}>
          {(i) => (
            // qat-ignore QX-A11Y-CLICK — a click on a star is the pointer's way; the keys are the slider's
            <span
              class="ui-star"
              class:ui-full={v() >= i + 1}
              class:ui-half={v() === i + 0.5}
              on:click={(e, el) => !props.disabled && set(i + (props.half && e.offsetX < el.offsetWidth / 2 ? 0.5 : 1))}
            ></span>
          )}
        </For>
      </span>
      <span class="ui-rating-text" aria-hidden="true">
        {v() ? say('outOf', '{n} of {count}', { n: v(), count: max }) : ''}
      </span>
    </span>
  )
}
