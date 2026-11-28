import { useRoute } from 'preact-iso'
import { api } from '../api.js'
import { favs, toggle } from '../favs.js'
import { useLoad } from '../load.js'

export default function Item() {
  const { id } = useRoute().params
  const item = useLoad('item:' + id, (o) => api.item(id, o))
  return (
    <>
      {item.loading ? (
        <p id="loading">Loading…</p>
      ) : (
        item.data && (
          <>
            <h1>{item.data.name}</h1>
            <p>{item.data.about}</p>
            <p>
              {item.data.city} · {item.data.price.toFixed(2)}
            </p>
            <button id="add" aria-pressed={favs.value.includes(item.data.id) ? 'true' : 'false'} onClick={() => toggle(item.data.id)}>
              ★ Favorite
            </button>
          </>
        )
      )}
      <p>
        <a class="back" href="/">
          Back to the catalog
        </a>
      </p>
    </>
  )
}
