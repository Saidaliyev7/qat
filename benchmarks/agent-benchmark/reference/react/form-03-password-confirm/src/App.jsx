import { useState } from 'react'

export default function App() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saved, setSaved] = useState(false)
  const tooShort = password !== '' && password.length < 8
  const mismatch = confirm !== '' && confirm !== password
  const submit = (e) => {
    e.preventDefault()
    if (password.length < 8 || confirm !== password) return
    setSaved(true)
    setPassword('')
    setConfirm('')
  }
  return (
    <main>
      <form data-testid="password-form" onSubmit={submit}>
        <label htmlFor="password">New password</label>
        <input id="password" type="password" data-testid="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {tooShort && <p data-testid="length-error">At least 8 characters</p>}
        <label htmlFor="confirm">Confirm password</label>
        <input id="confirm" type="password" data-testid="confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        {mismatch && <p data-testid="match-error">Passwords do not match</p>}
        <button type="submit" data-testid="save">Save</button>
      </form>
      {saved && <p data-testid="saved">Password changed</p>}
    </main>
  )
}
