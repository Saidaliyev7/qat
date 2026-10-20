import { useEffect, useState } from 'react'
import { Link, Route, Routes, useParams } from 'react-router-dom'

function User() {
  const id = Number(useParams().id)
  const [user, setUser] = useState(null)
  useEffect(() => {
    const ctrl = new AbortController()
    setUser(null)
    fetch(`/api/users/${id}`, { signal: ctrl.signal })
      .then((r) => r.json())
      .then(setUser)
      .catch(() => {})
    return () => ctrl.abort()
  }, [id])
  return (
    <main>
      {user ? (
        <>
          <h1>{user.name}</h1>
          <p data-testid="role">{user.role}</p>
        </>
      ) : (
        <p>Loading…</p>
      )}
      <nav>
        {id > 1 && <Link data-testid="prev" to={`/users/${id - 1}`}>Previous</Link>}{' '}
        {id < 4 && <Link data-testid="next" to={`/users/${id + 1}`}>Next</Link>}
      </nav>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Link data-testid="first" to="/users/1">Users</Link>} />
      <Route path="/users/:id" element={<User />} />
    </Routes>
  )
}
