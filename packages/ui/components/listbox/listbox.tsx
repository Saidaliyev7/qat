// <Listbox> (qat/ui, 9b B2), the .tsx twin of listbox.qx: the same component, the same output.
import { For, If, derived, effect, mount, withModifiers } from '@qatjs/core'
import { float, say, listOf } from '../_core/core.ts'
import '../_core/core.css'
import '../menu/menu.css'
import './listbox.css'

export interface SelectOption {
  value: string
  label: string
  group?: string
  disabled?: boolean
  /** shown on the right: a shortcut (the command palette) */
  hint?: string
}

/** the label split around the first match of `q`: [before, match, after] */
const parts = (label: string, q: string) => {
  const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1
  return at < 0 ? [label, '', ''] : [label.slice(0, at), label.slice(at, at + q.length), label.slice(at + q.length)]
}

/** the listbox: groups, options (the active one, the chosen ones), and the combobox's extra rows */
export default function Listbox(props: {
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
  /** in place, not floating: the list of a command palette */
  inline?: boolean
}) {
  let list!: HTMLUListElement
  // (the rows: a group's header before its first option)
  const rows = derived(() =>
    listOf(props.options).flatMap((o, i): { o?: SelectOption; i: number; group?: string; p?: string[] }[] => {
      const row = { o, i, p: parts(o.label, props.query ?? '') }
      return o.group && o.group !== listOf(props.options)[i - 1]?.group ? [{ group: o.group, i: -1 }, row] : [row]
    }),
  )
  mount(() => !props.inline && float(list, props.anchor, { gap: 4 }))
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
          <If when={!listOf(props.options).length && !props.create}>
            <li role="presentation" class="ui-option-note">
              {props.empty ?? say('noMatch', 'No match')}
            </li>
          </If>
        }
      >
        <li role="presentation" class="ui-option-note">
          <span class="ui-spinner" aria-hidden="true"></span>
          {say('loading', 'Loading')}
        </li>
      </If>
      <For each={rows()}>
        {(r) => (
          <If
            when={r.o}
            fallback={
              <li role="presentation" class="ui-menu-group">
                {r.group}
              </li>
            }
          >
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
              <span class="ui-menu-label">
                {r.p![0]}
                <strong class="ui-match">{r.p![1]}</strong>
                {r.p![2]}
              </span>
              <If when={r.o!.hint}>
                <kbd class="ui-menu-kbd">{r.o!.hint}</kbd>
              </If>
              <If when={props.chosen(r.o!)}>
                <svg
                  class="ui-option-check"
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
            </li>
          </If>
        )}
      </For>
      <If when={props.create}>
        <li
          id={`${props.id}-${listOf(props.options).length}`}
          role="option"
          aria-selected="false"
          class="ui-menu-item ui-option-create"
          class:ui-after={listOf(props.options).length > 0}
          data-active={props.active === listOf(props.options).length ? '' : undefined}
          on:click={() => props.pick(listOf(props.options).length)}
          on:pointermove={() => props.hover(listOf(props.options).length)}
        >
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <path d="M10 4v12M4 10h12"></path>
          </svg>
          {say('create', 'Create "{text}"', { text: props.create })}
        </li>
      </If>
    </ul>
  )
}
