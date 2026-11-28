import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { api } from '../api.js'
import { useFavs } from '../favs.js'

export default function Item() {
  const { id } = useParams()
  const { data, isPending } = useQuery({ queryKey: ['item', id], queryFn: ({ signal }) => api.item(id, { signal }) })
  const fav = useFavs((s) => !!data && s.ids.includes(data.id))
  const toggle = useFavs((s) => s.toggle)
  return (
    <>
      {isPending ? (
        <p id="loading">Loading…</p>
      ) : (
        data && (
          <>
            <h1>{data.name}</h1>
            <p>{data.about}</p>
            <p>
              {data.city} · {data.price.toFixed(2)}
            </p>
            <button id="add" aria-pressed={fav ? 'true' : 'false'} onClick={() => toggle(data.id)}>
              ★ Favorite
            </button>
          </>
        )
      )}
      <p>
        <Link className="back" to="/">
          Back to the catalog
        </Link>
      </p>
    </>
  )
}
