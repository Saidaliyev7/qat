import { useEffect, useState } from 'react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'

function NewTodo() {
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const submit = async (e) => {
    e.preventDefault()
    if (!title.trim()) return setError('Give the todo a title')
    setError('')
    const res = await fetch('/api/todos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title }) })
    const todo = await res.json()
    navigate(`/todos/${todo.id}`)
  }
  return (
    <form data-testid="new-form" onSubmit={submit}>
      <input data-testid="title" aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button type="submit">Create</button>
      {error && <p data-testid="title-error">{error}</p>}
    </form>
  )
}

function Todo() {
  const { id } = useParams()
  const [todo, setTodo] = useState(null)
  useEffect(() => {
    setTodo(null)
    fetch(`/api/todos/${id}`).then((r) => r.json()).then(setTodo)
  }, [id])
  if (!todo) return <p>Loading…</p>
  return (
    <main>
      <h1>{todo.title}</h1>
      <p data-testid="status">{todo.done ? 'done' : 'open'}</p>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Link data-testid="new-todo" to="/todos/new">New todo</Link>} />
      <Route path="/todos/new" element={<NewTodo />} />
      <Route path="/todos/:id" element={<Todo />} />
    </Routes>
  )
}
