import { useState } from 'react'

const TRACKS = ['Intro', 'Verse', 'Chorus', 'Bridge', 'Outro'].map((name, i) => ({ id: i + 1, name }))

export default function App() {
  const [tracks, setTracks] = useState(TRACKS)
  const move = (index, by) =>
    setTracks((list) => {
      const next = [...list]
      ;[next[index], next[index + by]] = [next[index + by], next[index]]
      return next
    })
  return (
    <main>
      <ol data-testid="playlist">
        {tracks.map((t, i) => (
          <li key={t.id} data-testid={`track-${t.id}`}>
            <span data-testid={`name-${t.id}`}>{t.name}</span>
            <button data-testid={`up-${t.id}`} aria-label={`Move ${t.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button data-testid={`down-${t.id}`} aria-label={`Move ${t.name} down`} disabled={i === tracks.length - 1} onClick={() => move(i, 1)}>↓</button>
          </li>
        ))}
      </ol>
      <p data-testid="order">{tracks.map((t) => t.id).join(',')}</p>
    </main>
  )
}
