import { useEffect, useState } from 'react'
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom'

function Products() {
  const [params, setParams] = useSearchParams()
  const page = Number(params.get('page') ?? 1)
  const q = params.get('q') ?? ''
  const [data, setData] = useState(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`/api/products?page=${page}&size=5&q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then(setData)
      .catch(() => {})
    return () => ctrl.abort()
  }, [page, q])
  const go = (next) => setParams((p) => (p.set('page', String(next)), p))
  const search = (text) => setParams(text ? { q: text } : {}, { replace: true })
  return (
    <main>
      <input data-testid="search" aria-label="Search" value={q} onChange={(e) => search(e.target.value)} />
      <ul data-testid="products">
        {data?.items.map((p) => <li key={p.id}>{p.name}</li>)}
      </ul>
      <button data-testid="prev" disabled={page <= 1} onClick={() => go(page - 1)}>Previous</button>
      <span data-testid="page-info">{data && `Page ${data.page} of ${data.pages}`}</span>
      <button data-testid="next" disabled={!data || page >= data.pages} onClick={() => go(page + 1)}>Next</button>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/products" element={<Products />} />
      <Route path="*" element={<Navigate to="/products" />} />
    </Routes>
  )
}
