// <Kbd> (qat/ui, 9b B2 wave 3), the .tsx twin of kbd.qx: the same component, the same output.
import { For } from '@qatjs/core'
import './kbd.css'

export default function Kbd(props: { keys: string; label?: string }) {
  return (
    <span class="ui-kbds" aria-label={props.label}>
      <For each={(props.keys ?? '').split(/\+(?=.)/)}>{(k) => <kbd class="ui-kbd">{k}</kbd>}</For>
    </span>
  )
}
