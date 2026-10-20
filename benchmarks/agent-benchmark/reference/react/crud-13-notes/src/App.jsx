import { useState } from 'react'

export default function App() {
  const [notes, setNotes] = useState([
    { id: 1, title: 'Groceries', body: 'milk, eggs' },
    { id: 2, title: 'Ideas', body: 'a framework' },
  ])
  const [nextId, setNextId] = useState(3)
  const [draft, setDraft] = useState(null) // { id, title, body } while editing
  const edit = (note) => setDraft({ ...note })
  const add = () => {
    const note = { id: nextId, title: 'Untitled', body: '' }
    setNotes((list) => [...list, note])
    setNextId((n) => n + 1)
    edit(note)
  }
  const save = () => {
    setNotes((list) => list.map((n) => (n.id === draft.id ? { ...draft, title: draft.title.trim() } : n)))
    setDraft(null)
  }
  const editing = draft !== null
  return (
    <main>
      <ul data-testid="notes">
        {notes.map((n) => (
          <li key={n.id} data-testid={`note-${n.id}`}>
            <h2 data-testid={`note-title-${n.id}`}>{n.title}</h2>
            <p data-testid={`note-body-${n.id}`}>{n.body}</p>
            <button data-testid={`edit-${n.id}`} disabled={editing} onClick={() => edit(n)}>Edit</button>
          </li>
        ))}
      </ul>
      <button data-testid="add-note" disabled={editing} onClick={add}>New note</button>
      {editing && (
        <section aria-label="Editor">
          <input data-testid="edit-title" aria-label="Title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <textarea data-testid="edit-body" aria-label="Body" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          <button data-testid="save" disabled={!draft.title.trim()} onClick={save}>Save</button>
          <button data-testid="cancel" onClick={() => setDraft(null)}>Cancel</button>
        </section>
      )}
    </main>
  )
}
