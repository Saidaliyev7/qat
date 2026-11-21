// <Menu> and <ContextMenu> (qat/ui, 9b B2), the .tsx twin of menu.qx: the same components, the same output.
import { For, If, mount, shallow, state, withModifiers, type QatNode } from '@qatjs/core'
import { float, keepFocus, step, typeahead, uid } from '../_core/core.ts'
import '../_core/core.css'
import '../button/button.css'
import './menu.css'

export type MenuEntry =
  | {
      label: string
      onSelect?: () => void
      shortcut?: string
      danger?: boolean
      disabled?: boolean
      checked?: boolean
      items?: MenuEntry[]
    }
  | { group: string }
  | 'separator'
type Item = Exclude<MenuEntry, 'separator' | { group: string }>

const isItem = (e: MenuEntry): e is Item => e !== 'separator' && !('group' in e)

/** the list: one level of a menu (a submenu is another), floating next to its anchor */
function MenuList(props: {
  items: MenuEntry[]
  anchor: Element
  at?: { x: number; y: number }
  side?: 'below' | 'right'
  label?: string
  id?: string
  close: (back: boolean) => void
}) {
  let list!: HTMLUListElement
  const sub = shallow<{ i: number; el: HTMLElement } | null>(null)
  const find = typeahead()
  const rows = (): HTMLElement[] =>
    ([...list.children] as HTMLElement[]).filter((c) => c.getAttribute('role')?.startsWith('menuitem'))
  const focus = (i: number) => rows()[i]?.focus()
  const pick = (e: Item, i: number, el: HTMLElement) => {
    if (e.disabled) return
    if (e.items) sub.set({ i, el })
    // (closed whatever the item does: one whose onSelect threw left the menu open, the focus in it)
    else
      try {
        e.onSelect?.()
      } finally {
        props.close(true)
      }
  }
  mount(() => {
    float(list, props.anchor, { gap: 4, at: props.at, side: props.side })
    // (the first item that can be chosen: a disabled one first took the focus, and Enter did nothing)
    const all = rows()
    focus(step('Home', 0, all.length, (i) => all[i].getAttribute('aria-disabled') === 'true') ?? 0)
  })
  const key = (k: KeyboardEvent) => {
    // (Tab closes every level; the other keys belong to this one, not to the menu around it)
    if (k.key === 'Tab') return props.close(false)
    k.stopPropagation()
    const all = rows()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const next =
      step(k.key, at, all.length, (i) => all[i].getAttribute('aria-disabled') === 'true') ??
      find(
        k,
        all.map((r) => r.textContent ?? ''),
        at,
      )
    if (next !== null) return (k.preventDefault(), focus(next))
    // (read once: an items prop written as a literal is a fresh array at each read)
    const items = props.items
    const entry = items.filter(isItem)[at]
    if (entry && (k.key === 'Enter' || k.key === ' ' || (k.key === 'ArrowRight' && entry.items)))
      return (k.preventDefault(), pick(entry, items.indexOf(entry), all[at]))
    if (k.key === 'ArrowLeft' && props.side === 'right') (k.preventDefault(), props.close(false))
  }
  return (
    <ul
      ref={list}
      role="menu"
      id={props.id}
      aria-label={props.label}
      class="ui-menu"
      on:outside={(e) => (props.at || !props.anchor.contains(e.target as Node)) && props.close(false)}
      on:escape={withModifiers(() => props.close(true), ['stop'])}
      on:keydown={key}
    >
      <For each={props.items}>
        {(e, i) => (
          <If
            when={e === 'separator'}
            fallback={
              <If
                when={!isItem(e)}
                fallback={
                  <li
                    role={(e as Item).checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    tabindex="-1"
                    class="ui-menu-item"
                    class:ui-danger={(e as Item).danger}
                    aria-checked={(e as Item).checked === undefined ? undefined : String((e as Item).checked)}
                    aria-disabled={(e as Item).disabled ? 'true' : undefined}
                    aria-haspopup={(e as Item).items ? 'menu' : undefined}
                    aria-expanded={(e as Item).items ? String(sub()?.i === i()) : undefined}
                    on:click={withModifiers((ev: MouseEvent, el: HTMLLIElement) => pick(e as Item, i(), el), ['stop'])}
                    on:pointerenter={(ev, el) => {
                      el.focus()
                      sub.set((e as Item).items ? { i: i(), el } : null)
                    }}
                  >
                    <If when={(e as Item).checked !== undefined}>
                      <span class="ui-menu-check" aria-hidden="true">
                        <If when={(e as Item).checked}>
                          <svg
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                          >
                            <path d="M3 8.5l3 3 7-7"></path>
                          </svg>
                        </If>
                      </span>
                    </If>
                    <span class="ui-menu-label">{(e as Item).label}</span>
                    <If when={(e as Item).shortcut}>
                      <kbd class="ui-menu-kbd">{(e as Item).shortcut}</kbd>
                    </If>
                    <If when={(e as Item).items}>
                      <svg
                        class="ui-menu-chevron"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      >
                        <path d="M8 5l5 5-5 5"></path>
                      </svg>
                      <If when={sub()?.i === i()}>
                        <MenuList
                          items={(e as Item).items!}
                          anchor={sub()!.el}
                          side="right"
                          label={(e as Item).label}
                          close={(back) => {
                            if (back) return props.close(true)
                            const el = sub()?.el
                            sub.set(null)
                            el?.focus()
                          }}
                        />
                      </If>
                    </If>
                  </li>
                }
              >
                <li role="presentation" class="ui-menu-group">
                  {(e as { group: string }).group}
                </li>
              </If>
            }
          >
            <li role="separator" class="ui-menu-separator"></li>
          </If>
        )}
      </For>
    </ul>
  )
}

/** a menu button: the trigger reads like a secondary button with a chevron; ↓/↑ on it open the menu */
export function Menu(props: {
  label: QatNode
  items: MenuEntry[]
  disabled?: boolean
  size?: 'sm' | 'md' | 'lg'
  /** the trigger's accessible name, when `label` is an icon */ ariaLabel?: string
  /** no chevron (an icon trigger) */ plain?: boolean
}) {
  const open = state(false)
  let trigger!: HTMLButtonElement
  const id = `${uid('menu')}` // (a template literal: a string, not a signal)
  let back: () => void = () => {}
  const show = () => ((back = keepFocus()), open.set(true))
  return (
    <span class="ui-menu-anchor">
      <button
        ref={trigger}
        type="button"
        class={`ui-button ui-button-secondary ui-menu-trigger ui-size-${props.size ?? 'md'}`}
        aria-haspopup="menu"
        aria-label={props.ariaLabel}
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={open() ? id : undefined}
        disabled={props.disabled}
        on:click={() => (open() ? open.set(false) : show())}
        on:keydown={(e) => (e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.preventDefault(), show())}
      >
        {props.label}
        <If when={!props.plain}>
          <svg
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
        </If>
      </button>
      <If when={open()}>
        <MenuList
          id={id}
          items={props.items}
          anchor={trigger}
          close={(b) => {
            open.set(false)
            if (b) back()
          }}
        />
      </If>
    </span>
  )
}

/** the same list, opened at the pointer over `children` (or by the ContextMenu key and Shift+F10 when it has focus) */
export function ContextMenu(props: { items: MenuEntry[]; label: string; children?: QatNode }) {
  const at = shallow<{ x: number; y: number } | null>(null)
  let area!: HTMLDivElement
  let back: () => void = () => {}
  const show = (x: number, y: number) => ((back = keepFocus()), at.set({ x, y }))
  return (
    <div
      ref={area}
      class="ui-context-area"
      on:contextmenu={withModifiers((e: MouseEvent) => show(e.clientX, e.clientY), ['prevent'])}
      on:keydown={(e, el) => {
        if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return
        e.preventDefault()
        const r = el.getBoundingClientRect()
        show(r.left + 8, r.top + 8)
      }}
    >
      {props.children}
      <If when={at()}>
        <MenuList
          items={props.items}
          anchor={area}
          at={at()!}
          label={props.label}
          close={(b) => {
            at.set(null)
            if (b) back()
          }}
        />
      </If>
    </div>
  )
}
