// <Avatar>, <AvatarGroup> (qat/ui, 9b B2 wave 2), the .tsx twin of avatar.qx: the same components, the same output.
import { For, If } from '@qatjs/core'
import { say, listOf } from '../_core/core.ts'
import './avatar.css'

/** a status in the page's words */
const status = (s: 'online' | 'away' | 'busy') =>
  s === 'online' ? say('online', 'online') : s === 'away' ? say('away', 'away') : say('busy', 'busy')

/** the initials of a name: the first letter of its first two words */
export const initials = (name: string) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

export function Avatar(props: {
  name: string
  src?: string
  size?: 24 | 32 | 40
  status?: 'online' | 'away' | 'busy'
}) {
  return (
    <span class={`ui-avatar ui-avatar-${props.size ?? 32}`}>
      <If
        when={props.src}
        fallback={
          <span role="img" aria-label={props.name}>
            {initials(props.name)}
          </span>
        }
      >
        <img class="ui-avatar-img" src={props.src} alt={props.name} />
      </If>
      <If when={props.status}>
        <span class={`ui-avatar-status ui-status-${props.status}`} role="img" aria-label={status(props.status!)}></span>
      </If>
    </span>
  )
}

/** several people: the first `max` (3 by default), then "+N" */
export function AvatarGroup(props: { names: string[]; max?: number; size?: 24 | 32 | 40; label?: string }) {
  return (
    <span
      class="ui-avatar-group"
      role="group"
      aria-label={props.label ?? say('people', '{n} people', { n: listOf(props.names).length })}
    >
      <For each={listOf(props.names).slice(0, props.max ?? 3)}>
        {(n) => (
          <span class={`ui-avatar ui-avatar-${props.size ?? 32}`} role="img" aria-label={n}>
            {initials(n)}
          </span>
        )}
      </For>
      <If when={listOf(props.names).length > (props.max ?? 3)}>
        <span
          class={`ui-avatar ui-avatar-${props.size ?? 32}`}
          role="img"
          aria-label={say('andMore', 'and {n} more', { n: listOf(props.names).length - (props.max ?? 3) })}
        >
          +{listOf(props.names).length - (props.max ?? 3)}
        </span>
      </If>
    </span>
  )
}
