import { useEffect, useRef, useState } from 'react'

const TOPPINGS = ['Cheese', 'Mushrooms', 'Olives', 'Peppers', 'Onions']

export default function App() {
  const [checked, setChecked] = useState(['Cheese'])
  const allRef = useRef(null)
  const picked = TOPPINGS.filter((t) => checked.includes(t))
  const every = picked.length === TOPPINGS.length
  const some = picked.length > 0 && !every
  useEffect(() => {
    allRef.current.indeterminate = some
  }, [some])

  const toggle = (t) => setChecked((c) => (c.includes(t) ? c.filter((x) => x !== t) : [...c, t]))
  return (
    <main>
      <fieldset>
        <legend>Toppings</legend>
        <label>
          <input type="checkbox" data-testid="select-all" ref={allRef} checked={every} onChange={() => setChecked(every ? [] : TOPPINGS)} /> Select all
        </label>
        {TOPPINGS.map((t) => (
          <label key={t}>
            <input type="checkbox" data-testid={`topping-${t.toLowerCase()}`} checked={checked.includes(t)} onChange={() => toggle(t)} /> {t}
          </label>
        ))}
      </fieldset>
      <p data-testid="selected">{picked.length ? `${picked.length} selected: ${picked.join(', ')}` : 'None selected'}</p>
    </main>
  )
}
