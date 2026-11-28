// <Tabs> (qat/ui, 9b B2), the .tsx twin of tabs.qx: the same component, the same output.
import { For, If, emits, mount, state, watch, type Events, type QatNode } from '@qatjs/core'
import { step, uid, say, listOf } from '../_core/core.ts'
import { Menu } from '../menu/menu.tsx'
import '../_core/core.css'
import './tabs.css'

export interface TabItem {
  id: string
  label: string
  count?: number
  disabled?: boolean
}

export default function Tabs(
  props: {
    items: TabItem[]
    value?: string
    label: string
    variant?: 'underline' | 'enclosed'
    children?: (id: string) => QatNode
  } & Events<{ 'update:value': string }>,
) {
  const emit = emits<{ 'update:value': string }>()
  const current = state(props.value ?? listOf(props.items).find((t) => !t.disabled)?.id)
  watch(
    () => props.value,
    (v) => current.set(v ?? current()),
  )
  const fit = state(listOf(props.items).length)
  let list!: HTMLDivElement
  const id = `${uid('tabs')}` // (a template literal: a string, not a signal)
  const tabs = (): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[role=tab]')]
  const choose = (i: number, focus: boolean) => {
    current.set(listOf(props.items)[i].id)
    emit('update:value', current()!)
    if (focus) tabs()[i]?.focus()
  }
  const key = (e: KeyboardEvent) => {
    const at = listOf(props.items).findIndex((t) => t.id === current())
    const next = step(
      e.key,
      at,
      Math.min(fit(), listOf(props.items).length),
      (i) => !!listOf(props.items)[i].disabled,
      'x',
    )
    if (next !== null) (e.preventDefault(), choose(next, true))
  }
  // (what fits: every tab shown, measured, the rest moved to the menu)
  mount(() => {
    if (typeof ResizeObserver === 'undefined') return
    const measure = () => {
      fit.set(listOf(props.items).length)
      // (the room is the tabs' container: an enclosed list is only as wide as its tabs; the
      // "More tabs" button takes 40 px only when they do not all fit)
      const room = (list.parentElement ?? list).clientWidth
      const widths = tabs().map((t) => t.offsetWidth + 4)
      let used = 0
      const n = widths.findIndex((w) => (used += w) > room - 40)
      fit.set(n < 0 || widths.reduce((a, b) => a + b, 0) <= room ? listOf(props.items).length : n)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(list.parentElement ?? list)
    return () => ro.disconnect()
  })
  return (
    <div class={`ui-tabs ui-tabs-${props.variant ?? 'underline'}`}>
      <div ref={list} role="tablist" aria-label={props.label} class="ui-tablist" on:keydown={key}>
        <For each={listOf(props.items)}>
          {(t, i) => (
            <button
              id={`${id}-${t.id}`}
              type="button"
              role="tab"
              class="ui-tab"
              aria-selected={t.id === current() ? 'true' : 'false'}
              aria-controls={id + '-panel'}
              tabindex={t.id === current() ? 0 : -1}
              disabled={t.disabled}
              hidden={i() >= fit()}
              on:click={() => choose(i(), false)}
            >
              {t.label}
              <If when={t.count !== undefined}>
                <span class="ui-tab-count">{t.count}</span>
              </If>
            </button>
          )}
        </For>
        <If when={fit() < listOf(props.items).length}>
          <span class="ui-tab-more">
            <Menu
              ariaLabel={say('moreTabs', 'More tabs')}
              plain
              size="md"
              label={
                <svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
                  <circle cx="5" cy="10" r="1.25"></circle>
                  <circle cx="10" cy="10" r="1.25"></circle>
                  <circle cx="15" cy="10" r="1.25"></circle>
                </svg>
              }
              items={listOf(props.items)
                .slice(fit())
                .map((t, k) => ({
                  label: t.label,
                  disabled: t.disabled,
                  checked: t.id === current() ? true : undefined,
                  onSelect: () => choose(fit() + k, false),
                }))}
            />
          </span>
        </If>
      </div>
      <div id={id + '-panel'} role="tabpanel" class="ui-tab-panel" aria-labelledby={`${id}-${current()}`} tabindex="0">
        {props.children?.(current() ?? '')}
      </div>
    </div>
  )
}
