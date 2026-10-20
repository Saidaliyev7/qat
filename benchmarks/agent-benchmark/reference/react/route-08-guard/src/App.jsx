import { useState } from 'react'
import { Link, Navigate, Route, Routes } from 'react-router-dom'

const isLoggedIn = () => localStorage.getItem('loggedIn') === '1'

function Links() {
  return (
    <nav>
      <Link data-testid="to-dashboard" to="/dashboard">Dashboard</Link>{' '}
      <Link data-testid="to-login" to="/login">Login</Link>
    </nav>
  )
}

function Login() {
  const [on, setOn] = useState(isLoggedIn)
  const toggle = (checked) => {
    if (checked) localStorage.setItem('loggedIn', '1')
    else localStorage.removeItem('loggedIn')
    setOn(checked)
  }
  return (
    <main>
      <h1>Login</h1>
      <label>
        <input type="checkbox" data-testid="logged-in" checked={on} onChange={(e) => toggle(e.target.checked)} /> Logged in
      </label>
      <Links />
    </main>
  )
}

function RequireLogin({ children }) {
  return isLoggedIn() ? children : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<main><h1>Home</h1><Links /></main>} />
      <Route path="/login" element={<Login />} />
      <Route path="/dashboard" element={<RequireLogin><main><h1>Dashboard</h1><Links /></main></RequireLogin>} />
    </Routes>
  )
}
