import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

export default function Report() {
  const [report, setReport] = useState(null)
  useEffect(() => {
    const ctrl = new AbortController()
    fetch('/api/slow', { signal: ctrl.signal })
      .then((r) => r.json())
      .then(setReport)
      .catch(() => {})
    return () => ctrl.abort()
  }, [])
  return (
    <main>
      <h1>Report</h1>
      {report ? <p data-testid="report">{report.message}</p> : <p data-testid="loading">Loading…</p>}
      <Link data-testid="home" to="/">Home</Link>
    </main>
  )
}
