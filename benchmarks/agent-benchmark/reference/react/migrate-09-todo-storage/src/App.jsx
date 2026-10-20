import { useEffect, useState } from 'react'
import './App.css'

const KEY = 'todos-v1' // the stored format: [{ id, title, done }]
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
]

function readTodos() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? []
  } catch {
    return [] // not JSON: start empty
  }
}

function Todos() {
  const [todos, setTodos] = useState(readTodos)
  const [filter, setFilter] = useState('all') // not stored
  const [title, setTitle] = useState('')

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(todos))
  }, [todos])

  function add(e) {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    setTodos([...todos, { id: Date.now() + Math.random(), title: t, done: false }])
    setTitle('')
  }
  const toggle = (id, done) => setTodos(todos.map((t) => (t.id === id ? { ...t, done } : t)))
  const remove = (id) => setTodos(todos.filter((t) => t.id !== id))

  const shown = todos.filter((t) => (filter === 'active' ? !t.done : filter === 'completed' ? t.done : true))
  const left = todos.filter((t) => !t.done).length

  return (
    <section className="todoapp">
      <form data-testid="new-todo-form" onSubmit={add}>
        <input data-testid="new-todo" aria-label="New todo" placeholder="What needs to be done?" autoComplete="off" value={title} onChange={(e) => setTitle(e.target.value)} />
      </form>
      <ul className="todo-list" data-testid="todo-list">
        {shown.map((todo) => (
          <li key={todo.id} data-testid="todo-item" className={todo.done ? 'completed' : ''}>
            <input type="checkbox" className="toggle" checked={todo.done} aria-label={`Toggle ${todo.title}`} onChange={(e) => toggle(todo.id, e.target.checked)} />
            <span className="title">{todo.title}</span>
            <button className="destroy" aria-label={`Delete ${todo.title}`} onClick={() => remove(todo.id)}>×</button>
          </li>
        ))}
      </ul>
      <footer className="footer">
        <span data-testid="remaining">{left} {left === 1 ? 'item' : 'items'} left</span>
        <span className="filters" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.id} data-testid={`filter-${f.id}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {f.label}
            </button>
          ))}
        </span>
        <button data-testid="clear-completed" hidden={!todos.some((t) => t.done)} onClick={() => setTodos(todos.filter((t) => !t.done))}>
          Clear completed
        </button>
      </footer>
    </section>
  )
}

export default function App() {
  return <Todos />
}
