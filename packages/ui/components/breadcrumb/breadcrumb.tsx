// <Breadcrumb> (qat/ui, 9b B2 wave 3), the .tsx twin of breadcrumb.qx: the same component, the same output.
import { For, If, derived, type QatHref } from '@qatjs/core'
import { Menu } from '../menu/menu.tsx'
import './breadcrumb.css'
import { say, listOf } from '../_core/core.ts'

export interface Crumb {
  label: string
  href?: QatHref
}

const chevron = () => (
  <svg
    class="ui-crumb-sep"
    viewBox="0 0 20 20"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d="M7 4l6 6-6 6"></path>
  </svg>
)

export default function Breadcrumb(props: { items: Crumb[]; max?: number; label?: string; moreLabel?: string }) {
  // (collapsed: the first level, the menu, the last two)
  const hidden = derived(() => (listOf(props.items).length > (props.max ?? 4) ? listOf(props.items).slice(1, -2) : []))
  const shown = derived(() =>
    hidden().length ? [listOf(props.items)[0], ...listOf(props.items).slice(-2)] : listOf(props.items),
  )
  return (
    <nav class="ui-breadcrumb" aria-label={props.label ?? say('breadcrumb', 'Breadcrumb')}>
      <ol class="ui-crumbs">
        <For each={shown()}>
          {(c, i) => (
            <>
              <li class="ui-crumb">
                <If when={i() > 0}>{chevron()}</If>
                <If when={i() === shown().length - 1} fallback={<a href={c.href}>{c.label}</a>}>
                  <span aria-current="page">{c.label}</span>
                </If>
              </li>
              <If when={i() === 0 && hidden().length}>
                <li class="ui-crumb">
                  {chevron()}
                  <Menu
                    label="…"
                    plain
                    size="sm"
                    ariaLabel={props.moreLabel ?? say('hiddenLevels', 'Show hidden levels')}
                    items={hidden().map((h) => ({ label: h.label, onSelect: () => h.href && location.assign(h.href) }))}
                  />
                </li>
              </If>
            </>
          )}
        </For>
      </ol>
    </nav>
  )
}
