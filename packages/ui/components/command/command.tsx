// <CommandPalette> (qat/ui, 9b B2 wave 2), the .tsx twin of command.qx: the same component, the same output.
import { If, derived, emits, mount, state, unmount, watch, withModifiers, type Events } from '@qatjs/core'
import { keepFocus, step, uid, say } from '../_core/core.ts'
import Listbox from '../listbox/listbox.tsx'
import '../_core/core.css'
import '../menu/menu.css'
import '../listbox/listbox.css'
import './command.css'

export interface Command {
  id: string
  label: string
  group?: string
  /** a shortcut, shown on the right */
  hint?: string
  /** more words it is found by */
  keywords?: string
  disabled?: boolean
  run: () => void
}

/** the commands whose label or keywords hold `q` */
export const matching = (list: Command[], q: string) => {
  const t = q.trim().toLowerCase()
  return t ? list.filter((c) => `${c.label} ${c.keywords ?? ''}`.toLowerCase().includes(t)) : list
}

/** the open palette: modal on mount, focus given back on unmount */
function Panel(props: {
  commands: Command[]
  filter?: (query: string) => Command[]
  label: string
  placeholder: string
  empty?: string
  close: () => void
}) {
  let dialog!: HTMLDialogElement
  let panel!: HTMLDivElement
  let input!: HTMLInputElement
  const back = keepFocus()
  const id = `${uid('palette')}` // (a template literal: a string, not a signal)
  const query = state('')
  const active = state(0)
  const shown = derived(() => (props.filter ? props.filter(query()) : matching(props.commands, query())))
  const skip = (i: number) => !!shown()[i]?.disabled
  const run = (i: number) => {
    const c = shown()[i]
    if (!c || c.disabled) return
    props.close()
    c.run()
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') return (e.preventDefault(), run(active()))
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const next = step(e.key, active(), shown().length, skip)
    if (next !== null) active.set(next)
  }
  mount(() => {
    dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '')
    input.focus()
  })
  unmount(() => (dialog.open && dialog.close?.(), back()))
  return (
    <dialog ref={dialog} class="ui-palette" aria-label={props.label} on:cancel={withModifiers(() => {}, ['prevent'])}>
      <div ref={panel} class="ui-palette-panel" on:escape={() => props.close()}>
        <div class="ui-palette-search">
          <svg
            viewBox="0 0 20 20"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          >
            <circle cx="9" cy="9" r="5.5"></circle>
            <path d="M13.5 13.5L17 17"></path>
          </svg>
          <input
            ref={input}
            class="ui-palette-input"
            role="combobox"
            aria-label={props.placeholder}
            aria-expanded="true"
            aria-controls={id}
            aria-autocomplete="list"
            aria-activedescendant={shown().length ? `${id}-${active()}` : undefined}
            autocomplete="off"
            placeholder={props.placeholder}
            value={query()}
            on:input={(e, el, v: string) => (query.set(v), active.set(step('Home', 0, shown().length, skip) ?? 0))}
            on:keydown={key}
          />
          <kbd class="ui-palette-esc">{say('esc', 'Esc')}</kbd>
        </div>
        <Listbox
          id={id}
          anchor={panel}
          inline
          label={props.label}
          options={shown().map((c) => ({
            value: c.id,
            label: c.label,
            group: c.group,
            hint: c.hint,
            disabled: c.disabled,
          }))}
          active={active()}
          chosen={() => false}
          pick={run}
          hover={(i) => active.set(i)}
          close={props.close}
          query={query().trim()}
          empty={props.empty ?? say('noCommand', 'No command matches')}
        />
      </div>
    </dialog>
  )
}

export default function CommandPalette(
  props: {
    commands?: Command[]
    filter?: (query: string) => Command[]
    open?: boolean
    label?: string
    placeholder?: string
    empty?: string
    hotkey?: boolean
  } & Events<{ 'update:open': boolean }>,
) {
  const emit = emits<{ 'update:open': boolean }>()
  const open = state(!!props.open)
  watch(
    () => props.open,
    (v) => open.set(!!v),
  )
  const set = (v: boolean) => {
    open.set(v)
    emit('update:open', v)
  }
  // (Ctrl+K or ⌘K, anywhere in the page; in mount: a server-rendered page has no window at setup)
  mount(() => {
    const key = (e: KeyboardEvent) =>
      props.hotkey !== false &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === 'k' &&
      (e.preventDefault(), set(!open()))
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  return (
    <If when={open()}>
      <Panel
        commands={props.commands ?? []}
        filter={props.filter}
        label={props.label ?? say('palette', 'Command palette')}
        placeholder={props.placeholder ?? say('searchCommands', 'Search commands')}
        empty={props.empty}
        close={() => set(false)}
      />
    </If>
  )
}
