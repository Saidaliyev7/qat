import { useState } from 'react'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function validate(v) {
  return {
    name: v.name.trim() ? '' : 'Name is required',
    email: !v.email ? 'Email is required' : EMAIL.test(v.email) ? '' : 'Enter a valid email',
    password: v.password.length >= 8 ? '' : 'Password must be at least 8 characters',
  }
}

export default function App() {
  const [values, setValues] = useState({ name: '', email: '', password: '' })
  const [touched, setTouched] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [welcome, setWelcome] = useState(null)
  const errors = validate(values)
  const shown = (f) => (touched[f] || submitted) && errors[f]

  const field = (name) => ({
    id: name,
    'data-testid': name,
    value: values[name],
    onChange: (e) => setValues((v) => ({ ...v, [name]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [name]: true })),
  })
  const submit = (e) => {
    e.preventDefault()
    setSubmitted(true)
    if (Object.values(errors).some(Boolean)) return
    setWelcome(`Welcome, ${values.name.trim()}!`)
  }

  return (
    <main>
      <form data-testid="signup" noValidate onSubmit={submit}>
        <label htmlFor="name">Name</label>
        <input {...field('name')} />
        {shown('name') && <p data-testid="name-error">{errors.name}</p>}
        <label htmlFor="email">Email</label>
        <input type="email" {...field('email')} />
        {shown('email') && <p data-testid="email-error">{errors.email}</p>}
        <label htmlFor="password">Password</label>
        <input type="password" {...field('password')} />
        {shown('password') && <p data-testid="password-error">{errors.password}</p>}
        <button type="submit">Sign up</button>
      </form>
      {welcome && <p data-testid="welcome">{welcome}</p>}
    </main>
  )
}
