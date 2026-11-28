// <Combobox> (qat/ui, 9b B2), the .tsx twin of combobox.qx: the same component, the same output.
import { For, If, derived, emits, shallow, state, watch, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { step, uid, say, listOf } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import Listbox, { type SelectOption } from '../listbox/listbox.tsx'
import '../_core/core.css'
import '../input/input.css'
import '../select/select.css'
import './combobox.css'

interface FieldProps {
  label?: QatNode
  help?: QatNode
  error?: QatNode
  required?: boolean
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  placeholder?: string
}

/** a searchable choice — one (`value`) or several (`multiple`, `values`, shown as chips) */
export function Combobox(
  props: FieldProps & {
    options: SelectOption[]
    value?: string
    values?: string[]
    multiple?: boolean
    maxChips?: number
    loading?: boolean
    creatable?: boolean
    empty?: string
  } & Events<{ 'update:value': string | undefined; 'update:values': string[]; create: string }>,
) {
  const emit = emits<{ 'update:value': string | undefined; 'update:values': string[]; create: string }>()
  const chosen = state(props.value)
  watch(
    () => props.value,
    (v) => chosen.set(v),
  )
  const many = shallow<string[]>(props.values ?? [])
  watch(
    () => props.values,
    (v) => many.set(v ?? []),
  )
  const labelOf = (v: string | undefined) => listOf(props.options).find((o) => o.value === v)?.label ?? v ?? ''
  const query = state(props.multiple ? '' : labelOf(props.value))
  // (the field shows the chosen one's label. When that changes under it — the options arrived after
  // the value, the value was set from outside or taken away — the field follows, unless the user
  // has typed something else: it showed the id, and searched the options for it)
  watch(
    () => labelOf(chosen()),
    (now, before) => !props.multiple && query() === before && query.set(now),
  )
  const open = state(false)
  const active = state(-1)
  let input!: HTMLInputElement
  let control!: HTMLSpanElement
  const id = `${uid('combobox')}` // (a template literal: a string, not a signal)
  // (a single choice shows its label in the input: all options until the text changes)
  const typed = derived(() => (props.multiple || query() !== labelOf(chosen()) ? query().trim() : ''))
  const shown = derived(() =>
    typed()
      ? listOf(props.options).filter((o) => o.label.toLowerCase().includes(typed().toLowerCase()))
      : listOf(props.options),
  )
  const create = derived(() =>
    props.creatable && typed() && !shown().some((o) => o.label.toLowerCase() === typed().toLowerCase()) ? typed() : '',
  )
  const rows = () => shown().length + (create() ? 1 : 0)
  const skip = (i: number) => !!shown()[i]?.disabled
  const pick = (i: number) => {
    if (i === shown().length)
      return (emit('create', create()), query.set(props.multiple ? '' : create()), open.set(false))
    const o = shown()[i]
    // (the row is gone: the options changed between the pointer and the click)
    if (!o) return
    if (props.multiple) {
      many.set(many().includes(o.value) ? many().filter((v) => v !== o.value) : [...many(), o.value])
      emit('update:values', many())
      query.set('')
      return input.focus()
    }
    chosen.set(o.value)
    query.set(o.label)
    open.set(false)
    emit('update:value', o.value)
  }
  // (closed without a choice: the field emptied gives the value up, any other text goes back to the
  // chosen one's label — it stayed there as if it were chosen. Many: what was typed to search goes)
  const shut = () => {
    open.set(false)
    if (props.multiple) return query.set('')
    if (query().trim() || chosen() === undefined) return query.set(labelOf(chosen()))
    chosen.set(undefined)
    emit('update:value', undefined)
  }
  const remove = (v: string) => {
    many.set(many().filter((x) => x !== v))
    emit('update:values', many())
    input.focus()
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Backspace' && props.multiple && !query() && many().length) return remove(many()[many().length - 1])
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open())
        return (open.set(true), active.set(step(e.key === 'ArrowUp' ? 'End' : 'Home', 0, rows(), skip) ?? -1))
      const next = step(e.key, active(), rows(), skip)
      if (next !== null) active.set(next)
      return
    }
    if (e.key === 'Enter' && open() && active() >= 0 && active() < rows() && !skip(active()))
      return (e.preventDefault(), pick(active()))
    if (e.key === 'Tab') shut()
  }
  return (
    <Field {...props} id={id}>
      {/* qat-ignore QX-A11Y-CLICK — the click only focuses the input inside, which has the keys */}
      <span
        ref={control}
        class="ui-control ui-combobox"
        class:ui-multiple={props.multiple}
        on:click={() => input.focus()}
      >
        <If when={props.multiple}>
          <For each={many().slice(0, props.maxChips ?? 2)} key={(v) => v}>
            {(v) => (
              <span class="ui-chip">
                {labelOf(v())}
                <button
                  type="button"
                  class="ui-chip-remove"
                  aria-label={say('removeItem', 'Remove {name}', { name: labelOf(v()) })}
                  disabled={props.disabled}
                  on:click={withModifiers(() => remove(v()), ['stop'])}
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
              </span>
            )}
          </For>
          <If when={many().length > (props.maxChips ?? 2)}>
            <span class="ui-chip-more">+{many().length - (props.maxChips ?? 2)}</span>
          </If>
        </If>
        <input
          ref={input}
          id={id}
          class="ui-input"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open() ? 'true' : 'false'}
          aria-controls={id + '-list'}
          aria-activedescendant={open() && active() >= 0 ? `${id}-list-${active()}` : undefined}
          aria-invalid={props.error ? 'true' : undefined}
          aria-describedby={props.error || props.help ? id + '-help' : undefined}
          autocomplete="off"
          value={query()}
          placeholder={props.multiple && many().length ? '' : props.placeholder}
          required={props.required}
          disabled={props.disabled}
          on:input={(e, el, v) => {
            query.set(v as string)
            open.set(true)
            active.set(step('Home', 0, rows(), skip) ?? -1)
          }}
          on:keydown={key}
          on:escape={(e) => open() && (e.stopPropagation(), open.set(false))}
        />
        <If when={props.loading}>
          <span class="ui-spinner" aria-hidden="true"></span>
        </If>
        <svg
          class="ui-select-chevron"
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M5 8l5 5 5-5"></path>
        </svg>
      </span>
      <If when={open()}>
        <Listbox
          id={id + '-list'}
          anchor={control}
          options={shown()}
          active={active()}
          chosen={(o) => (props.multiple ? many().includes(o.value) : o.value === chosen())}
          pick={pick}
          hover={(i) => active.set(i)}
          close={shut}
          multiple={props.multiple}
          query={typed()}
          loading={props.loading}
          empty={props.empty}
          create={create()}
        />
      </If>
    </Field>
  )
}
