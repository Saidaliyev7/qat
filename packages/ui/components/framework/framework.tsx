// <LoadState>, <ErrorFallback>, <IslandMarker>, <Inspector> (qat/ui, 9b B2 wave 3), the .tsx twin of
// framework.qx: the same components, the same output.
import { For, If, derived, emits, state, watch, type Events, type QatNode } from '@qatjs/core'
import { step, say } from '../_core/core.ts'
import '../_core/core.css'
import './framework.css'

/** what LoadState reads of a `load()` */
export interface Loadable<T> {
  loading(): boolean
  data(): T | undefined
  error(): unknown
  reload(): void
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e ?? ''))

export function LoadState<T>(props: {
  of: Loadable<T>
  name?: string
  label?: string
  errorTitle?: QatNode
  retryLabel?: string
  children: (data: T) => QatNode
}) {
  return (
    <div class="ui-load" aria-busy={props.of.loading() ? 'true' : undefined}>
      <If
        when={props.of.error() !== undefined && props.of.data() === undefined}
        fallback={
          <If
            when={props.of.data() === undefined}
            fallback={
              <>
                {props.children(props.of.data() as T)}
                <If when={props.of.loading()}>
                  <div class="ui-load-over" role="status">
                    <span class="ui-spinner" aria-hidden="true"></span>
                    {say('refreshing', 'Refreshing')}
                  </div>
                </If>
              </>
            }
          >
            <div class="ui-load-pending" role="status" aria-label={props.label ?? say('loading', 'Loading')}>
              <If when={props.name}>
                <code class="ui-load-name" aria-hidden="true">
                  {props.name}.pending
                </code>
              </If>
              <span class="ui-load-line" aria-hidden="true"></span>
              <span class="ui-load-line ui-load-long" aria-hidden="true"></span>
            </div>
          </If>
        }
      >
        <div class="ui-load-error" role="alert">
          <If when={props.name}>
            <code class="ui-load-name ui-load-failed">{props.name}.error</code>
          </If>
          <span class="ui-load-title">{props.errorTitle ?? say('loadFailed', "Couldn't load this")}</span>
          <span class="ui-load-message">{message(props.of.error())}</span>
          <button type="button" class="ui-load-retry" on:click={() => props.of.reload()}>
            {props.retryLabel ?? say('retry', 'Retry')}
          </button>
        </div>
      </If>
    </div>
  )
}

export function ErrorFallback(props: {
  error?: unknown
  title?: QatNode
  children?: QatNode
  where?: string
  retry?: () => void
  retryLabel?: string
}) {
  return (
    <div class="ui-fallback" role="alert">
      <span class="ui-fallback-title">{props.title ?? say('partFailed', 'This part of the page failed')}</span>
      <span class="ui-fallback-body">{props.children ?? say('restWorks', 'The rest keeps working.')}</span>
      <If when={props.where || props.error}>
        <code class="ui-fallback-code">
          {props.where ? `${props.where} — ` : ''}
          {message(props.error)}
        </code>
      </If>
      <If when={props.retry}>
        <button type="button" class="ui-load-retry" on:click={() => props.retry?.()}>
          {props.retryLabel ?? say('tryAgain', 'Try again')}
        </button>
      </If>
    </div>
  )
}

/** a bytes count as the marker shows it: 612 B, 1.4 kB */
const size = (n: number) => (n < 1000 ? `${n} B` : `${(n / 1000).toFixed(1)} kB`)

export function IslandMarker(props: { name: string; bytes?: number; children?: QatNode }) {
  return (
    <div class="ui-island">
      <span class="ui-island-label">
        {say('island', 'island {name}', { name: props.name })}
        {props.bytes === undefined ? '' : `, ${size(props.bytes)}`}
      </span>
      {props.children}
    </div>
  )
}

export interface InspectorNode {
  id: string
  name: string
  kind: 'component' | 'state' | 'derived' | 'effect' | 'load'
  /** for a component, its file; for a signal, what it reads or writes */
  detail?: string
  value?: string
  depth?: number
}

/** the devtools panel's chrome: tabs, a count, the graph as rows (WAI-APG tabs and a list to choose from) */
export function Inspector(
  props: {
    tabs: string[]
    tab?: string
    summary?: string
    nodes: InspectorNode[]
    selected?: string
    label?: string
  } & Events<{ 'update:tab': string; 'update:selected': string }>,
) {
  const emit = emits<{ 'update:tab': string; 'update:selected': string }>()
  const tab = state(props.tab ?? props.tabs[0])
  watch(
    () => props.tab,
    (v) => tab.set(v ?? tab()),
  )
  const chosen = state(props.selected)
  watch(
    () => props.selected,
    (v) => chosen.set(v),
  )
  const pickTab = (t: string, el?: Element) => (
    tab.set(t),
    emit('update:tab', t),
    (el?.parentElement?.querySelector(`[data-tab="${CSS.escape(t)}"]`) as HTMLElement | null)?.focus()
  )
  const pick = (id: string) => (chosen.set(id), emit('update:selected', id))
  // (the one Tab stop: the chosen row, else the first — also when what was chosen is no longer a row)
  const stop = derived(() => (props.nodes.some((n) => n.id === chosen()) ? chosen() : props.nodes[0]?.id))
  const tabKey = (e: KeyboardEvent) => {
    const i = props.tabs.indexOf(tab())
    const next = step(e.key, i, props.tabs.length, () => false, 'x')
    if (next !== null) (e.preventDefault(), pickTab(props.tabs[next], e.target as Element))
  }
  const rowKey = (e: KeyboardEvent, el: Element) => {
    const i = props.nodes.findIndex((n) => n.id === chosen())
    const next = step(e.key, i, props.nodes.length, () => false)
    if (next === null) return
    e.preventDefault()
    pick(props.nodes[next].id)
    ;(el.children[next] as HTMLElement | undefined)?.focus()
  }
  return (
    <div class="ui-inspector">
      <div class="ui-inspector-bar">
        <div
          role="tablist"
          aria-label={props.label ?? say('inspector', 'Inspector')}
          class="ui-inspector-tabs"
          on:keydown={tabKey}
        >
          <For each={props.tabs}>
            {(t) => (
              <button
                type="button"
                role="tab"
                data-tab={t}
                class="ui-inspector-tab"
                aria-selected={t === tab() ? 'true' : 'false'}
                tabindex={t === tab() ? '0' : '-1'}
                on:click={() => pickTab(t)}
              >
                {t}
              </button>
            )}
          </For>
        </div>
        <If when={props.summary}>
          <span class="ui-inspector-summary">{props.summary}</span>
        </If>
      </div>
      <ul role="listbox" aria-label={tab()} class="ui-inspector-rows" on:keydown={(e, el) => rowKey(e, el)}>
        <For each={props.nodes} key={(n) => n.id}>
          {(n) => (
            <li
              role="option"
              class={`ui-inspector-row ui-kind-${n().kind}`}
              style:padding-left={12 + (n().depth ?? 0) * 20 + 'px'}
              aria-selected={chosen() === n().id ? 'true' : 'false'}
              tabindex={stop() === n().id ? '0' : '-1'}
              on:click={() => pick(n().id)}
            >
              <If
                when={n().kind === 'component'}
                fallback={
                  <>
                    <span class="ui-inspector-name">{n().name}</span>
                    <span class="ui-inspector-detail">
                      {n().kind}
                      {n().detail ? `, ${n().detail}` : ''}
                    </span>
                    <span class="ui-inspector-value">{n().value}</span>
                    <span class="ui-inspector-id">#{n().id}</span>
                  </>
                }
              >
                <svg
                  class="ui-inspector-chevron"
                  viewBox="0 0 20 20"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M4 7l6 6 6-6"></path>
                </svg>
                <span class="ui-inspector-component">{n().name}</span>
                <If when={n().detail}>
                  <span class="ui-inspector-file">{n().detail}</span>
                </If>
              </If>
            </li>
          )}
        </For>
      </ul>
    </div>
  )
}
