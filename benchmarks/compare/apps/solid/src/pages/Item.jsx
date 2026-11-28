import { Show } from 'solid-js'
import { A, createAsync, query, useParams } from '@solidjs/router'
import { api } from '../api.js'
import { favs, toggle } from '../favs.js'

const getItem = query((id) => api.item(id), 'item')

export default function Item() {
  const params = useParams()
  const item = createAsync(() => getItem(params.id))
  return (
    <>
      <Show when={item()} fallback={<p id="loading">Loading…</p>}>
        {(it) => (
          <>
            <h1>{it().name}</h1>
            <p>{it().about}</p>
            <p>
              {it().city} · {it().price.toFixed(2)}
            </p>
            <button id="add" aria-pressed={favs().includes(it().id) ? 'true' : 'false'} onClick={() => toggle(it().id)}>
              ★ Favorite
            </button>
          </>
        )}
      </Show>
      <p>
        <A class="back" href="/">
          Back to the catalog
        </A>
      </p>
    </>
  )
}
