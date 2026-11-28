// <Select> (qat/ui, 9b B2), the .tsx twin of select.qx: the same component, the same output. (<Combobox>: combobox/.)
import { If, derived, emits, state, watch, type Events, type QatNode } from '@qatjs/core'
import { step, typeahead, uid, listOf } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import Listbox, { type SelectOption } from '../listbox/listbox.tsx'

export type { SelectOption }
import '../_core/core.css'
import '../input/input.css'
import './select.css'

interface FieldProps {
  label?: QatNode
  help?: QatNode
  error?: QatNode
  required?: boolean
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  placeholder?: string
}

/** one choice from a list; the trigger is a button (select-only combobox) */
export function Select(
  props: FieldProps & { options: SelectOption[]; value?: string } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const chosen = state(props.value)
  watch(
    () => props.value,
    (v) => chosen.set(v),
  )
  const open = state(false)
  const active = state(-1)
  let trigger!: HTMLButtonElement
  const id = `${uid('select')}` // (a template literal: a string, not a signal)
  const find = typeahead()
  const picked = derived(() => listOf(props.options).find((o) => o.value === chosen()))
  const skip = (i: number) => !!listOf(props.options)[i]?.disabled
  const show = () => {
    const at = listOf(props.options).findIndex((o) => o.value === chosen())
    active.set(at >= 0 ? at : (step('Home', 0, listOf(props.options).length, skip) ?? -1))
    open.set(true)
  }
  const pick = (i: number) => {
    const o = listOf(props.options)[i]
    open.set(false)
    // (the row is gone: the options changed while the list was open)
    if (!o) return
    chosen.set(o.value)
    emit('update:value', chosen()!)
  }
  const key = (e: KeyboardEvent) => {
    if (!open())
      return (
        (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') &&
        (e.preventDefault(), show())
      )
    if (e.key === 'Enter' || e.key === ' ')
      return (e.preventDefault(), active() >= 0 && !skip(active()) && pick(active()))
    if (e.key === 'Tab') return open.set(false)
    const next =
      step(e.key, active(), listOf(props.options).length, skip) ??
      find(
        e,
        listOf(props.options).map((o) => o.label),
        active(),
      )
    if (next !== null) (e.preventDefault(), active.set(next))
  }
  return (
    <Field {...props} id={id}>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        class="ui-control ui-select-trigger"
        aria-haspopup="listbox"
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={id + '-list'}
        aria-activedescendant={open() && active() >= 0 ? `${id}-list-${active()}` : undefined}
        aria-invalid={props.error ? 'true' : undefined}
        aria-describedby={props.error || props.help ? id + '-help' : undefined}
        disabled={props.disabled}
        on:click={() => (open() ? open.set(false) : show())}
        on:keydown={key}
        on:escape={(e) => open() && (e.stopPropagation(), open.set(false))}
      >
        <span class="ui-select-value" class:ui-placeholder={!picked()}>
          {picked()?.label ?? props.placeholder ?? ''}
        </span>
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
      </button>
      <If when={open()}>
        <Listbox
          id={id + '-list'}
          anchor={trigger}
          options={listOf(props.options)}
          active={active()}
          chosen={(o) => o.value === chosen()}
          pick={pick}
          hover={(i) => active.set(i)}
          close={() => open.set(false)}
        />
      </If>
    </Field>
  )
}
