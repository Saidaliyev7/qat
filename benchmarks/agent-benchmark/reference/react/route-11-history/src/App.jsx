import { useEffect } from 'react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'

function NotFound() {
  return <p data-testid="page-404">Page not found</p>
}

function Step() {
  const navigate = useNavigate()
  const { n } = useParams()
  const step = Number(n)
  useEffect(() => {
    document.title = `Step ${step} of 3`
  }, [step])
  if (![1, 2, 3].includes(step) || String(step) !== n) return <NotFound />
  return (
    <main>
      <h1>Step {step}</h1>
      <label>
        Note <input data-testid="note" key={step} />
      </label>
      <nav>
        {step > 1 && <Link data-testid="prev" to={`/guide/${step - 1}`}>Previous</Link>}{' '}
        {step < 3 && <Link data-testid="next" to={`/guide/${step + 1}`}>Next</Link>}{' '}
        <button data-testid="back" onClick={() => navigate(-1)}>Back</button>
      </nav>
    </main>
  )
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <main>
            <h1>Guide</h1>
            <Link data-testid="start" to="/guide/1">Start</Link>
          </main>
        }
      />
      <Route path="/guide/:n" element={<Step />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
