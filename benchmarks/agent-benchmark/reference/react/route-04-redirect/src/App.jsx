import { Link, Navigate, Route, Routes } from 'react-router-dom'

export default function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <main>
            <h1>Home</h1>
            <Link data-testid="to-old" to="/old">The old page</Link>
          </main>
        }
      />
      <Route
        path="/new"
        element={
          <main>
            <h1>The new page</h1>
            <Link data-testid="home" to="/">Home</Link>
          </main>
        }
      />
      <Route path="/old" element={<Navigate to="/new" replace />} />
    </Routes>
  )
}
