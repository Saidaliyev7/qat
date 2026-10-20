import { useEffect, useState } from 'react'

const KEY = 'todos'

export default function App() {
  const [todos, setTodos] = useState(() => JSON.parse(localStorage.getItem(KEY) ?? '[]'))
  const [title, setTitle] = useState('')
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(todos)), [todos])
  const add = (e) => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    setTodos((list) => [...list, { id: crypto.randomUUID(), title: text, done: false }])
    setTitle('')
  }
  const toggle = (id) => setTodos((list) => list.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))
  const remove = (id) => setTodos((list) => list.filter((t) => t.id !== id))
  return (
    <main>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="new-todo" aria-label="New todo" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <p>
        <span data-testid="count">{todos.length}</span> todos
      </p>
      <ul data-testid="todos">
        {todos.map((t) => (
          <li key={t.id}>
            <label>
              <input type="checkbox" checked={t.done} onChange={() => toggle(t.id)} /> {t.title}
            </label>
            <button onClick={() => remove(t.id)}>Delete</button>
          </li>
        ))}
      </ul>
    </main>
  )
}
