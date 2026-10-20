import { useState } from 'react'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function App() {
  const [email, setEmail] = useState('')
  const [agree, setAgree] = useState(false)
  const [done, setDone] = useState('')
  const valid = EMAIL.test(email) && agree
  const submit = (e) => {
    e.preventDefault()
    if (valid) setDone(`Subscribed ${email}`)
  }
  return (
    <main>
      <form data-testid="subscribe-form" onSubmit={submit}>
        <label>
          Email <input type="email" data-testid="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          <input type="checkbox" data-testid="agree" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree to receive emails
        </label>
        <button type="submit" data-testid="submit" disabled={!valid}>Subscribe</button>
      </form>
      {done && <p data-testid="done">{done}</p>}
    </main>
  )
}
