// <Button> (qat/ui, 9b B2), the .tsx twin of button.qx: the same component, the same output.
import { If, withModifiers, type Events, type QatNode } from '@qatjs/core'
import '../_core/core.css'
import './button.css'

export default function Button(
  props: {
    variant?: 'primary' | 'secondary' | 'tertiary' | 'danger' | 'danger-tertiary'
    size?: 'sm' | 'md' | 'lg'
    type?: 'button' | 'submit' | 'reset'
    loading?: boolean
    disabled?: boolean
    /** the accessible name, for an icon-only button */
    label?: string
    icon?: QatNode
    iconEnd?: QatNode
    children?: QatNode
  } & Events<{ click: MouseEvent }>,
) {
  return (
    <button
      type={props.type ?? 'button'}
      class={`ui-button ui-button-${props.variant ?? 'secondary'} ui-size-${props.size ?? 'md'}`}
      class:ui-icon-only={!props.children}
      disabled={props.disabled}
      aria-label={props.label}
      aria-disabled={props.loading ? 'true' : undefined}
      aria-busy={props.loading ? 'true' : undefined}
      on:click={withModifiers((e) => props.loading && (e.preventDefault(), e.stopPropagation()), ['capture'])}
      on:_={props}
    >
      <If when={props.loading} fallback={props.icon}>
        <span class="ui-spinner" aria-hidden="true"></span>
      </If>
      {props.children}
      {props.iconEnd}
    </button>
  )
}
