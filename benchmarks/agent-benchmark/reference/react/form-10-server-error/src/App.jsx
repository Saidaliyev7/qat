import { useState } from 'react'

export default function App() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [emailError, setEmailError] = useState('')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState('')

  const submit = async (e) => {
    e.preventDefault()
    if (!email || !password) return
    setBusy(true)
    try {
      const res = await fetch('/api/form/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })
      const body = await res.json()
      if (res.status === 409) setEmailError(body.error)
      else if (res.ok) setCreated(`Account created for ${body.email}`)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main>
      <form data-testid="register-form" onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          data-testid="email"
          value={email}
          aria-invalid={emailError ? 'true' : undefined}
          aria-describedby={emailError ? 'email-error' : undefined}
          onChange={(e) => (setEmail(e.target.value), setEmailError(''))}
        />
        {emailError && <p id="email-error" data-testid="email-error">{emailError}</p>}
        <label htmlFor="password">Password</label>
        <input id="password" type="password" data-testid="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit" data-testid="submit" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
      </form>
      {created && <p data-testid="created">{created}</p>}
    </main>
  )
}
