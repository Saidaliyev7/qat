import { useSignal } from '@preact/signals'
import { memo } from 'preact/compat'
import { api } from '../api.js'
import { favs, toggle } from '../favs.js'
import { useLoad } from '../load.js'

const Row = memo(function Row({ item, fav }) {
  return (
    <div class="row" data-id={item.id}>
      <a class="name" href={`/item/${item.id}`}>
        {item.name}
      </a>
      <span>{item.city}</span>
      <span class="price">{item.price.toFixed(2)}</span>
      <button class="fav" aria-label="Favorite" aria-pressed={fav ? 'true' : 'false'} onClick={() => toggle(item.id)}>
        ★
      </button>
    </div>
  )
})

export default function Catalog() {
  const items = useLoad('items', api.items)
  const q = useSignal('')
  const by = useSignal('name')
  const rows = (items.data ?? [])
    .filter((x) => x.name.toLowerCase().includes(q.value.toLowerCase()))
    .sort((a, b) => (by.value === 'price' ? a.price - b.price : a.name.localeCompare(b.name)))
  return (
    <>
      <div class="tools">
        <input id="search" type="search" placeholder="Search" aria-label="Search" value={q} onInput={(e) => (q.value = e.currentTarget.value)} />
        <select id="sort" aria-label="Sort by" value={by} onChange={(e) => (by.value = e.currentTarget.value)}>
          <option value="name">Name</option>
          <option value="price">Price</option>
        </select>
        <span id="count">{rows.length} items</span>
      </div>
      {items.loading && <p id="loading">Loading…</p>}
      {rows.map((it) => (
        <Row key={it.id} item={it} fav={favs.value.includes(it.id)} />
      ))}
    </>
  )
}
