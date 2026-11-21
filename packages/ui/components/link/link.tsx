// <Link> (qat/ui, 9b B2), the .tsx twin of link.qx: the same component, the same output.
import { If, type QatHref, type QatNode } from '@qatjs/core'
import '../_core/core.css'
import './link.css'
import { say } from '../_core/core.ts'

export default function Link(props: { href: QatHref; external?: boolean; children?: QatNode }) {
  return (
    <a
      class="ui-link"
      href={props.href}
      target={props.external ? '_blank' : undefined}
      rel={props.external ? 'noopener noreferrer' : undefined}
      on:_={props}
    >
      {props.children}
      <If when={props.external}>
        <svg
          viewBox="0 0 20 20"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M11 4h5v5M16 4l-7 7M15 11v5H4V5h5"></path>
        </svg>
        <span class="ui-sr-only"> {say('newTab', '(opens in a new tab)')}</span>
      </If>
    </a>
  )
}
