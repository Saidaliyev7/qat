// <Accordion>, <Tree>, <Disclosure> (qat/ui, 9b B2 wave 2), the .tsx twin of disclosure.qx: the same components, the same output.
import { For, If, derived, emits, shallow, state, watch, type Events, type QatNode } from '@qatjs/core'
import { listOf, step, typeahead, uid, say } from '../_core/core.ts'
import '../_core/core.css'
import './disclosure.css'

const chevron = () => (
  <svg
    class="ui-chevron"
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
)

/** sections that open and close: several at once, or one (`single`); `bind:open` (the open ids) */
export function Accordion(
  props: {
    items: { id: string; title: QatNode }[]
    open?: string[]
    single?: boolean
    level?: 2 | 3 | 4
    children?: (id: string) => QatNode
  } & Events<{ 'update:open': string[] }>,
) {
  const emit = emits<{ 'update:open': string[] }>()
  const shown = shallow<string[]>(props.open ?? [])
  watch(
    () => props.open,
    (v) => shown.set(v ?? []),
  )
  let root!: HTMLDivElement
  const id = `${uid('accordion')}` // (a template literal: a string, not a signal)
  const toggle = (k: string) => {
    shown.set(shown().includes(k) ? shown().filter((x) => x !== k) : props.single ? [k] : [...shown(), k])
    emit('update:open', shown())
  }
  const key = (e: KeyboardEvent) => {
    const all: HTMLElement[] = [...root.querySelectorAll<HTMLElement>('.ui-accordion-button')]
    // (a key inside a panel is the panel's: ↓ or Home in its text field went to a header)
    const at = all.indexOf(e.target as HTMLElement)
    const next = at < 0 ? null : step(e.key, at, all.length, () => false)
    if (next !== null) (e.preventDefault(), all[next].focus())
  }
  return (
    <div ref={root} class="ui-accordion" on:keydown={key}>
      <For each={listOf(props.items)}>
        {(it) => (
          <div class="ui-accordion-item">
            <div role="heading" aria-level={props.level ?? 3} class="ui-accordion-heading">
              <button
                type="button"
                id={`${id}-${it.id}`}
                class="ui-accordion-button"
                aria-expanded={shown().includes(it.id) ? 'true' : 'false'}
                aria-controls={`${id}-${it.id}-panel`}
                on:click={() => toggle(it.id)}
              >
                <span>{it.title}</span>
                {chevron()}
              </button>
            </div>
            <If when={shown().includes(it.id)}>
              <div
                id={`${id}-${it.id}-panel`}
                role="region"
                aria-labelledby={`${id}-${it.id}`}
                class="ui-accordion-panel"
              >
                {props.children?.(it.id)}
              </div>
            </If>
          </div>
        )}
      </For>
    </div>
  )
}

export interface TreeNode {
  id: string
  label: string
  children?: TreeNode[]
}

type Row = { n: TreeNode; level: number; parent: string; pos: number; size: number }

/** the rows on screen: each node whose parents are open, with its level, parent and place among its siblings */
export function shownRows(list: TreeNode[], open: string[], level = 1, parent = '', out: Row[] = []): Row[] {
  list.forEach((n, i) => {
    out.push({ n, level, parent, pos: i + 1, size: list.length })
    if (n.children && open.includes(n.id)) shownRows(n.children, open, level + 1, n.id, out)
  })
  return out
}

/** a hierarchy: folders open and close, one item is selected; `bind:selected`, `bind:expanded` */
export function Tree(
  props: { label: string; items: TreeNode[]; selected?: string; expanded?: string[] } & Events<{
    'update:selected': string
    'update:expanded': string[]
  }>,
) {
  const emit = emits<{ 'update:selected': string; 'update:expanded': string[] }>()
  const chosen = state(props.selected)
  watch(
    () => props.selected,
    (v) => chosen.set(v),
  )
  const open = shallow<string[]>(props.expanded ?? [])
  watch(
    () => props.expanded,
    (v) => open.set(v ?? []),
  )
  const active = state('')
  let tree!: HTMLUListElement
  const find = typeahead()
  const rows = derived(() => shownRows(listOf(props.items), open()))
  // (the one Tab stop: the active row, else the selected one, else the first)
  const focusable = derived(() =>
    rows().some((r) => r.n.id === active())
      ? active()
      : rows().some((r) => r.n.id === chosen())
        ? chosen()
        : rows()[0]?.n.id,
  )
  const go = (k: string) => {
    active.set(k)
    tree.querySelector<HTMLElement>(`[data-id="${CSS.escape(k)}"]`)?.focus()
  }
  const flip = (k: string, to: boolean) => {
    open.set(to ? [...open(), k] : open().filter((x) => x !== k))
    emit('update:expanded', open())
  }
  const pick = (k: string) => {
    chosen.set(k)
    emit('update:selected', k)
  }
  const key = (e: KeyboardEvent) => {
    const list = rows()
    const at = list.findIndex((r) => r.n.id === focusable())
    const r = list[at]
    if (!r) return
    const isOpen = open().includes(r.n.id)
    let next =
      step(e.key, at, list.length, () => false) ??
      find(
        e,
        list.map((x) => x.n.label),
        at,
      )
    if (e.key === 'ArrowRight' && r.n.children) next = isOpen ? at + 1 : (flip(r.n.id, true), null)
    else if (e.key === 'ArrowLeft')
      next = r.n.children && isOpen ? (flip(r.n.id, false), null) : list.findIndex((x) => x.n.id === r.parent)
    else if (e.key === 'Enter' || e.key === ' ') pick(r.n.id)
    else if (next === null) return
    e.preventDefault()
    if (next !== null && next >= 0) go(list[next].n.id)
  }
  return (
    <ul ref={tree} role="tree" aria-label={props.label} class="ui-tree" on:keydown={key}>
      <For each={rows()} key={(r) => r.n.id}>
        {(r) => (
          <li
            role="treeitem"
            data-id={r().n.id}
            tabindex={focusable() === r().n.id ? '0' : '-1'}
            class="ui-tree-row"
            style:padding-left={(r().level - 1) * 20 + 6 + (r().n.children ? 0 : 20) + 'px'}
            aria-level={r().level}
            aria-setsize={r().size}
            aria-posinset={r().pos}
            aria-expanded={r().n.children ? (open().includes(r().n.id) ? 'true' : 'false') : undefined}
            aria-selected={chosen() === r().n.id ? 'true' : 'false'}
            on:click={() => (
              active.set(r().n.id),
              pick(r().n.id),
              r().n.children && flip(r().n.id, !open().includes(r().n.id))
            )}
          >
            <If when={r().n.children}>{chevron()}</If>
            {r().n.label}
          </li>
        )}
      </For>
    </ul>
  )
}

/** more of a paragraph, behind "Show more" (`more`) / "Show less" (`less`); `bind:open` */
export function Disclosure(
  props: { more?: string; less?: string; open?: boolean; children?: QatNode } & Events<{ 'update:open': boolean }>,
) {
  const emit = emits<{ 'update:open': boolean }>()
  const open = state(!!props.open)
  watch(
    () => props.open,
    (v) => open.set(!!v),
  )
  const id = `${uid('more')}` // (a template literal: a string, not a signal)
  return (
    <div class="ui-disclosure">
      <button
        type="button"
        class="ui-disclosure-button"
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={id}
        on:click={() => (open.set(!open()), emit('update:open', open()))}
      >
        {open() ? (props.less ?? say('showLess', 'Show less')) : (props.more ?? say('showMore', 'Show more'))}
        {chevron()}
      </button>
      <div id={id} class="ui-disclosure-body" hidden={!open()}>
        {props.children}
      </div>
    </div>
  )
}
