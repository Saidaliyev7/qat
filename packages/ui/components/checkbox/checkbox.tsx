// <Checkbox> and <RadioGroup> (qat/ui, 9b B2), the .tsx twin of checkbox.qx: the same components, the same output.
import { For, If, effect, emits, state, watch, type Events, type QatNode } from '@qatjs/core'
import { uid, listOf } from '../_core/core.ts'
import '../_core/core.css'
import './checkbox.css'

export function Checkbox(
  props: {
    checked?: boolean
    indeterminate?: boolean
    label: QatNode
    description?: QatNode
    disabled?: boolean
    name?: string
    value?: string
  } & Events<{ 'update:checked': boolean }>,
) {
  const emit = emits<{ 'update:checked': boolean }>()
  const on = state(!!props.checked)
  watch(
    () => props.checked,
    (v) => on.set(!!v),
  )
  let input!: HTMLInputElement
  effect(() => (input.indeterminate = !!props.indeterminate))
  return (
    <label class="ui-check" class:ui-disabled={props.disabled}>
      <input
        ref={input}
        type="checkbox"
        class="ui-check-input"
        name={props.name}
        value={props.value}
        checked={on()}
        disabled={props.disabled}
        on:change={(e, el, v: boolean) => {
          on.set(v)
          emit('update:checked', v)
        }}
      />
      <span class="ui-check-box" aria-hidden="true">
        <svg
          class="ui-check-mark"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M3 8.5l3 3 7-7"></path>
        </svg>
        <svg
          class="ui-check-bar"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <path d="M4 8h8"></path>
        </svg>
      </span>
      <span class="ui-check-text">
        <span>{props.label}</span>
        <If when={props.description}>
          <span class="ui-check-desc">{props.description}</span>
        </If>
      </span>
    </label>
  )
}

export interface RadioOption {
  value: string
  label: QatNode
  description?: QatNode
  disabled?: boolean
}

export function RadioGroup(
  props: {
    options: RadioOption[]
    value?: string
    label: QatNode
    variant?: 'list' | 'card'
    disabled?: boolean
    name?: string
  } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const chosen = state(props.value)
  watch(
    () => props.value,
    (v) => chosen.set(v),
  )
  const name = `${props.name ?? uid('radio')}` // (a template literal: a string, not a signal)
  return (
    <fieldset class={`ui-radio-group ui-radio-${props.variant ?? 'list'}`} disabled={props.disabled}>
      <legend class="ui-field-label">{props.label}</legend>
      <For each={listOf(props.options)} key={(o) => o.value}>
        {(o) => (
          <label class="ui-check ui-radio" class:ui-disabled={o().disabled}>
            <input
              type="radio"
              class="ui-check-input"
              name={name}
              value={o().value}
              checked={o().value === chosen()}
              disabled={o().disabled}
              on:change={() => {
                chosen.set(o().value)
                emit('update:value', o().value)
              }}
            />
            <span class="ui-radio-dot" aria-hidden="true"></span>
            <span class="ui-check-text">
              <span class="ui-radio-label">{o().label}</span>
              <If when={o().description}>
                <span class="ui-check-desc">{o().description}</span>
              </If>
            </span>
          </label>
        )}
      </For>
    </fieldset>
  )
}
