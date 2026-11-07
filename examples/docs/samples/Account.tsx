import { If } from '@qat/core'

export default function Account(props: { user?: { name: string } }) {
  return (
    <section>
      <If when={props.user} fallback={<p>Loading your account…</p>}>
        <h2>{props.user.name}</h2>
      </If>
    </section>
  )
}
