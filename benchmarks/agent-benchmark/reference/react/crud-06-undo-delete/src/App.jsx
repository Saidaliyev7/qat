import { useState } from 'react'

const ITEMS = ['Alpha', 'Bravo', 'Charlie', 'Delta'].map((name, i) => ({ id: i + 1, name }))

export default function App() {
  const [items, setItems] = useState(ITEMS)
  const [deleted, setDeleted] = useState([]) // a stack of { item, index }
  const remove = (id) => {
    const index = items.findIndex((x) => x.id === id)
    setDeleted((d) => [...d, { item: items[index], index }])
    setItems((list) => list.filter((x) => x.id !== id))
  }
  const undo = () => {
    const last = deleted[deleted.length - 1]
    setDeleted((d) => d.slice(0, -1))
    setItems((list) => [...list.slice(0, last.index), last.item, ...list.slice(last.index)])
  }
  const last = deleted[deleted.length - 1]
  return (
    <main>
      <ul data-testid="items">
        {items.map((x) => (
          <li key={x.id} data-testid={`item-${x.id}`}>
            {x.name} <button data-testid={`delete-${x.id}`} onClick={() => remove(x.id)}>Delete</button>
          </li>
        ))}
      </ul>
      {last && (
        <button data-testid="undo" onClick={undo}>
          <span data-testid="undo-label">Undo delete {last.item.name}</span>
        </button>
      )}
    </main>
  )
}
