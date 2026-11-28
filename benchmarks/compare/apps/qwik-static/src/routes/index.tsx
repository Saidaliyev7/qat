import { component$, useComputed$, useSignal } from '@builder.io/qwik'
import { Link, routeLoader$ } from '@builder.io/qwik-city'
import { type Item } from '../api'
import { useFavs } from '../favs'

// (the catalog is asked for where the page is rendered: at build, from the API the build is told of)
export const useItems = routeLoader$(async () => (await fetch(process.env.API_ORIGIN + '/api/items')).json() as Promise<Item[]>)

export default component$(() => {
  const { ids, toggle } = useFavs()
  const items = useItems()
  const q = useSignal('')
  const by = useSignal('name')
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
