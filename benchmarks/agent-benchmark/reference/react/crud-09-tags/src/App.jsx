import { useState } from 'react'

const MAX = 5

export default function App() {
  const [tags, setTags] = useState(['news', 'tech'])
  const [text, setText] = useState('')
  const keydown = (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    const tag = text.trim().toLowerCase()
    if (!tag) return
    if (!tags.includes(tag)) setTags((t) => [...t, tag])
    setText('')
  }
  return (
    <main>
      <ul data-testid="tags">
        {tags.map((t) => (
          <li key={t}>
            {t} <button aria-label={`Remove ${t}`} onClick={() => setTags((list) => list.filter((x) => x !== t))}>×</button>
          </li>
        ))}
      </ul>
      <input data-testid="tag-input" aria-label="Add a tag" value={text} disabled={tags.length >= MAX} onChange={(e) => setText(e.target.value)} onKeyDown={keydown} />
      <span data-testid="tag-count">{tags.length}/{MAX}</span>
    </main>
  )
}
