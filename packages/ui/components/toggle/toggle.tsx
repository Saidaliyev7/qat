// <Toggle> (qat/ui, 9b B2), the .tsx twin of toggle.qx: the same component, the same output.
import { emits, state, watch, type Events, type QatNode } from '@qatjs/core'
import { uid } from '../_core/core.ts'
import '../_core/core.css'
import './toggle.css'

export default function Toggle(
  props: { checked?: boolean; label: QatNode; disabled?: boolean } & Events<{ 'update:checked': boolean }>,
) {
  const emit = emits<{ 'update:checked': boolean }>()
  const on = state(!!props.checked)
  watch(
    () => props.checked,
    (v) => on.set(!!v),
  )
  const id = `${uid('toggle')}` // (a template literal: the compiler then knows a string is not a signal)
  return (
    <label class="ui-toggle" class:ui-disabled={props.disabled}>
      <span id={id} class="ui-toggle-label">
        {props.label}
      </span>
      <button
        type="button"
        role="switch"
        class="ui-toggle-track"
        aria-labelledby={id}
        aria-checked={on() ? 'true' : 'false'}
        disabled={props.disabled}
        on:click={() => {
          on.set(!on())
          emit('update:checked', on())
        }}
      >
        <span class="ui-toggle-thumb"></span>
      </button>
    </label>
  )
}
