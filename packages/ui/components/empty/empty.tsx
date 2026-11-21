// <EmptyState> (qat/ui, 9b B2 wave 2), the .tsx twin of empty.qx: the same component, the same output.
import { If, type QatNode } from '@qatjs/core'
import './empty.css'

export default function EmptyState(props: { title: QatNode; icon?: QatNode; action?: QatNode; children?: QatNode }) {
  return (
    <div class="ui-empty">
      <If
        when={props.icon}
        fallback={
          <svg
            class="ui-empty-icon"
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <circle cx="9" cy="9" r="5.5"></circle>
            <path d="M13.5 13.5L17 17"></path>
          </svg>
        }
      >
        <span class="ui-empty-icon" aria-hidden="true">
          {props.icon}
        </span>
      </If>
      <p class="ui-empty-title">{props.title}</p>
      <If when={props.children}>
        <p class="ui-empty-body">{props.children}</p>
      </If>
      <If when={props.action}>
        <div class="ui-empty-action">{props.action}</div>
      </If>
    </div>
  )
}
