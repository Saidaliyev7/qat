// <Badge> (qat/ui, 9b B2 wave 2), the .tsx twin of badge.qx: the same component, the same output.
import type { QatNode } from '@qatjs/core'
import './badge.css'

export default function Badge(props: {
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral'
  dot?: boolean
  children?: QatNode
}) {
  return (
    <span class={`ui-badge ui-tone-${props.tone ?? 'neutral'}`} class:ui-badge-dot={props.dot}>
      {props.children}
    </span>
  )
}
