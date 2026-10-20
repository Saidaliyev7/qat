import { useState } from 'react'

const PRICE = 12.5
const MIN = 1
const MAX = 10

export default function App() {
  // the field's text, so that an invalid entry stays as typed
  const [text, setText] = useState('1')
  const qty = text.trim() === '' ? NaN : Number(text)
  const valid = Number.isInteger(qty) && qty >= MIN && qty <= MAX
  return (
    <main>
      <label htmlFor="qty">Quantity</label>
      <button data-testid="minus" aria-label="Decrease quantity" disabled={!valid || qty <= MIN} onClick={() => setText(String(qty - 1))}>−</button>
      <input id="qty" data-testid="qty" type="number" min={MIN} max={MAX} step="1" value={text} onChange={(e) => setText(e.target.value)} />
      <button data-testid="plus" aria-label="Increase quantity" disabled={!valid || qty >= MAX} onClick={() => setText(String(qty + 1))}>+</button>
      {!valid && <p data-testid="qty-error">Enter a whole number from 1 to 10</p>}
      <p>
        Total: <span data-testid="total">{valid ? `$${(qty * PRICE).toFixed(2)}` : '—'}</span>
      </p>
    </main>
  )
}
