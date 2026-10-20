import { useEffect, useState } from 'react'
import { Link, Route, Routes, useLocation, useParams } from 'react-router-dom'

function NotFound() {
  const { pathname } = useLocation()
  return (
    <main data-testid="page-404">
      <h1>Not found</h1>
      <p>Nothing at <code data-testid="missing-path">{pathname}</code>.</p>
      <Link data-testid="home" to="/">Home</Link>
    </main>
  )
}

function Todos() {
  const [todos, setTodos] = useState([])
  useEffect(() => {
    fetch('/api/todos').then((r) => r.json()).then(setTodos)
  }, [])
  return (
    <ul>
      {todos.map((t) => (
        <li key={t.id}>
          <Link data-testid={`todo-link-${t.id}`} to={`/todos/${t.id}`}>{t.title}</Link>
        </li>
      ))}
    </ul>
  )
}

function Todo() {
  const { id } = useParams()
  const [todo, setTodo] = useState(undefined)
  useEffect(() => {
    setTodo(undefined)
    fetch(`/api/todos/${id}`).then((r) => (r.ok ? r.json() : null)).then(setTodo)
  }, [id])
  if (todo === undefined) return <p>Loading…</p>
  if (todo === null) return <NotFound />
  return (
    <main>
      <h1>{todo.title}</h1>
      <Link data-testid="home" to="/">Home</Link>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Todos />} />
      <Route path="/todos/:id" element={<Todo />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
