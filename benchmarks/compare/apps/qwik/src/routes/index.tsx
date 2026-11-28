import { component$, useComputed$, useSignal, useVisibleTask$ } from '@builder.io/qwik'
import { Link } from '@builder.io/qwik-city'
import { api, type Item } from '../api'
import { useFavs } from '../favs'

export default component$(() => {
  const { ids, toggle } = useFavs()
  const items = useSignal<Item[]>()
  const q = useSignal('')
  const by = useSignal('name')
  // (the catalog is asked for in the browser: the host serves files, and the data is the API's)
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async () => void (items.value = await api.items()), { strategy: 'document-ready' })
  const rows = useComputed$(() =>
    (items.value ?? [])
      .filter((x) => x.name.toLowerCase().includes(q.value.toLowerCase()))
      .sort((a, b) => (by.value === 'price' ? a.price - b.price : a.name.localeCompare(b.name))),
  )
  return (
    <>
      <div class="tools">
        <input id="search" type="search" placeholder="Search" aria-label="Search" bind:value={q} />
        <select id="sort" aria-label="Sort by" bind:value={by}>
          <option value="name">Name</option>
          <option value="price">Price</option>
        </select>
        <span id="count">{rows.value.length} items</span>
      </div>
      {!items.value && <p id="loading">Loading…</p>}
      {rows.value.map((it) => (
        <div class="row" key={it.id} data-id={it.id}>
          <Link class="name" href={`/item/${it.id}/`}>
            {it.name}
          </Link>
          <span>{it.city}</span>
          <span class="price">{it.price.toFixed(2)}</span>
          <button class="fav" aria-label="Favorite" aria-pressed={ids.value.includes(it.id) ? 'true' : 'false'} onClick$={() => toggle(it.id)}>
            ★
          </button>
        </div>
      ))}
    </>
  )
})
