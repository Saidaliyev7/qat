// <Select> and <Combobox> (qat/ui, 9b B2), the .tsx twin of select.qx: the same components, the same output.
import { For, If, derived, effect, emits, mount, shallow, state, watch, withModifiers, type Events, type QatNode } from 'qat'
import { float, step, typeahead, uid } from '../_core/core.ts'
import { Field } from '../input/input.tsx'
import '../_core/core.css'
import '../input/input.css'
import '../menu/menu.css'
import './select.css'

export interface SelectOption {
  value: string
  label: string
  group?: string
  disabled?: boolean
}

interface FieldProps {
  label?: QatNode
  help?: QatNode
  error?: QatNode
  required?: boolean
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  placeholder?: string
}

/** the label split around the first match of `q`: [before, match, after] */
const parts = (label: string, q: string) => {
  const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1
  return at < 0 ? [label, '', ''] : [label.slice(0, at), label.slice(at, at + q.length), label.slice(at + q.length)]
}

/** the listbox: groups, options (the active one, the chosen ones), and the combobox's extra rows */
function Options(props: {
  id: string
  anchor: Element
  options: SelectOption[]
  active: number
  chosen: (o: SelectOption) => boolean
  pick: (i: number) => void
  hover: (i: number) => void
  close: () => void
  multiple?: boolean
  label?: string
  query?: string
  loading?: boolean
  empty?: string
  create?: string
}) {
  let list!: HTMLUListElement
  // (the rows: a group's header before its first option)
  const rows = derived(() => props.options.flatMap((o, i): { o?: SelectOption; i: number; group?: string }[] => (o.group && o.group !== props.options[i - 1]?.group ? [{ group: o.group, i: -1 }, { o, i }] : [{ o, i }])))
  mount(() => float(list, props.anchor, { gap: 4 }))
  effect(() => props.active >= 0 && list.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' }))
  return (
    <ul
      ref={list}
      id={props.id}
      role="listbox"
      aria-label={props.label}
      aria-multiselectable={props.multiple ? 'true' : undefined}
      class="ui-menu ui-options"
      on:outside={(e) => !props.anchor.contains(e.target as Node) && props.close()}
      on:pointerdown={withModifiers(() => {}, ['prevent'])}
    >
      <If
        when={props.loading}
        fallback={
          <If when={!props.options.length && !props.create}>
            <li role="presentation" class="ui-option-note">{props.empty ?? 'No match'}</li>
          </If>
        }
      >
        <li role="presentation" class="ui-option-note"><span class="ui-spinner" aria-hidden="true"></span>Loading</li>
      </If>
      <For each={rows()}>
        {(r) => (
          <If when={r.o} fallback={<li role="presentation" class="ui-menu-group">{r.group}</li>}>
            <li
              id={`${props.id}-${r.i}`}
              role="option"
              class="ui-menu-item"
              aria-selected={props.chosen(r.o!) ? 'true' : 'false'}
              aria-disabled={r.o!.disabled ? 'true' : undefined}
              data-active={props.active === r.i ? '' : undefined}
              on:click={() => !r.o!.disabled && props.pick(r.i)}
              on:pointermove={() => props.active !== r.i && props.hover(r.i)}
            >
              <span class="ui-menu-label">{parts(r.o!.label, props.query ?? '')[0]}<strong class="ui-match">{parts(r.o!.label, props.query ?? '')[1]}</strong>{parts(r.o!.label, props.query ?? '')[2]}</span>
              <If when={props.chosen(r.o!)}><svg class="ui-option-check" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3 3 7-7"></path></svg></If>
            </li>
          </If>
        )}
      </For>
      <If when={props.create}>
        <If when={props.options.length}><li role="separator" class="ui-menu-separator"></li></If>
        <li id={`${props.id}-${props.options.length}`} role="option" aria-selected="false" class="ui-menu-item ui-option-create" data-active={props.active === props.options.length ? '' : undefined} on:click={() => props.pick(props.options.length)} on:pointermove={() => props.hover(props.options.length)}>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M10 4v12M4 10h12"></path></svg>
          Create "{props.create}"
        </li>
      </If>
    </ul>
  )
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
        <Options id={id + '-list'} anchor={trigger} options={props.options} active={active()} chosen={(o) => o.value === chosen()} pick={pick} hover={(i) => active.set(i)} close={() => open.set(false)} />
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
                <button type="button" class="ui-chip-remove" aria-label={`Remove ${labelOf(v())}`} disabled={props.disabled} on:click={withModifiers(() => remove(v()), ['stop'])}>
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
        <Options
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
