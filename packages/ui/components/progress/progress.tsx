// <Progress>, <ProgressCircle> (qat/ui, 9b B2 wave 2), the .tsx twin of progress.qx: the same components, the same output.
import { If, derived } from '@qatjs/core'
import { finite } from '../_core/core.ts'
import './progress.css'

/**
 * the part done, 0 to 1, or null when it is not known: no value — and one that is no number, or of
 * a max that is none (D356: 0 of 0 done is NaN, and the bar said "NaN %")
 */
const bar = (value: unknown, max: unknown) => {
  const part = Math.min(finite(value) ?? NaN, finite(max) ?? 100) / (finite(max) ?? 100)
  return Number.isFinite(part) ? Math.max(part, 0) : null
}

/** a bar: `value` of `max` (100), or indeterminate without a value */
export function Progress(props: { label: string; value?: number; max?: number; showValue?: boolean }) {
  const pct = derived(() =>
    bar(props.value, props.max) === null ? null : Math.round(bar(props.value, props.max)! * 100),
  )
  return (
    <span class="ui-progress">
      <span
        class="ui-progress-track"
        class:ui-indeterminate={pct() === null}
        role="progressbar"
        aria-label={props.label}
        aria-valuemin="0"
        aria-valuemax={finite(props.max) ?? 100}
        aria-valuenow={finite(props.value)}
      >
        <span class="ui-progress-fill" style:width={pct() === null ? undefined : pct() + '%'}></span>
      </span>
      <If when={pct() !== null && props.showValue !== false}>
        <span class="ui-progress-value" aria-hidden="true">
          {pct()} %
        </span>
      </If>
    </span>
  )
}

/** a ring: `value` of `max` (100), or a spinner without a value */
export function ProgressCircle(props: { label: string; value?: number; max?: number; size?: 16 | 24 | 40 }) {
  // (r = 9 in a 20 × 20 box: the circumference is 2π·9 ≈ 56.55)
  const dash = derived(() => (bar(props.value, props.max) === null ? null : bar(props.value, props.max)! * 56.55))
  return (
    <svg
      class={`ui-progress-circle ui-circle-${props.size ?? 24}`}
      class:ui-indeterminate={dash() === null}
      viewBox="0 0 20 20"
      role="progressbar"
      aria-label={props.label}
      aria-valuemin="0"
      aria-valuemax={finite(props.max) ?? 100}
      aria-valuenow={finite(props.value)}
    >
      <circle class="ui-circle-track" cx="10" cy="10" r="9"></circle>
      <circle
        class="ui-circle-fill"
        cx="10"
        cy="10"
        r="9"
        stroke-dasharray={dash() === null ? '14 56.55' : `${dash()} 56.55`}
      ></circle>
    </svg>
  )
}
