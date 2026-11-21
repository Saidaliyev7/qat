// <Card> (qat/ui, 9b B2 wave 2), the .tsx twin of card.qx: the same component, the same output.
import { If, type QatHref, type QatNode } from '@qatjs/core'
import './card.css'

export default function Card(props: {
  title?: QatNode
  description?: QatNode
  media?: QatNode
  footer?: QatNode
  href?: QatHref
  selected?: boolean
  children?: QatNode
}) {
  return (
    <article class="ui-card" class:ui-card-link={!!props.href} class:ui-selected={props.selected}>
      <If when={props.media}>
        <div class="ui-card-media">{props.media}</div>
      </If>
      <If when={props.title || props.description}>
        <div class="ui-card-head">
          <If
            when={props.href}
            fallback={
              <If when={props.title}>
                <span class="ui-card-title">{props.title}</span>
              </If>
            }
          >
            <a class="ui-card-title" href={props.href}>
              {props.title}
            </a>
          </If>
          <If when={props.description}>
            <span class="ui-card-desc">{props.description}</span>
          </If>
        </div>
      </If>
      <If when={props.children}>
        <div class="ui-card-body">{props.children}</div>
      </If>
      <If when={props.footer}>
        <div class="ui-card-foot">{props.footer}</div>
      </If>
    </article>
  )
}
