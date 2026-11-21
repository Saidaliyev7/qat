// <Dialog>, <Confirm> (qat/ui, 9b B2), the .tsx twin of dialog.qx: the same components, the same output.
import { If, emits, mount, state, unmount, watch, withModifiers, type Events, type QatNode } from '@qatjs/core'
import { keepFocus, trapTab, uid, say } from '../_core/core.ts'
import '../_core/core.css'
import '../button/button.css'
import './dialog.css'

/** the open dialog: shown modal on mount, focus given back on unmount */
function Panel(props: {
  title: QatNode
  size?: 'sm' | 'md' | 'lg'
  variant?: 'dialog' | 'sheet' | 'side'
  alert?: boolean
  dismissible?: boolean
  close: () => void
  children?: QatNode
  actions?: QatNode
  closeLabel?: string
}) {
  let dialog!: HTMLDialogElement
  const back = keepFocus()
  const title = `${uid('dialog')}` // (a template literal: a string, not a signal)
  const dismiss = () => props.dismissible !== false && props.close()
  mount(() => (dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '')))
  // (closed first: while it is modal the page is inert, and the focus could not go back)
  unmount(() => (dialog.open && dialog.close?.(), back()))
  return (
    <dialog
      ref={dialog}
      class={`ui-dialog ui-dialog-${props.size ?? 'sm'} ui-dialog-${props.variant ?? 'dialog'}`}
      role={props.alert ? 'alertdialog' : undefined}
      aria-labelledby={title}
      aria-modal="true"
      on:cancel={withModifiers(() => {}, ['prevent'])}
    >
      <div class="ui-dialog-panel" on:outside={dismiss} on:escape={dismiss} on:keydown={(e, el) => trapTab(e, el)}>
        <header class="ui-dialog-head">
          <h2 id={title} class="ui-dialog-title">
            {props.title}
          </h2>
          <If when={props.dismissible !== false && !props.alert}>
            <button
              type="button"
              class="ui-dialog-close"
              aria-label={props.closeLabel ?? say('close', 'Close')}
              on:click={() => props.close()}
            >
              <svg
                viewBox="0 0 20 20"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
              >
                <path d="M5 5l10 10M15 5L5 15"></path>
              </svg>
            </button>
          </If>
        </header>
        <div class="ui-dialog-body">{props.children}</div>
        <If when={props.actions}>
          <footer class="ui-dialog-actions">{props.actions}</footer>
        </If>
      </div>
    </dialog>
  )
}

/** a dialog: its title, a body that scrolls, actions (`slot="actions"`, which arrives as `slots.actions`; or the `actions` prop); `bind:open` */
export function Dialog(
  props: {
    open?: boolean
    title: QatNode
    size?: 'sm' | 'md' | 'lg'
    variant?: 'dialog' | 'sheet' | 'side'
    dismissible?: boolean
    closeLabel?: string
    children?: QatNode
    actions?: QatNode
    slots?: { actions?: QatNode }
  } & Events<{ 'update:open': boolean; close: undefined }>,
) {
  const emit = emits<{ 'update:open': boolean; close: undefined }>()
  const shown = state(!!props.open)
  watch(
    () => props.open,
    (v) => shown.set(!!v),
  )
  const close = () => {
    shown.set(false)
    emit('update:open', false)
    emit('close', undefined)
  }
  return (
    <If when={shown()}>
      <Panel
        title={props.title}
        size={props.size}
        variant={props.variant}
        dismissible={props.dismissible}
        closeLabel={props.closeLabel}
        close={close}
        actions={props.slots?.actions ?? props.actions}
      >
        {props.children}
      </Panel>
    </If>
  )
}

/** a confirmation: the question, what follows, the safe answer (focused) and the confirming one */
export function Confirm(
  props: {
    open?: boolean
    title: QatNode
    confirm: string
    cancel?: string
    danger?: boolean
    children?: QatNode
  } & Events<{ 'update:open': boolean; confirm: undefined; cancel: undefined }>,
) {
  const emit = emits<{ 'update:open': boolean; confirm: undefined; cancel: undefined }>()
  const shown = state(!!props.open)
  watch(
    () => props.open,
    (v) => shown.set(!!v),
  )
  const answer = (yes: boolean) => {
    shown.set(false)
    emit('update:open', false)
    yes ? emit('confirm', undefined) : emit('cancel', undefined)
  }
  return (
    <If when={shown()}>
      <Panel
        title={props.title}
        size="sm"
        alert
        close={() => answer(false)}
        actions={
          <span class="ui-dialog-buttons">
            <button
              type="button"
              class="ui-button ui-button-secondary ui-size-md"
              autofocus
              on:click={() => answer(false)}
            >
              {props.cancel ?? say('cancel', 'Cancel')}
            </button>
            <button
              type="button"
              class={`ui-button ui-size-md ${props.danger ? 'ui-button-danger' : 'ui-button-primary'}`}
              on:click={() => answer(true)}
            >
              {props.confirm}
            </button>
          </span>
        }
      >
        {props.children}
      </Panel>
    </If>
  )
}
