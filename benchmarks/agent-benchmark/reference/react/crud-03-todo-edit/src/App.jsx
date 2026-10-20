import { useEffect, useRef, useState } from 'react'

const INITIAL = [
  { id: 1, title: 'Buy milk' },
  { id: 2, title: 'Walk the dog' },
  { id: 3, title: 'Write tests' },
]

function Editor({ id, title, onSave, onCancel }) {
  const [text, setText] = useState(title)
  const input = useRef(null)
  useEffect(() => input.current.focus(), [])
  const keydown = (e) => {
    if (e.key === 'Enter') onSave(text)
    if (e.key === 'Escape') onCancel()
  }
  return <input ref={input} data-testid={`edit-input-${id}`} aria-label="Edit title" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keydown} />
}

export default function App() {
  const [todos, setTodos] = useState(INITIAL)
  const [nextId, setNextId] = useState(4)
  const [title, setTitle] = useState('')
  const [editing, setEditing] = useState(null)
  const add = (e) => {
    e.preventDefault()
    const text = title.trim()
    if (!text) return
    setTodos((list) => [...list, { id: nextId, title: text }])
    setNextId((n) => n + 1)
    setTitle('')
  }
  const remove = (id) => setTodos((list) => list.filter((t) => t.id !== id))
  const save = (id, text) => {
    const trimmed = text.trim()
    if (trimmed) setTodos((list) => list.map((t) => (t.id === id ? { ...t, title: trimmed } : t)))
    else remove(id)
    setEditing(null)
  }
  return (
    <main>
      <ul data-testid="todos">
        {todos.map((t) => (
          <li key={t.id} data-testid={`todo-${t.id}`}>
            {editing === t.id ? (
              <Editor id={t.id} title={t.title} onSave={(text) => save(t.id, text)} onCancel={() => setEditing(null)} />
            ) : (
              <span data-testid={`title-${t.id}`}>{t.title}</span>
            )}
            <button data-testid={`edit-${t.id}`} onClick={() => setEditing(t.id)}>Edit</button>
            <button data-testid={`delete-${t.id}`} onClick={() => remove(t.id)}>Delete</button>
          </li>
        ))}
      </ul>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="new-todo" aria-label="New todo" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
    </main>
  )
}
