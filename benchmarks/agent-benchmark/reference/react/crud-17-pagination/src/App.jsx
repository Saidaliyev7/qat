import { useState } from 'react'

const INITIAL = Array.from({ length: 23 }, (_, i) => `Item ${i + 1}`)

export default function App() {
  const [items, setItems] = useState(INITIAL)
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(5)
  const [name, setName] = useState('')
  const pages = Math.max(1, Math.ceil(items.length / size))
  const shown = items.slice((page - 1) * size, page * size)
  const add = (e) => {
    e.preventDefault()
    const text = name.trim()
    if (!text) return
    setItems((list) => [...list, text])
    setPage(Math.ceil((items.length + 1) / size))
    setName('')
  }
  return (
    <main>
      <ul data-testid="items">
        {shown.map((item, i) => (
          <li key={(page - 1) * size + i}>{item}</li>
        ))}
      </ul>
      <nav>
        <button data-testid="prev" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
        <span data-testid="page-info">Page {page} of {pages}</span>
        <button data-testid="next" disabled={page === pages} onClick={() => setPage((p) => p + 1)}>Next</button>
        <select data-testid="per-page" aria-label="Items per page" value={size} onChange={(e) => (setSize(Number(e.target.value)), setPage(1))}>
          {[5, 10, 20].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </nav>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="new-item" aria-label="New item" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Add</button>
      </form>
    </main>
  )
}
