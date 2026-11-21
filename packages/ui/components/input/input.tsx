// The input family (qat/ui, 9b B2), the .tsx twin of input.qx: the same components, the same output.
import { If, emits, state, watch, type Events, type QatNode } from '@qatjs/core'
import { uid, say } from '../_core/core.ts'
import '../_core/core.css'
import './input.css'

interface FieldProps {
  label?: QatNode
  help?: QatNode
  /** shown instead of the help, in danger; makes the control aria-invalid */
  error?: QatNode
  required?: boolean
  disabled?: boolean
  readonly?: boolean
  size?: 'sm' | 'md' | 'lg'
  placeholder?: string
  name?: string
}

/** the label, the control (children), the help or the error (the other field components use it too) */
export function Field(props: FieldProps & { id: string; children: QatNode }) {
  return (
    <div
      class={`ui-field ui-size-${props.size ?? 'md'}`}
      class:ui-invalid={!!props.error}
      class:ui-disabled={props.disabled}
    >
      <If when={props.label}>
        <label class="ui-field-label" for={props.id}>
          {props.label}
          <If when={props.required}>
            <span class="ui-required" aria-hidden="true">
              *
            </span>
          </If>
        </label>
      </If>
      {props.children}
      <If
        when={props.error}
        fallback={
          <If when={props.help}>
            <span id={props.id + '-help'} class="ui-field-help">
              {props.help}
            </span>
          </If>
        }
      >
        <span id={props.id + '-help'} class="ui-field-error">
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <circle cx="10" cy="10" r="7"></circle>
            <path d="M7.5 7.5l5 5M12.5 7.5l-5 5"></path>
          </svg>
          {props.error}
        </span>
      </If>
    </div>
  )
}

const described = (p: FieldProps, id: string) => (p.error || p.help ? id + '-help' : undefined)

/** one line of text: label, help or error, prefix/suffix, clear, a counter when `maxLength` is set */
export function TextField(
  props: FieldProps & {
    value?: string
    type?: 'text' | 'email' | 'tel' | 'url'
    prefix?: QatNode
    suffix?: QatNode
    clearable?: boolean
    maxLength?: number
    autocomplete?: string
    inputmode?: 'text' | 'email' | 'tel' | 'url' | 'numeric' | 'decimal'
  } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const text = state(props.value ?? '')
  watch(
    () => props.value,
    (v) => text.set(v ?? ''),
  )
  let input!: HTMLInputElement
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  const set = (v: string) => {
    text.set(v)
    emit('update:value', v)
  }
  return (
    <Field {...props} id={id}>
      <span class="ui-control">
        <If when={props.prefix}>
          <span class="ui-affix">{props.prefix}</span>
        </If>
        <input
          ref={input}
          id={id}
          class="ui-input"
          type={props.type ?? 'text'}
          value={text()}
          name={props.name}
          placeholder={props.placeholder}
          autocomplete={props.autocomplete as AutoFill | undefined}
          inputmode={props.inputmode}
          maxlength={props.maxLength}
          required={props.required}
          disabled={props.disabled}
          readonly={props.readonly}
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={described(props, id)}
          on:input={(e, el, v) => set(v as string)}
        />
        <If when={props.suffix}>
          <span class="ui-affix ui-suffix">{props.suffix}</span>
        </If>
        <If when={props.maxLength}>
          <span class="ui-affix ui-counter">
            {text().length} / {props.maxLength}
          </span>
        </If>
        <If when={props.clearable && text() && !props.disabled && !props.readonly}>
          <button
            type="button"
            class="ui-clear"
            aria-label={say('clear', 'Clear')}
            on:click={() => (set(''), input.focus())}
          >
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            >
              <path d="M6 6l8 8M14 6l-8 8"></path>
            </svg>
          </button>
        </If>
      </span>
    </Field>
  )
}

/** several lines: grows with its text from `rows` (3), a counter when `maxLength` is set */
export function TextArea(
  props: FieldProps & { value?: string; rows?: number; maxLength?: number } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const text = state(props.value ?? '')
  watch(
    () => props.value,
    (v) => text.set(v ?? ''),
  )
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  const grow = (el: HTMLTextAreaElement) => {
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 2 + 'px'
  }
  return (
    <Field {...props} id={id}>
      <span class="ui-control ui-control-area">
        <textarea
          id={id}
          class="ui-input"
          rows={props.rows ?? 3}
          value={text()}
          name={props.name}
          placeholder={props.placeholder}
          maxlength={props.maxLength}
          required={props.required}
          disabled={props.disabled}
          readonly={props.readonly}
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={described(props, id)}
          on:input={(e, el, v) => {
            text.set(v)
            grow(el)
            emit('update:value', v)
          }}
        ></textarea>
        <If when={props.maxLength}>
          <span class="ui-counter ui-counter-corner">
            {text().length} / {props.maxLength}
          </span>
        </If>
      </span>
    </Field>
  )
}

/** a number with its unit and a stepper; ↑/↓ step too. `value` is a number, or null when empty */
export function NumberField(
  props: FieldProps & { value?: number | null; unit?: QatNode; min?: number; max?: number; step?: number } & Events<{
      'update:value': number | null
    }>,
) {
  const emit = emits<{ 'update:value': number | null }>()
  let input!: HTMLInputElement
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  const now = (el: HTMLInputElement) => (el.value === '' ? null : el.valueAsNumber)
  const changed = (el: HTMLInputElement) => emit('update:value', now(el))
  // (the field is the user's while they type: "1." is no number yet, and reads as empty — written
  // back from the value it was the field cleared, and 1.5 could not be typed. A value from outside
  // is written only when it is another number than the field holds, D348)
  const first = `${props.value ?? ''}` // (a template literal: a string, not a signal)
  watch(
    () => props.value,
    (v) => (v ?? null) !== now(input) && (input.value = `${v ?? ''}`),
  )
  const by = (up: boolean) => {
    up ? input.stepUp() : input.stepDown()
    changed(input)
  }
  return (
    <Field {...props} id={id}>
      <span class="ui-control ui-control-number">
        <input
          ref={input}
          id={id}
          class="ui-input ui-mono"
          type="number"
          value={first}
          name={props.name}
          min={props.min}
          max={props.max}
          step={props.step ?? 1}
          placeholder={props.placeholder}
          required={props.required}
          disabled={props.disabled}
          readonly={props.readonly}
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={described(props, id)}
          on:input={(e, el) => changed(el)}
        />
        <If when={props.unit}>
          <span class="ui-affix ui-suffix">{props.unit}</span>
        </If>
        <span class="ui-stepper">
          <button
            type="button"
            tabindex="-1"
            aria-label={say('increase', 'Increase')}
            disabled={props.disabled || props.readonly}
            on:click={() => by(true)}
          >
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M6 12l4-4 4 4"></path>
            </svg>
          </button>
          <button
            type="button"
            tabindex="-1"
            aria-label={say('decrease', 'Decrease')}
            disabled={props.disabled || props.readonly}
            on:click={() => by(false)}
          >
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M6 8l4 4 4-4"></path>
            </svg>
          </button>
        </span>
      </span>
    </Field>
  )
}

/** a password with show and hide, and an optional strength meter (0–4) with its words */
export function PasswordField(
  props: FieldProps & {
    value?: string
    strength?: 0 | 1 | 2 | 3 | 4
    strengthText?: QatNode
    autocomplete?: string
  } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const shown = state(false)
  const id = `${uid('field')}` // (a template literal: the compiler then knows a string is not a signal)
  return (
    <Field {...props} id={id}>
      <span class="ui-control">
        <input
          id={id}
          class="ui-input"
          type={shown() ? 'text' : 'password'}
          value={props.value ?? ''}
          name={props.name}
          autocomplete={(props.autocomplete ?? 'current-password') as AutoFill}
          placeholder={props.placeholder}
          required={props.required}
          disabled={props.disabled}
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={described(props, id)}
          on:input={(e, el, v) => emit('update:value', v as string)}
        />
        <button
          type="button"
          class="ui-clear"
          aria-label={say('showPassword', 'Show password')}
          aria-pressed={shown() ? 'true' : 'false'}
          disabled={props.disabled}
          on:click={() => shown.set(!shown())}
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"></path>
            <circle cx="10" cy="10" r="2.5"></circle>
          </svg>
        </button>
      </span>
      <If when={props.strength !== undefined}>
        <span class={`ui-strength ui-strength-${props.strength}`} aria-hidden="true">
          <i></i>
          <i></i>
          <i></i>
          <i></i>
        </span>
        <If when={props.strengthText}>
          <span class="ui-field-help" role="status">
            {props.strengthText}
          </span>
        </If>
      </If>
    </Field>
  )
}

/** a search box: its icon, and a shortcut hint (`hint="⌘K"`); `label` names it (there is no visible label) */
export function SearchField(
  props: {
    label: string
    value?: string
    placeholder?: string
    hint?: string
    disabled?: boolean
    size?: 'sm' | 'md' | 'lg'
  } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  return (
    <span class={`ui-field ui-size-${props.size ?? 'md'}`}>
      <span class="ui-control ui-control-search">
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        >
          <circle cx="9" cy="9" r="5.5"></circle>
          <path d="M13 13l4 4"></path>
        </svg>
        <input
          class="ui-input"
          type="search"
          aria-label={props.label}
          value={props.value ?? ''}
          placeholder={props.placeholder}
          disabled={props.disabled}
          on:input={(e, el, v) => emit('update:value', v as string)}
        />
        <If when={props.hint}>
          <kbd class="ui-kbd">{props.hint}</kbd>
        </If>
      </span>
    </span>
  )
}
