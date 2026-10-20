import { useEffect, useRef, useState } from 'react'

const MAX = 5
let nextId = 1

export default function App() {
  const [phones, setPhones] = useState(() => [{ id: nextId++, value: '' }])
  const [saved, setSaved] = useState(null)
  const [focusId, setFocusId] = useState(null)
  const inputs = useRef(new Map())

  useEffect(() => {
    if (focusId != null) inputs.current.get(focusId)?.focus()
  }, [focusId])

  const add = () => {
    const id = nextId++
    setPhones((p) => [...p, { id, value: '' }])
    setFocusId(id)
  }
  const remove = (id) => setPhones((p) => p.filter((x) => x.id !== id))
  const change = (id, value) => setPhones((p) => p.map((x) => (x.id === id ? { ...x, value } : x)))
  const submit = (e) => {
    e.preventDefault()
    const numbers = phones.map((p) => p.value.trim()).filter(Boolean)
    setSaved(numbers.length ? numbers.join(', ') : 'No phone numbers')
  }

  return (
    <main>
      <form data-testid="phones-form" onSubmit={submit}>
        <ul data-testid="phones">
          {phones.map((p, i) => (
            <li key={p.id}>
              <label htmlFor={`phone-${p.id}`}>Phone {i + 1}</label>
              <input
                id={`phone-${p.id}`}
                type="tel"
                ref={(el) => (el ? inputs.current.set(p.id, el) : inputs.current.delete(p.id))}
                value={p.value}
                onChange={(e) => change(p.id, e.target.value)}
              />
              <button type="button" aria-label={`Remove phone ${i + 1}`} disabled={phones.length === 1} onClick={() => remove(p.id)}>×</button>
            </li>
          ))}
        </ul>
        <button type="button" data-testid="add-phone" disabled={phones.length >= MAX} onClick={add}>Add phone</button>
        <button type="submit" data-testid="save">Save</button>
      </form>
      {saved && <p data-testid="saved">{saved}</p>}
    </main>
  )
}
