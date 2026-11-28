// <Timeline> (qat/ui, 9b B2 wave 2), the .tsx twin of timeline.qx: the same component, the same output.
import { For, If, type QatNode } from '@qatjs/core'
import { listOf } from '../_core/core.ts'
import './timeline.css'

export interface TimelineItem {
  title: QatNode
  time?: string
  /** the machine-readable time (ISO): the time is a <time> then */
  datetime?: string
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral'
}

export default function Timeline(props: { items: TimelineItem[]; label?: string }) {
  return (
    <ol class="ui-timeline" aria-label={props.label}>
      <For each={listOf(props.items)}>
        {(it) => (
          <li class="ui-timeline-item">
            <span class={`ui-timeline-dot ui-tone-${it.tone ?? 'neutral'}`} aria-hidden="true"></span>
            <span class="ui-timeline-text">
              <span>{it.title}</span>
              <If
                when={it.datetime}
                fallback={
                  <If when={it.time}>
                    <span class="ui-timeline-time">{it.time}</span>
                  </If>
                }
              >
                <time class="ui-timeline-time" datetime={it.datetime}>
                  {it.time}
                </time>
              </If>
            </span>
          </li>
        )}
      </For>
    </ol>
  )
}
