// <Skeleton> (qat/ui, 9b B2 wave 2), the .tsx twin of skeleton.qx: the same component, the same output.
import { For, If } from '@qatjs/core'
import './skeleton.css'
import { count, say } from '../_core/core.ts'

/** the widths the lines take in turn */
const WIDTHS = [60, 90, 75]

export default function Skeleton(props: { lines?: number; avatar?: boolean; button?: boolean; label?: string }) {
  return (
    <div class="ui-skel" role="status" aria-label={props.label ?? say('loading', 'Loading')}>
      <If when={props.avatar}>
        <span class="ui-skel-shape ui-skel-avatar" aria-hidden="true"></span>
      </If>
      <span class="ui-skel-lines" aria-hidden="true">
        <For each={Array.from({ length: count(props.lines ?? 3) }, (_, i) => i)}>
          {(i) => <span class="ui-skel-shape ui-skel-line" style:width={WIDTHS[i % 3] + '%'}></span>}
        </For>
        <If when={props.button}>
          <span class="ui-skel-shape ui-skel-button"></span>
        </If>
      </span>
    </div>
  )
}
