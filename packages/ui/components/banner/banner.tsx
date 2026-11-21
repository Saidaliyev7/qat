// <Banner>, <Callout> (qat/ui, 9b B2 wave 2), the .tsx twin of banner.qx: the same components, the same output.
import { If, emits, state, type Events, type QatNode } from '@qatjs/core'
import '../button/button.css'
import './banner.css'
import { say } from '../_core/core.ts'

export function Banner(
  props: {
    tone?: 'info' | 'success' | 'warning' | 'danger'
    action?: QatNode
    dismissible?: boolean
    dismissLabel?: string
    children?: QatNode
  } & Events<{ dismiss: undefined }>,
) {
  const emit = emits<{ dismiss: undefined }>()
  const shown = state(true)
  return (
    <If when={shown()}>
      <div class={`ui-banner ui-banner-${props.tone ?? 'info'}`} role={props.tone === 'danger' ? 'alert' : 'status'}>
        <svg
          class="ui-banner-icon"
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <If
            when={props.tone === 'warning'}
            fallback={
              <If
                when={props.tone === 'danger'}
                fallback={
                  <If
                    when={props.tone === 'success'}
                    fallback={
                      <>
                        <circle cx="10" cy="10" r="7"></circle>
                        <path d="M10 9v5M10 6.5v.5"></path>
                      </>
                    }
                  >
                    <circle cx="10" cy="10" r="7"></circle>
                    <path d="M6.5 10.5l2.5 2.5 4.5-5"></path>
                  </If>
                }
              >
                <circle cx="10" cy="10" r="7"></circle>
                <path d="M7.5 7.5l5 5M12.5 7.5l-5 5"></path>
              </If>
            }
          >
            <path d="M10 3l8 14H2zM10 8v4M10 14.5v.5"></path>
          </If>
        </svg>
        <span class="ui-banner-text">{props.children}</span>
        <If when={props.action}>
          <span class="ui-banner-action">{props.action}</span>
        </If>
        <If when={props.dismissible}>
          <button
            type="button"
            class="ui-banner-dismiss"
            aria-label={props.dismissLabel ?? say('dismiss', 'Dismiss')}
            on:click={() => (shown.set(false), emit('dismiss', undefined))}
          >
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            >
              <path d="M5 5l10 10M15 5L5 15"></path>
            </svg>
          </button>
        </If>
      </div>
    </If>
  )
}

export function Callout(props: { tone?: 'info' | 'success' | 'warning' | 'danger'; children?: QatNode }) {
  return <div class={`ui-callout ui-banner-${props.tone ?? 'accent'}`}>{props.children}</div>
}
