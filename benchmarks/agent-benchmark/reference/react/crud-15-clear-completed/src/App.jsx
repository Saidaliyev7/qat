import { useEffect, useState } from 'react'

const json = { 'content-type': 'application/json' }

export default function App() {
  const [todos, setTodos] = useState(null)
  useEffect(() => {
    fetch('/api/todos').then((r) => r.json()).then(setTodos)
  }, [])
  const toggle = async (id, done) => {
    setTodos((list) => list.map((t) => (t.id === id ? { ...t, done } : t)))
    await fetch(`/api/todos/${id}`, { method: 'PATCH', headers: json, body: JSON.stringify({ done }) })
  }
  const clearDone = async () => {
    const done = todos.filter((t) => t.done)
    await Promise.all(done.map((t) => fetch(`/api/todos/${t.id}`, { method: 'DELETE' })))
    setTodos((list) => list.filter((t) => !done.includes(t)))
  }
  if (!todos) return <p data-testid="loading">Loading…</p>
  const remaining = todos.filter((t) => !t.done).length
  return (
    <main>
      <ul data-testid="todos">
        {todos.map((t) => (
          <li key={t.id} data-testid={`todo-${t.id}`}>
            <label>
              <input type="checkbox" data-testid={`toggle-${t.id}`} checked={t.done} onChange={(e) => toggle(t.id, e.target.checked)} /> {t.title}
            </label>
          </li>
        ))}
      </ul>
      <p>
        <span data-testid="remaining">{remaining}</span> left
      </p>
      <button data-testid="clear-done" disabled={remaining === todos.length} onClick={clearDone}>Clear completed</button>
    </main>
  )
}
