// <Popover> (qat/ui, 9b B2 wave 2), the .tsx twin of popover.qx: the same component, the same output.
import { If, effect, emits, mount, state, watch, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { float, uid } from '../_core/core.ts'
import '../_core/core.css'
import '../button/button.css'
import './popover.css'

export default function Popover(
  props: {
    label: string
    trigger?: QatNode
    title?: QatNode
    open?: boolean
    size?: 'sm' | 'md'
    children?: QatNode
  } & Events<{ 'update:open': boolean }>,
) {
  const emit = emits<{ 'update:open': boolean }>()
  const open = state(!!props.open)
  watch(
    () => props.open,
    (v) => open.set(!!v),
  )
  let button!: HTMLButtonElement
  let panel!: HTMLDivElement
  const id = `${uid('popover')}` // (a template literal: a string, not a signal)
  const set = (v: boolean, back = false) => {
    if (v === open()) return
    open.set(v)
    emit('update:open', v)
    if (back) button.focus()
  }
  // (open: float it by the trigger and move the focus in; closing runs float's cleanup, which hides it)
  effect(() => {
    panel.hidden = !open()
    if (open())
      (float(panel, button, { gap: 8 }),
        (
          (panel.querySelector(
            'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
          ) as HTMLElement | null) ?? panel
        ).focus())
  })
  // (a press outside closes it: listened for in mount — the panel is rendered closed, on a server too)
  mount(() => {
    const away = (e: PointerEvent) =>
      open() && !panel.contains(e.target as Node) && !button.contains(e.target as Node) && set(false)
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  })
  return (
    <span class="ui-popover-wrap">
      <button
        ref={button}
        type="button"
        class={`ui-button ui-button-secondary ui-size-${props.size ?? 'md'}`}
        aria-label={props.trigger ? props.label : undefined}
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={id}
        on:click={() => set(!open())}
      >
        {props.trigger ?? props.label}
      </button>
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-label={props.title ? undefined : props.label}
        aria-labelledby={props.title ? id + '-t' : undefined}
        tabindex="-1"
        class="ui-popover"
        hidden
        on:escape={withModifiers(() => set(false, true), ['stop'])}
        on:focusout={(e) =>
          e.relatedTarget && !panel.contains(e.relatedTarget as Node) && e.relatedTarget !== button && set(false)
        }
      >
        <If when={props.title}>
          <p id={id + '-t'} class="ui-popover-title">
            {props.title}
          </p>
        </If>
        {props.children}
      </div>
    </span>
  )
}
