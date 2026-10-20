import { useState } from 'react'

const FILMS = ['Alien', 'Brazil', 'Casablanca', 'Dune', 'Fargo'].map((title, i) => ({ id: i + 1, title }))

export default function App() {
  const [favs, setFavs] = useState(() => new Set())
  const [onlyFavs, setOnlyFavs] = useState(false)
  const toggle = (id) =>
    setFavs((s) => {
      const next = new Set(s)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  const shown = onlyFavs ? FILMS.filter((f) => favs.has(f.id)) : FILMS
  return (
    <main>
      <label>
        <input type="checkbox" data-testid="only-favs" checked={onlyFavs} onChange={(e) => setOnlyFavs(e.target.checked)} /> Only favorites
      </label>
      <p>
        Favorites: <span data-testid="fav-count">{favs.size}</span>
      </p>
      {onlyFavs && favs.size === 0 && <p data-testid="no-favs">No favorites yet</p>}
      <ul data-testid="films">
        {shown.map((f) => (
          <li key={f.id} data-testid={`film-${f.id}`}>
            {f.title}
            <button data-testid={`star-${f.id}`} aria-label={`Favorite ${f.title}`} aria-pressed={favs.has(f.id)} onClick={() => toggle(f.id)}>
              {favs.has(f.id) ? '★' : '☆'}
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}
