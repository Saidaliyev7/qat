import { useState } from 'react'
import './App.css'

const LIMIT = 140

export default function App() {
  const [text, setText] = useState('')
  const [posts, setPosts] = useState([])
  const over = text.length - LIMIT
  const post = () => {
    setPosts((p) => [{ id: crypto.randomUUID(), text: text.trim() }, ...p])
    setText('')
  }
  return (
    <main>
      <textarea data-testid="message" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} />
      <p data-testid="counter" className={over > 0 ? 'over' : ''}>{text.length}/{LIMIT}</p>
      {over > 0 && <p data-testid="too-long">{over} {over === 1 ? 'character' : 'characters'} too many</p>}
      <button data-testid="post" disabled={!text.trim() || over > 0} onClick={post}>Post</button>
      <ul data-testid="posts">
        {posts.map((p) => (
          <li key={p.id}>{p.text}</li>
        ))}
      </ul>
    </main>
  )
}
