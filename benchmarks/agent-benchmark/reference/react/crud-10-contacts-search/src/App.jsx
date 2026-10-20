import { useState } from 'react'

const CONTACTS = [
  { id: 1, name: 'Ada Lovelace', email: 'ada@math.org' },
  { id: 2, name: 'Grace Hopper', email: 'grace@navy.mil' },
  { id: 3, name: 'Alan Turing', email: 'alan@bletchley.uk' },
  { id: 4, name: 'Katherine Johnson', email: 'kj@nasa.gov' },
  { id: 5, name: 'Linus Torvalds', email: 'linus@kernel.org' },
  { id: 6, name: 'Margaret Hamilton', email: 'margaret@nasa.gov' },
]

export default function App() {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = CONTACTS.filter((c) => c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
  return (
    <main>
      <input data-testid="search" type="search" aria-label="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} />
      <button data-testid="clear" onClick={() => setQuery('')}>Clear</button>
      <p data-testid="result-count">{shown.length} of {CONTACTS.length}</p>
      {shown.length === 0 && <p data-testid="no-results">No contacts match "{query.trim()}"</p>}
      <ul data-testid="contacts">
        {shown.map((c) => (
          <li key={c.id} data-testid={`contact-${c.id}`}>
            {c.name} — {c.email}
          </li>
        ))}
      </ul>
    </main>
  )
}
