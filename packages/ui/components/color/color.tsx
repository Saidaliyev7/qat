// <ColorField> (qat/ui, 9b B2 wave 3), the .tsx twin of color.qx: the same component, the same output.
import { For, If, emits, state, watch, type Events, type QatNode } from '@qatjs/core'
import { uid, say } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import '../_core/core.css'
import '../input/input.css'
import './color.css'

/** `text` as #RRGGBB, or null: #0a66c2, 0A66C2 and #06c all read */
export const hex = (text: string) => {
  const t = text.trim().replace(/^#/, '')
  const full = /^[0-9a-f]{3}$/i.test(t) ? t.replace(/./g, '$&$&') : t
  return /^[0-9a-f]{6}$/i.test(full) ? '#' + full.toUpperCase() : null
}

export default function ColorField(
  props: {
    label: QatNode
    value?: string
    swatches?: string[]
    help?: QatNode
    error?: QatNode
    disabled?: boolean
    invalidText?: string
    pickLabel?: string
  } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const value = state(hex(props.value ?? '') ?? '#000000')
  const text = state(value())
  const bad = state(false)
  const id = `${uid('color')}` // (a template literal: a string, not a signal)
  const show = (v: string) => {
    value.set(v)
    text.set(v)
    bad.set(false)
  }
  // (a colour set from outside is the swatch's and the field's: the field kept the one before, D348)
  watch(
    () => props.value,
    (v) => hex(v ?? '') && show(hex(v ?? '')!),
  )
  // (`typed`: text that is no colour stays the field's, so the next colour shown replaces it)
  const set = (v: string | null, typed?: string) => {
    if (!v) return (typed !== undefined && text.set(typed), bad.set(true))
    show(v)
    emit('update:value', v)
  }
  return (
    <Field
      label={props.label}
      help={props.help}
      error={bad() ? (props.invalidText ?? say('colourFormat', 'Enter a colour as #RRGGBB')) : props.error}
      disabled={props.disabled}
      id={id}
    >
      <span class="ui-control ui-color">
        <label class="ui-color-swatch" style:background={value()}>
          <input
            type="color"
            class="ui-sr-only"
            aria-label={props.pickLabel ?? say('chooseColour', 'Choose a colour')}
            value={value().toLowerCase()}
            disabled={props.disabled}
            on:input={(e, el, v: string) => set(hex(v))}
          />
        </label>
        <input
          id={id}
          class="ui-input ui-mono"
          autocomplete="off"
          spellcheck="false"
          value={text()}
          aria-invalid={bad() || props.error ? 'true' : undefined}
          aria-describedby={bad() || props.error || props.help ? id + '-help' : undefined}
          disabled={props.disabled}
          on:change={(e, el, v: string) => set(hex(v), v)}
        />
      </span>
      <If when={props.swatches}>
        <span class="ui-swatches" role="group" aria-label={say('presets', 'Presets')}>
          <For each={props.swatches!}>
            {(s) => (
              <button
                type="button"
                class="ui-swatch"
                style:background={s}
                aria-label={s}
                aria-pressed={hex(s) === value() ? 'true' : 'false'}
                disabled={props.disabled}
                on:click={() => set(hex(s))}
              ></button>
            )}
          </For>
        </span>
      </If>
    </Field>
  )
}
