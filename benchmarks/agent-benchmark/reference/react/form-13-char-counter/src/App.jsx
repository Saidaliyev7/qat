import { useState } from 'react'

const LIMIT = 140
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
let nextId = 1

export default function App() {
  const [text, setText] = useState('')
  const [posts, setPosts] = useState([])
  const left = LIMIT - text.length
  const canPost = text.trim() !== '' && left >= 0
  const submit = (e) => {
    e.preventDefault()
    if (!canPost) return
    setPosts((p) => [{ id: nextId++, text: text.trim() }, ...p])
    setText('')
  }
  return (
    <main>
      <form onSubmit={submit}>
        <label htmlFor="message">Message</label>
        <textarea id="message" data-testid="message" value={text} onChange={(e) => setText(e.target.value)} />
        <p data-testid="counter" className={left < 0 ? 'over' : ''}>
          {left >= 0 ? `${plural(left, 'character')} left` : `${plural(-left, 'character')} over`}
        </p>
        <button type="submit" data-testid="post" disabled={!canPost}>Post</button>
      </form>
      <ul data-testid="posts">
        {posts.map((p) => (
          <li key={p.id}>{p.text}</li>
        ))}
      </ul>
    </main>
  )
}
