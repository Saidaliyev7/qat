import { useState } from 'react'

const INITIAL = [
  { id: 1, title: 'Design', column: 'todo' },
  { id: 2, title: 'Build', column: 'todo' },
  { id: 3, title: 'Plan', column: 'done' },
]
const COLUMNS = [
  { id: 'todo', name: 'To do' },
  { id: 'done', name: 'Done' },
]

export default function App() {
  const [cards, setCards] = useState(INITIAL)
  const [nextId, setNextId] = useState(4)
  const [title, setTitle] = useState('')
  // moving appends: the card goes to the end of the list, so it is last in its new column
  const move = (id) =>
    setCards((list) => {
      const card = list.find((c) => c.id === id)
      return [...list.filter((c) => c.id !== id), { ...card, column: card.column === 'todo' ? 'done' : 'todo' }]
    })
  const remove = (id) => setCards((list) => list.filter((c) => c.id !== id))
  const add = (e) => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    setCards((list) => [...list, { id: nextId, title: text, column: 'todo' }])
    setNextId((n) => n + 1)
    setTitle('')
  }
  return (
    <main>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="new-card" aria-label="New card" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <div className="board">
        {COLUMNS.map((col) => {
          const inColumn = cards.filter((c) => c.column === col.id)
          return (
            <section key={col.id} data-testid={`column-${col.id}`}>
              <h2>
                {col.name} (<span data-testid={`count-${col.id}`}>{inColumn.length}</span>)
              </h2>
              <ul>
                {inColumn.map((c) => (
                  <li key={c.id} data-testid={`card-${c.id}`}>
                    {c.title}
                    <button data-testid={`move-${c.id}`} onClick={() => move(c.id)}>{col.id === 'todo' ? 'Done →' : '← To do'}</button>
                    <button data-testid={`remove-${c.id}`} onClick={() => remove(c.id)}>Remove</button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </main>
  )
}
