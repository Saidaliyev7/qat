import { useState } from 'react'

const FILTERS = { all: () => true, active: (t) => !t.done, done: (t) => t.done }

export default function App() {
  const [todos, setTodos] = useState([])
  const [title, setTitle] = useState('')
  const [filter, setFilter] = useState('all')
  const add = (e) => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    setTodos((list) => [...list, { id: list.length + 1, title: text, done: false }])
    setTitle('')
  }
  const toggle = (id) => setTodos((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))
  const left = todos.filter((t) => !t.done).length
  return (
    <main>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="new-todo" aria-label="New todo" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <ul data-testid="todos">
        {todos.filter(FILTERS[filter]).map((t) => (
          <li key={t.id} data-testid={`todo-${t.id}`} className={t.done ? 'done' : ''}>
            <input type="checkbox" data-testid={`toggle-${t.id}`} aria-label={`Done: ${t.title}`} checked={t.done} onChange={() => toggle(t.id)} />
            {t.title}
          </li>
        ))}
      </ul>
      <p data-testid="remaining">{left} {left === 1 ? 'item' : 'items'} left</p>
      <div>
        {Object.keys(FILTERS).map((f) => (
          <button key={f} data-testid={`filter-${f}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>
        ))}
      </div>
    </main>
  )
}
