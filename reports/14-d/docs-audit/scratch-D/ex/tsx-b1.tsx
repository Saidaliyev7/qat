import { state, derived, mount, If, For } from 'qat'

export default function UserCard({ user }: { user: { name: string; bio: string; hidden?: boolean; tags: string[] } }) {
  const likes = state(0)
  const label = derived(() => `${likes()} likes`)
  mount(() => console.log('mounted'))
  return (
    <article class="card">
      <h2>{user.name}</h2>
      <If when={!user.hidden}><p>{user.bio}</p></If>
      <ul><For each={user.tags} key={(t) => t}>{(t) => <li>{t()}</li>}</For></ul>
      <button on:click={() => likes.set((n) => n + 1)}>{label()}</button>
    </article>
  )
}
