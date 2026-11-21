// <Kpi> (qat/ui, 9b B2 wave 2), the .tsx twin of kpi.qx: the same component, the same output.
import { If, derived } from '@qatjs/core'
import './kpi.css'

/** the points of a sparkline in a 100 × 24 box */
export const points = (data: number[]) => {
  const lo = Math.min(...data)
  const span = Math.max(...data) - lo || 1
  return data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * 100},${22 - ((v - lo) / span) * 20}`).join(' ')
}

export default function Kpi(props: {
  label: string
  value: string | number
  delta?: number
  deltaText?: string
  good?: 'up' | 'down'
  spark?: number[]
}) {
  const tone = derived(() =>
    !props.delta ? 'neutral' : props.delta > 0 === ((props.good ?? 'up') === 'up') ? 'success' : 'danger',
  )
  return (
    <div class="ui-kpi">
      <span class="ui-kpi-label">{props.label}</span>
      <span class="ui-kpi-value">{props.value}</span>
      <If when={props.deltaText}>
        <span class={`ui-kpi-delta ui-kpi-${tone()}`}>
          <If when={props.delta}>
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              class:ui-kpi-down={props.delta! < 0}
            >
              <path d="M10 15V5M5 10l5-5 5 5"></path>
            </svg>
          </If>
          {props.deltaText}
        </span>
      </If>
      <If when={props.spark && props.spark.length > 1}>
        <svg class={`ui-kpi-spark ui-kpi-${tone()}`} viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
          <polyline
            points={points(props.spark!)}
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            vector-effect="non-scaling-stroke"
          ></polyline>
        </svg>
      </If>
    </div>
  )
}
