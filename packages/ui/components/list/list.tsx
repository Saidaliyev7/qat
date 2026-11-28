// <List>, <DescriptionList> (qat/ui, 9b B2 wave 2), the .tsx twin of list.qx: the same components, the same output.
import { For, If, emits, shallow, state, watch, withModifiers, type Events, type QatNode } from '@qatjs/core'
import '../_core/core.css'
import './list.css'
import { say, listOf } from '../_core/core.ts'

export interface ListItem {
  id: string
  title: QatNode
  description?: QatNode
  meta?: QatNode
}

/** `list` with the item at `from` moved to `to` */
export const moved = <T,>(list: T[], from: number, to: number) => {
  const out = [...list]
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

export function List(
  props: {
    label: string
    items: ListItem[]
    reorderable?: boolean
    actions?: (item: ListItem) => QatNode
    grabLabel?: (item: ListItem) => string
  } & Events<{ 'update:items': ListItem[]; reorder: [number, number] }>,
) {
  const emit = emits<{ 'update:items': ListItem[]; reorder: [number, number] }>()
  const order = shallow<ListItem[]>(listOf(props.items))
  watch(
    () => listOf(props.items),
    (v) => order.set(v),
  )
  // (by keyboard: the row held and where it was; by pointer: the row dragged and the gap it is over)
  const held = state(-1)
  let start = 0
  const drag = state(-1)
  const over = state(-1)
  const said = state('')
  let list!: HTMLUListElement
  const name = (it: ListItem) => props.grabLabel?.(it) ?? (typeof it.title === 'string' ? it.title : it.id)
  const commit = (from: number, to: number) => {
    if (from === to) return
    order.set(moved(order(), from, to))
    emit('update:items', order())
    emit('reorder', from, to)
  }
  const tell = (it: ListItem, i: number, what: string) =>
    said.set(
      say('position', '{name}, {what} {n} of {count}', { name: name(it), what, n: i + 1, count: order().length }),
    )
  const key = (e: KeyboardEvent, i: number) => {
    const it = order()[i]
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      if (held() < 0) return (held.set(i), (start = i), tell(it, i, say('pickedUp', 'picked up, position')))
      held.set(-1)
      return tell(it, i, say('dropped', 'dropped, position'))
    }
    if (held() < 0) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      commit(i, start)
      held.set(-1)
      return tell(it, start, say('putBack', 'put back, position'))
    }
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1
    if (to < 0 || to >= order().length) return
    e.preventDefault()
    commit(i, to)
    // (a moved node can lose the focus: give it back, then hold it again — its blur let go)
    list.querySelectorAll<HTMLElement>('.ui-grip')[to]?.focus()
    held.set(to)
    tell(it, to, say('moved', 'moved to position'))
  }
  const dragged = (d: { phase: string; event: PointerEvent }, i: number) => {
    if (d.phase === 'start') return drag.set(i)
    const rows: Element[] = [...list.querySelectorAll('.ui-list-row')]
    const gap = rows.filter(
      (r) => r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2 < d.event.clientY,
    ).length
    if (d.phase === 'move') return over.set(gap)
    commit(drag(), gap > drag() ? gap - 1 : gap)
    drag.set(-1)
    over.set(-1)
  }
  return (
    <div class="ui-list-wrap">
      <ul ref={list} class="ui-list" aria-label={props.label}>
        <For each={order()} key={(it) => it.id}>
          {(it, i) => (
            <li
              class="ui-list-row"
              data-dragging={drag() === i() || held() === i() ? '' : undefined}
              data-drop={
                drag() < 0 || i() === drag()
                  ? undefined
                  : over() === i() && i() !== drag() + 1
                    ? 'before'
                    : over() === i() + 1 && i() === order().length - 1
                      ? 'after'
                      : undefined
              }
            >
              <If when={props.reorderable}>
                <button
                  type="button"
                  class="ui-grip"
                  aria-label={say('reorderItem', 'Reorder {name}', { name: name(it()) })}
                  aria-pressed={held() === i() ? 'true' : 'false'}
                  on:keydown={(e) => key(e, i())}
                  on:blur={() => held.set(-1)}
                  on:drag={withModifiers(
                    (d: { phase: string; event: PointerEvent }) => dragged(d, i()),
                    ['threshold:4'],
                  )}
                >
                  <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
                    <circle cx="7.5" cy="5" r="1.25"></circle>
                    <circle cx="12.5" cy="5" r="1.25"></circle>
                    <circle cx="7.5" cy="10" r="1.25"></circle>
                    <circle cx="12.5" cy="10" r="1.25"></circle>
                    <circle cx="7.5" cy="15" r="1.25"></circle>
                    <circle cx="12.5" cy="15" r="1.25"></circle>
                  </svg>
                </button>
              </If>
              <span class="ui-list-text">
                <span>{it().title}</span>
                <If when={it().description}>
                  <span class="ui-list-desc">{it().description}</span>
                </If>
              </span>
              <If when={it().meta}>
                <span class="ui-list-meta">{it().meta}</span>
              </If>
              <If when={props.actions}>{props.actions!(it())}</If>
            </li>
          )}
        </For>
      </ul>
      <span class="ui-sr-only" role="status">
        {said()}
      </span>
    </div>
  )
}

export function DescriptionList(props: { items: { term: QatNode; detail: QatNode; mono?: boolean }[] }) {
  return (
    <dl class="ui-dl">
      <For each={listOf(props.items)}>
        {(it) => (
          <>
            <dt>{it.term}</dt>
            <dd class:ui-mono={it.mono}>{it.detail}</dd>
          </>
        )}
      </For>
    </dl>
  )
}
