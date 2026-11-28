import { For, Show, createMemo, createSignal } from 'solid-js'
import { A, createAsync, query } from '@solidjs/router'
import { api } from '../api.js'
import { favs, toggle } from '../favs.js'

const getItems = query(() => api.items(), 'items')

export default function Catalog() {
  const items = createAsync(() => getItems())
  const [q, setQ] = createSignal('')
  const [by, setBy] = createSignal('name')
  const rows = createMemo(() =>
    (items() ?? [])
      .filter((x) => x.name.toLowerCase().includes(q().toLowerCase()))
      .sort((a, b) => (by() === 'price' ? a.price - b.price : a.name.localeCompare(b.name))),
  )
  return (
    <>
      <div class="tools">
        <input id="search" type="search" placeholder="Search" aria-label="Search" value={q()} onInput={(e) => setQ(e.currentTarget.value)} />
        <select id="sort" aria-label="Sort by" value={by()} onChange={(e) => setBy(e.currentTarget.value)}>
          <option value="name">Name</option>
          <option value="price">Price</option>
        </select>
        <span id="count">{rows().length} items</span>
      </div>
      <Show when={!items()}>
        <p id="loading">Loading…</p>
      </Show>
      <For each={rows()}>
        {(it) => (
          <div class="row" data-id={it.id}>
            <A class="name" href={`/item/${it.id}`}>
              {it.name}
            </A>
            <span>{it.city}</span>
            <span class="price">{it.price.toFixed(2)}</span>
            <button class="fav" aria-label="Favorite" aria-pressed={favs().includes(it.id) ? 'true' : 'false'} onClick={() => toggle(it.id)}>
              ★
            </button>
          </div>
        )}
      </For>
    </>
  )
}
