import { useState } from 'react'

const FILES = ['report.pdf', 'photo.jpg', 'notes.txt', 'budget.xlsx', 'song.mp3'].map((name, i) => ({ id: i + 1, name }))

export default function App() {
  const [files, setFiles] = useState(FILES)
  const [selected, setSelected] = useState(() => new Set())
  const allSelected = files.length > 0 && files.every((f) => selected.has(f.id))
  const toggle = (id) =>
    setSelected((s) => {
      const next = new Set(s)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  const toggleAll = (on) => setSelected(on ? new Set(files.map((f) => f.id)) : new Set())
  const deleteSelected = () => {
    setFiles((list) => list.filter((f) => !selected.has(f.id)))
    setSelected(new Set())
  }
  return (
    <main>
      <label>
        <input type="checkbox" data-testid="select-all" checked={allSelected} onChange={(e) => toggleAll(e.target.checked)} /> Select all
      </label>
      <p data-testid="selected-count">{selected.size} selected</p>
      <button data-testid="delete-selected" disabled={selected.size === 0} onClick={deleteSelected}>Delete selected</button>
      {files.length === 0 && <p data-testid="empty">No files</p>}
      <ul data-testid="files">
        {files.map((f) => (
          <li key={f.id} data-testid={`file-${f.id}`}>
            <label>
              <input type="checkbox" data-testid={`select-${f.id}`} checked={selected.has(f.id)} onChange={() => toggle(f.id)} /> {f.name}
            </label>
          </li>
        ))}
      </ul>
    </main>
  )
}
