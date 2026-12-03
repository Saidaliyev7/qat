// toast() and <Toaster> (qat/ui, 9b B2), the .tsx twin of toast.qx: the same components, the same output.
import { For, If, mount, shallow, unmount, watch } from '@qatjs/core'
import '../_core/core.css'
import './toast.css'
import { say } from '../_core/core.ts'

export interface ToastOptions {
  title: string
  body?: string
  kind?: 'success' | 'error' | 'pending' | 'info'
  action?: { label: string; run: () => void }
  /** ms before it goes (5000); a pending toast waits */
  duration?: number
}
interface Item extends ToastOptions {
  id: number
}

// qat-ignore QX-SERVER-GLOBAL — toasts come from events, and events happen in the browser: on a server the list stays empty
const items = shallow<Item[]>([])
let next = 0

/** show a toast; returns its handle (update it, or dismiss it now) */
export function toast(o: ToastOptions) {
  const id = ++next
  // (three show: a toast pushed out by newer ones is gone — unless it still waits for its update.
  // Kept in the list, it came back once the newer ones had gone, with its whole time again)
  const all = [...items(), { ...o, id }]
  items.set(all.filter((t, i) => i >= all.length - 3 || t.kind === 'pending'))
  return {
    update: (patch: Partial<ToastOptions>) => items.set(items().map((t) => (t.id === id ? { ...t, ...patch } : t))),
    dismiss: () => items.set(items().filter((t) => t.id !== id)),
  }
}

/** one toast: its own timer, paused while hovered or focused */
function One(props: { t: Item }) {
  let left = props.t.duration ?? 5000
  let started = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const go = () => items.set(items().filter((x) => x.id !== props.t.id))
  const run = () => {
    clearTimeout(timer)
    if (props.t.kind === 'pending') return
    started = Date.now()
    timer = setTimeout(go, left)
  }
  // (paused once: hovered and then focused, the time that had passed was taken off twice, D348)
  const pause = () => timer && (clearTimeout(timer), (timer = undefined), (left -= Date.now() - started))
  // (it runs when neither hovered nor focused: the pointer leaving a toast still focused started it, D367)
  let hover = false
  let focus = false
  const rest = () => hover || focus || run()
  mount(run)
  watch(() => props.t.kind, run)
  unmount(() => clearTimeout(timer))
  return (
    <div
      class={`ui-toast ui-toast-${props.t.kind ?? 'info'}`}
      role={props.t.kind === 'error' ? 'alert' : 'status'}
      style={{ '--ui-toast-ms': `${props.t.duration ?? 5000}ms` }}
      on:pointerenter={() => ((hover = true), pause())}
      on:pointerleave={() => ((hover = false), rest())}
      on:focusin={() => ((focus = true), pause())}
      on:focusout={() => ((focus = false), rest())}
    >
      <If
        when={props.t.kind === 'pending'}
        fallback={
          <If
            when={props.t.kind === 'success'}
            fallback={
              <If when={props.t.kind === 'error'}>
                <svg
                  viewBox="0 0 20 20"
                  aria-hidden="true"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                >
                  <circle cx="10" cy="10" r="7"></circle>
                  <path d="M7.5 7.5l5 5M12.5 7.5l-5 5"></path>
                </svg>
              </If>
            }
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
              <circle cx="10" cy="10" r="7"></circle>
              <path d="M6.5 10.5l2.5 2.5 4.5-5"></path>
            </svg>
          </If>
        }
      >
        <span class="ui-spinner" aria-hidden="true"></span>
      </If>
      <span class="ui-toast-text">
        <span class="ui-toast-title">{props.t.title}</span>
        <If when={props.t.body}>
          <span class="ui-toast-body">{props.t.body}</span>
        </If>
      </span>
      <If when={props.t.action}>
        <button type="button" class="ui-toast-action" on:click={() => (props.t.action?.run(), go())}>
          {props.t.action?.label}
        </button>
      </If>
      <button type="button" class="ui-toast-dismiss" aria-label={say('dismiss', 'Dismiss')} on:click={go}>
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
      <If when={props.t.kind !== 'pending'}>
        <span class="ui-toast-progress" aria-hidden="true"></span>
      </If>
    </div>
  )
}

/** where the toasts show: the last three, the newest at the bottom */
export function Toaster(props: { label?: string }) {
  return (
    <section class="ui-toaster" aria-label={props.label ?? say('notifications', 'Notifications')}>
      <div class="ui-toast-list" aria-live="polite">
        <For each={items().slice(-3)} key={(t) => t.id}>
          {(t) => <One t={t()} />}
        </For>
      </div>
    </section>
  )
}
