// <Tooltip> (qat/ui, 9b B2), the .tsx twin of tooltip.qx: the same component, the same output.
import { effect, mount, state, unmount, type QatNode } from '@qatjs/core'
import { float, uid } from '../_core/core.ts'
import '../_core/core.css'
import './tooltip.css'

export default function Tooltip(props: { text: string; children: QatNode; delay?: number }) {
  const open = state(false)
  let wrap!: HTMLSpanElement
  let tip!: HTMLSpanElement
  const id = `${uid('tooltip')}` // (a template literal: a string, not a signal)
  let timer: ReturnType<typeof setTimeout> | undefined
  const show = () => (clearTimeout(timer), (timer = setTimeout(() => open.set(true), props.delay ?? 400)))
  const hide = () => (clearTimeout(timer), open.set(false))
  mount(() => wrap.firstElementChild?.setAttribute('aria-describedby', id))
  unmount(() => clearTimeout(timer))
  effect(() => {
    if (open()) return float(tip, wrap.firstElementChild ?? wrap, { side: 'above' })
  })
  return (
    <span
      ref={wrap}
      class="ui-tooltip-anchor"
      on:pointerenter={show}
      on:pointerleave={hide}
      on:focusin={show}
      on:focusout={hide}
      on:escape={(e) => open() && (e.stopPropagation(), hide())}
    >
      {props.children}
      <span ref={tip} id={id} role="tooltip" class="ui-tooltip" popover="manual" data-open={open() ? '' : undefined}>
        {props.text}
      </span>
    </span>
  )
}
