import { useState } from 'react'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TITLES = ['Account', 'Address', 'Summary']
const complete = [(v) => v.name.trim() !== '' && EMAIL.test(v.email), (v) => v.city.trim() !== '' && /^\d{5}$/.test(v.zip)]

export default function App() {
  const [step, setStep] = useState(0)
  const [values, setValues] = useState({ name: '', email: '', city: '', zip: '' })
  const [error, setError] = useState(false)
  const [order, setOrder] = useState(null)

  const input = (name, label) => (
    <>
      <label htmlFor={name}>{label}</label>
      <input id={name} data-testid={name} value={values[name]} onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))} />
    </>
  )
  const next = () => {
    if (!complete[step](values)) return setError(true)
    setError(false)
    setStep(step + 1)
  }
  const back = () => {
    setError(false)
    setStep(step - 1)
  }
  const confirm = async () => {
    const res = await fetch('/api/form/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) })
    setOrder(await res.json())
  }

  if (order) return <p data-testid="confirmation">Order {order.id} confirmed</p>
  return (
    <main>
      <h1 data-testid="step-title">Step {step + 1} of 3: {TITLES[step]}</h1>
      {step === 0 && (
        <>
          {input('name', 'Name')}
          {input('email', 'Email')}
        </>
      )}
      {step === 1 && (
        <>
          {input('city', 'City')}
          {input('zip', 'ZIP code')}
        </>
      )}
      {step === 2 && (
        <dl>
          <dt>Name</dt><dd data-testid="summary-name">{values.name}</dd>
          <dt>Email</dt><dd data-testid="summary-email">{values.email}</dd>
          <dt>City</dt><dd data-testid="summary-city">{values.city}</dd>
          <dt>ZIP code</dt><dd data-testid="summary-zip">{values.zip}</dd>
        </dl>
      )}
      {error && <p data-testid="step-error">Please complete this step</p>}
      {step > 0 && <button data-testid="back" onClick={back}>Back</button>}
      {step < 2 && <button data-testid="next" onClick={next}>Next</button>}
      {step === 2 && <button data-testid="confirm" onClick={confirm}>Confirm</button>}
    </main>
  )
}
