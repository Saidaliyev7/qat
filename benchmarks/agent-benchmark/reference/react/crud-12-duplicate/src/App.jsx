import { useState } from 'react'

export default function App() {
  const [docs, setDocs] = useState([
    { id: 1, name: 'Report' },
    { id: 2, name: 'Slides' },
  ])
  const [nextId, setNextId] = useState(3)
  const duplicate = (index) => {
    const copy = { id: nextId, name: `${docs[index].name} (copy)` }
    setDocs((list) => [...list.slice(0, index + 1), copy, ...list.slice(index + 1)])
    setNextId((n) => n + 1)
  }
  const remove = (id) => setDocs((list) => list.filter((d) => d.id !== id))
  return (
    <main>
      <p>
        <span data-testid="doc-count">{docs.length}</span> documents
      </p>
      <ul data-testid="docs">
        {docs.map((d, i) => (
          <li key={d.id} data-testid={`doc-${d.id}`}>
            <span data-testid={`name-${d.id}`}>{d.name}</span>
            <button data-testid={`duplicate-${d.id}`} onClick={() => duplicate(i)}>Duplicate</button>
            <button data-testid={`delete-${d.id}`} onClick={() => remove(d.id)}>Delete</button>
          </li>
        ))}
      </ul>
    </main>
  )
}
