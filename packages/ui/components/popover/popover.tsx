// <Popover> (qat/ui, 9b B2 wave 2), the .tsx twin of popover.qx: the same component, the same output.
import { If, emits, mount, state, watch, withModifiers, type Events, type QatNode } from 'qat'
import { float, uid } from '../_core/core.ts'
import '../_core/core.css'
import '../button/button.css'
import './popover.css'

/** the open panel: floats by its anchor, takes the focus */
function Panel(props: { id: string; anchor: Element; label: string; title?: QatNode; close: (back: boolean) => void; children?: QatNode }) {
  let panel!: HTMLDivElement
  mount(() => {
    float(panel, props.anchor, { gap: 8 })
    ;((panel.querySelector('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])') as HTMLElement | null) ?? panel).focus()
  })
  return (
    <div
      ref={panel}
      id={props.id}
      role="dialog"
      aria-label={props.title ? undefined : props.label}
      aria-labelledby={props.title ? props.id + '-t' : undefined}
      tabindex="-1"
      class="ui-popover"
      on:outside={(e) => !props.anchor.contains(e.target as Node) && props.close(false)}
      on:escape={withModifiers(() => props.close(true), ['stop'])}
      on:focusout={(e) => e.relatedTarget && !panel.contains(e.relatedTarget as Node) && e.relatedTarget !== props.anchor && props.close(false)}
    >
      <If when={props.title}><p id={props.id + '-t'} class="ui-popover-title">{props.title}</p></If>
      {props.children}
    </div>
  )
}

export default function Popover(props: { label: string; trigger?: QatNode; title?: QatNode; open?: boolean; size?: 'sm' | 'md'; children?: QatNode } & Events<{ 'update:open': boolean }>) {
  const emit = emits<{ 'update:open': boolean }>()
  const open = state(!!props.open)
  watch(() => props.open, (v) => open.set(!!v))
  let button!: HTMLButtonElement
  const id = `${uid('popover')}` // (a template literal: a string, not a signal)
  const set = (v: boolean, back = false) => {
    open.set(v)
    emit('update:open', v)
    if (back) button.focus()
  }
  return (
    <span class="ui-popover-wrap">
      <button
        ref={button}
        type="button"
        class={`ui-button ui-button-secondary ui-size-${props.size ?? 'md'}`}
        aria-label={props.trigger ? props.label : undefined}
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={open() ? id : undefined}
        on:click={() => set(!open())}
      >
        {props.trigger ?? props.label}
      </button>
      <If when={open()}>
        <Panel id={id} anchor={button} label={props.label} title={props.title} close={(back) => set(false, back)}>{props.children}</Panel>
      </If>
    </span>
  )
}
