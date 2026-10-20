import { useEffect, useState } from 'react'

export default function App() {
  const [todos, setTodos] = useState(null)
  const [title, setTitle] = useState('')
  useEffect(() => {
    fetch('/api/todos').then((r) => r.json()).then(setTodos)
  }, [])
  const add = async (e) => {
    e.preventDefault()
    if (!title.trim()) return
    const res = await fetch('/api/todos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }) })
    const todo = await res.json()
    setTodos((t) => [...t, todo])
    setTitle('')
  }
  const remove = async (id) => {
    await fetch(`/api/todos/${id}`, { method: 'DELETE' })
    setTodos((t) => t.filter((x) => x.id !== id))
  }
  if (!todos) return <p data-testid="loading">Loading…</p>
  return (
    <main>
      <ul data-testid="todos">
        {todos.map((t) => (
          <li key={t.id} data-testid={`todo-${t.id}`} className={t.done ? 'done' : ''}>
            {t.title} <button data-testid={`delete-${t.id}`} onClick={() => remove(t.id)}>Delete</button>
          </li>
        ))}
      </ul>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="new-title" aria-label="New todo" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
    </main>
  )
}
