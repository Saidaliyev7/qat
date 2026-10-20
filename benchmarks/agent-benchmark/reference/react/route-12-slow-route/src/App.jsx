import { lazy, Suspense } from 'react'
import { Link, Route, Routes } from 'react-router-dom'

const Report = lazy(() => import('./Report.jsx'))

export default function App() {
  return (
    <Suspense fallback={<p data-testid="loading">Loading…</p>}>
      <Routes>
        <Route
          path="/"
          element={
            <main>
              <h1>Home</h1>
              <Link data-testid="to-report" to="/report">Report</Link>
            </main>
          }
        />
        <Route path="/report" element={<Report />} />
      </Routes>
    </Suspense>
  )
}
