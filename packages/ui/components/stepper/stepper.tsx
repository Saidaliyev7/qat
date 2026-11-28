// <Stepper> (qat/ui, 9b B2 wave 2), the .tsx twin of stepper.qx: the same component, the same output.
import { For, If, emits, type Events } from '@qatjs/core'
import { say, listOf } from '../_core/core.ts'
import '../_core/core.css'
import './stepper.css'

export default function Stepper(
  props: { steps: string[]; current: number; label?: string; doneLabel?: string; navigable?: boolean } & Events<{
    step: number
  }>,
) {
  const emit = emits<{ step: number }>()
  return (
    <ol class="ui-stepper" aria-label={props.label}>
      <For each={listOf(props.steps)}>
        {(s, i) => (
          <>
            <If when={i() > 0}>
              <li class="ui-step-line" class:ui-done={i() <= props.current} aria-hidden="true"></li>
            </If>
            <li
              class="ui-step"
              class:ui-done={i() < props.current}
              aria-current={i() === props.current ? 'step' : undefined}
            >
              <If
                when={i() < props.current && props.navigable}
                fallback={
                  <>
                    <span class="ui-step-mark">
                      <If when={i() < props.current} fallback={i() + 1}>
                        <svg
                          viewBox="0 0 16 16"
                          aria-hidden="true"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path d="M3 8.5l3 3 7-7"></path>
                        </svg>
                      </If>
                    </span>
                    <span class="ui-step-label">
                      {s}
                      <If when={i() < props.current}>
                        <span class="ui-sr-only"> ({props.doneLabel ?? say('done', 'done')})</span>
                      </If>
                    </span>
                  </>
                }
              >
                <button type="button" class="ui-step-go" on:click={() => emit('step', i())}>
                  <span class="ui-step-mark">
                    <svg
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <path d="M3 8.5l3 3 7-7"></path>
                    </svg>
                  </span>
                  <span class="ui-step-label">
                    {s}
                    <span class="ui-sr-only"> ({props.doneLabel ?? say('done', 'done')})</span>
                  </span>
                </button>
              </If>
            </li>
          </>
        )}
      </For>
    </ol>
  )
}
