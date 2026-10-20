import { useEffect, useState } from 'react'
import { Link, Route, Routes, useParams } from 'react-router-dom'

function Users() {
  const [users, setUsers] = useState([])
  useEffect(() => {
    fetch('/api/users').then((r) => r.json()).then(setUsers)
  }, [])
  return (
    <ul>
      {users.map((u) => (
        <li key={u.id}>
          <Link data-testid={`user-link-${u.id}`} to={`/users/${u.id}`}>{u.name}</Link>
        </li>
      ))}
    </ul>
  )
}

function User() {
  const { id } = useParams()
  const [user, setUser] = useState(undefined)
  useEffect(() => {
    setUser(undefined)
    fetch(`/api/users/${id}`).then((r) => (r.ok ? r.json() : null)).then(setUser)
  }, [id])
  if (user === undefined) return <p>Loading…</p>
  if (user === null) return <p data-testid="not-found">No such user</p>
  return (
    <article>
      <h1>{user.name}</h1>
      <p data-testid="email">{user.email}</p>
      <Link data-testid="back" to="/users">All users</Link>
    </article>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Link data-testid="to-users" to="/users">Users</Link>} />
      <Route path="/users" element={<Users />} />
      <Route path="/users/:id" element={<User />} />
      <Route path="*" element={<p data-testid="page-404">Page not found</p>} />
    </Routes>
  )
}
