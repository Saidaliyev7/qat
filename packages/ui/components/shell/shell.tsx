// <TopBar>, <Sidebar> (qat/ui, 9b B2 wave 3), the .tsx twin of shell.qx: the same components, the same output.
import { For, If, emits, state, watch, type Events, type QatHref, type QatNode } from '@qatjs/core'
import Tooltip from '../tooltip/tooltip.tsx'
import '../_core/core.css'
import './shell.css'
import { say, listOf } from '../_core/core.ts'

export interface NavItem {
  label: string
  href: QatHref
  current?: boolean
  icon?: QatNode
  count?: number | string
  items?: NavItem[]
}

export function TopBar(props: {
  brand: QatNode
  brandHref?: QatHref
  nav?: NavItem[]
  label?: string
  children?: QatNode
}) {
  return (
    <header class="ui-topbar">
      <a class="ui-topbar-brand" href={props.brandHref ?? '/'}>
        {props.brand}
      </a>
      <If when={props.nav}>
        <nav class="ui-topbar-nav" aria-label={props.label ?? say('main', 'Main')}>
          <For each={listOf(props.nav)!}>
            {(it) => (
              <a href={it.href} aria-current={it.current ? 'page' : undefined}>
                {it.label}
              </a>
            )}
          </For>
        </nav>
      </If>
      <span class="ui-topbar-space"></span>
      {props.children}
    </header>
  )
}

const square = () => <span class="ui-side-icon ui-side-square" aria-hidden="true"></span>

export function Sidebar(
  props: {
    label: string
    groups: { label?: string; items: NavItem[] }[]
    collapsed?: boolean
    collapsible?: boolean
    footer?: QatNode
  } & Events<{ 'update:collapsed': boolean }>,
) {
  const emit = emits<{ 'update:collapsed': boolean }>()
  const narrow = state(!!props.collapsed)
  watch(
    () => props.collapsed,
    (v) => narrow.set(!!v),
  )
  return (
    <nav class="ui-sidebar" class:ui-narrow={narrow()} aria-label={props.label}>
      <For each={listOf(props.groups)}>
        {(g) => (
          <div class="ui-side-group">
            <If when={g.label && !narrow()}>
              <span class="ui-side-heading">{g.label}</span>
            </If>
            <For each={listOf(g.items)}>
              {(it) => (
                <If
                  when={narrow()}
                  fallback={
                    <>
                      <a class="ui-side-item" href={it.href} aria-current={it.current ? 'page' : undefined}>
                        {it.icon ? (
                          <span class="ui-side-icon" aria-hidden="true">
                            {it.icon}
                          </span>
                        ) : (
                          square()
                        )}
                        <span class="ui-side-label">{it.label}</span>
                        <If when={it.count !== undefined}>
                          <span class="ui-side-count">{it.count}</span>
                        </If>
                      </a>
                      <For each={it.items ?? []}>
                        {(sub) => (
                          <a
                            class="ui-side-item ui-side-sub"
                            href={sub.href}
                            aria-current={sub.current ? 'page' : undefined}
                          >
                            {sub.label}
                          </a>
                        )}
                      </For>
                    </>
                  }
                >
                  <Tooltip text={it.label}>
                    <a class="ui-side-item" href={it.href} aria-current={it.current ? 'page' : undefined}>
                      {it.icon ? (
                        <span class="ui-side-icon" aria-hidden="true">
                          {it.icon}
                        </span>
                      ) : (
                        square()
                      )}
                      <span class="ui-sr-only">{it.label}</span>
                    </a>
                  </Tooltip>
                </If>
              )}
            </For>
          </div>
        )}
      </For>
      <div class="ui-side-foot">
        <If when={props.footer && !narrow()}>{props.footer}</If>
        <If when={props.collapsible}>
          <button
            type="button"
            class="ui-side-toggle"
            aria-label={narrow() ? say('expandNav', 'Expand navigation') : say('collapseNav', 'Collapse navigation')}
            aria-expanded={narrow() ? 'false' : 'true'}
            on:click={() => (narrow.set(!narrow()), emit('update:collapsed', narrow()))}
          >
            <svg
              viewBox="0 0 20 20"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M12 5l-5 5 5 5"></path>
            </svg>
          </button>
        </If>
      </div>
    </nav>
  )
}
