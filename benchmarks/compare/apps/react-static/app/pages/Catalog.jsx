import { memo, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLoaderData } from 'react-router'
import { api } from '../api.js'
import { useFavs } from '../favs.js'

const Row = memo(function Row({ item, fav, toggle }) {
  return (
    <div className="row" data-id={item.id}>
      <Link className="name" to={`/item/${item.id}`}>
        {item.name}
      </Link>
      <span>{item.city}</span>
      <span className="price">{item.price.toFixed(2)}</span>
      <button className="fav" aria-label="Favorite" aria-pressed={fav ? 'true' : 'false'} onClick={() => toggle(item.id)}>
        ★
      </button>
    </div>
  )
})

// (the catalog is asked for where the page is rendered: at build, from the API the build is told of)
export const loader = () => api.items()

export default function Catalog() {
  const { data, isPending } = useQuery({ queryKey: ['items'], queryFn: ({ signal }) => api.items({ signal }), initialData: useLoaderData() })
  const [q, setQ] = useState('')
  const [by, setBy] = useState('name')
  const ids = useFavs((s) => s.ids)
  const toggle = useFavs((s) => s.toggle)
  const rows = useMemo(
    () =>
      (data ?? [])
        .filter((x) => x.name.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => (by === 'price' ? a.price - b.price : a.name.localeCompare(b.name))),
    [data, q, by],
  )
  return (
    <>
      <div className="tools">
        <input id="search" type="search" placeholder="Search" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <select id="sort" aria-label="Sort by" value={by} onChange={(e) => setBy(e.target.value)}>
          <option value="name">Name</option>
          <option value="price">Price</option>
        </select>
        <span id="count">{rows.length} items</span>
      </div>
      {isPending && <p id="loading">Loading…</p>}
      {rows.map((it) => (
        <Row key={it.id} item={it} fav={ids.includes(it.id)} toggle={toggle} />
      ))}
    </>
  )
}
