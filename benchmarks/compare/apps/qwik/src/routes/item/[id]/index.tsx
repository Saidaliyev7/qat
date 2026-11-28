import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik'
import { Link, useLocation, type StaticGenerateHandler } from '@builder.io/qwik-city'
import { api, type Item } from '../../../api'
import { useFavs } from '../../../favs'

export default component$(() => {
  const { ids, toggle } = useFavs()
  const loc = useLocation()
  const item = useSignal<Item>()
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(
    async ({ track }) => {
      const id = track(() => loc.params.id)
      item.value = undefined
      item.value = await api.item(id)
    },
    { strategy: 'document-ready' },
  )
  return (
    <>
      {item.value ? (
        <>
          <h1>{item.value.name}</h1>
          <p>{item.value.about}</p>
          <p>
            {item.value.city} · {item.value.price.toFixed(2)}
          </p>
          <button id="add" aria-pressed={ids.value.includes(item.value.id) ? 'true' : 'false'} onClick$={() => toggle(item.value!.id)}>
            ★ Favorite
          </button>
        </>
      ) : (
        <p id="loading">Loading…</p>
      )}
      <p>
        <Link class="back" href="/">
          Back to the catalog
        </Link>
      </p>
    </>
  )
})

// (a static host has a page for each item: its shell, the data asked for in the browser)
export const onStaticGenerate: StaticGenerateHandler = async () => {
  const { items } = await import('../../../../../../shared/data.mjs')
  return { params: items.map((x: { id: number }) => ({ id: String(x.id) })) }
}
