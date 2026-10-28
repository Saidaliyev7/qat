// <Select> and <Combobox> (qat/ui, 9b B2), the .tsx twin of select.qx: the same components, the same output.
import { For, If, derived, emits, shallow, state, watch, withModifiers, type Events, type QatNode } from 'qat'
import { step, typeahead, uid, say } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import Listbox, { type SelectOption } from '../listbox/listbox.tsx'

export type { SelectOption }
import '../_core/core.css'
import '../input/input.css'
import '../menu/menu.css'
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
export function Select(props: FieldProps & { options: SelectOption[]; value?: string } & Events<{ 'update:value': string }>) {
  const emit = emits<{ 'update:value': string }>()
  const chosen = state(props.value)
  watch(() => props.value, (v) => chosen.set(v))
  const open = state(false)
  const active = state(-1)
  let trigger!: HTMLButtonElement
  const id = `${uid('select')}` // (a template literal: a string, not a signal)
  const find = typeahead()
  const picked = derived(() => props.options.find((o) => o.value === chosen()))
  const skip = (i: number) => !!props.options[i].disabled
  const show = () => {
    const at = props.options.findIndex((o) => o.value === chosen())
    active.set(at >= 0 ? at : (step('Home', 0, props.options.length, skip) ?? -1))
    open.set(true)
  }
  const pick = (i: number) => {
    chosen.set(props.options[i].value)
    open.set(false)
    emit('update:value', chosen()!)
  }
  const key = (e: KeyboardEvent) => {
    if (!open()) return (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), show())
    if (e.key === 'Enter' || e.key === ' ') return e.preventDefault(), active() >= 0 && !skip(active()) && pick(active())
    if (e.key === 'Tab') return open.set(false)
    const next = step(e.key, active(), props.options.length, skip) ?? find(e.key, props.options.map((o) => o.label), active())
    if (next !== null) e.preventDefault(), active.set(next)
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
        <span class="ui-select-value" class:ui-placeholder={!picked()}>{picked()?.label ?? props.placeholder ?? ''}</span>
        <svg class="ui-select-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg>
      </button>
      <If when={open()}>
        <Listbox id={id + '-list'} anchor={trigger} options={props.options} active={active()} chosen={(o) => o.value === chosen()} pick={pick} hover={(i) => active.set(i)} close={() => open.set(false)} />
      </If>
    </Field>
  )
}

/** a searchable choice — one (`value`) or several (`multiple`, `values`, shown as chips) */
export function Combobox(props: FieldProps & { options: SelectOption[]; value?: string; values?: string[]; multiple?: boolean; maxChips?: number; loading?: boolean; creatable?: boolean; empty?: string } & Events<{ 'update:value': string; 'update:values': string[]; create: string }>) {
  const emit = emits<{ 'update:value': string; 'update:values': string[]; create: string }>()
  const chosen = state(props.value)
  watch(() => props.value, (v) => chosen.set(v))
  const many = shallow<string[]>(props.values ?? [])
  watch(() => props.values, (v) => many.set(v ?? []))
  const labelOf = (v: string | undefined) => props.options.find((o) => o.value === v)?.label ?? v ?? ''
  const query = state(props.multiple ? '' : labelOf(props.value))
  const open = state(false)
  const active = state(-1)
  let input!: HTMLInputElement
  let control!: HTMLSpanElement
  const id = `${uid('combobox')}` // (a template literal: a string, not a signal)
  // (a single choice shows its label in the input: all options until the text changes)
  const typed = derived(() => (props.multiple || query() !== labelOf(chosen()) ? query().trim() : ''))
  const shown = derived(() => (typed() ? props.options.filter((o) => o.label.toLowerCase().includes(typed().toLowerCase())) : props.options))
  const create = derived(() => (props.creatable && typed() && !shown().some((o) => o.label.toLowerCase() === typed().toLowerCase()) ? typed() : ''))
  const rows = () => shown().length + (create() ? 1 : 0)
  const skip = (i: number) => !!shown()[i]?.disabled
  const pick = (i: number) => {
    if (i === shown().length) return emit('create', create()), query.set(props.multiple ? '' : create()), open.set(false)
    const o = shown()[i]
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
  const remove = (v: string) => {
    many.set(many().filter((x) => x !== v))
    emit('update:values', many())
    input.focus()
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Backspace' && props.multiple && !query() && many().length) return remove(many()[many().length - 1])
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open()) return open.set(true), active.set(step(e.key === 'ArrowUp' ? 'End' : 'Home', 0, rows(), skip) ?? -1)
      const next = step(e.key, active(), rows(), skip)
      if (next !== null) active.set(next)
      return
    }
    if (e.key === 'Enter' && open() && active() >= 0 && active() < rows() && !skip(active())) return e.preventDefault(), pick(active())
    if (e.key === 'Tab') open.set(false)
  }
  return (
    <Field {...props} id={id}>
      {/* qat-ignore QX-A11Y-CLICK — the click only focuses the input inside, which has the keys */}
      <span ref={control} class="ui-control ui-combobox" class:ui-multiple={props.multiple} on:click={() => input.focus()}>
        <If when={props.multiple}>
          <For each={many().slice(0, props.maxChips ?? 2)} key={(v) => v}>
            {(v) => (
              <span class="ui-chip">
                {labelOf(v())}
                <button type="button" class="ui-chip-remove" aria-label={say('removeItem', 'Remove {name}', { name: labelOf(v()) })} disabled={props.disabled} on:click={withModifiers(() => remove(v()), ['stop'])}>
                  <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M6 6l8 8M14 6l-8 8"></path></svg>
                </button>
              </span>
            )}
          </For>
          <If when={many().length > (props.maxChips ?? 2)}><span class="ui-chip-more">+{many().length - (props.maxChips ?? 2)}</span></If>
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
        <If when={props.loading}><span class="ui-spinner" aria-hidden="true"></span></If>
        <svg class="ui-select-chevron" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 5 5-5"></path></svg>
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
          close={() => open.set(false)}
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
