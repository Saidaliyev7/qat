import { useState } from 'react'

const SUBTOTAL = 40
const OPTIONS = [
  { id: 'standard', label: 'Standard', cost: 5 },
  { id: 'express', label: 'Express', cost: 15 },
  { id: 'pickup', label: 'Pickup', cost: 0 },
]
const money = (n) => `$${n.toFixed(2)}`

export default function App() {
  const [method, setMethod] = useState('standard')
  const [store, setStore] = useState('')
  const [result, setResult] = useState('')
  const [storeError, setStoreError] = useState(false)
  const option = OPTIONS.find((o) => o.id === method)
  const total = money(SUBTOTAL + option.cost)

  const place = () => {
    if (method === 'pickup' && !store) {
      setResult('')
      return setStoreError(true)
    }
    setResult(method === 'pickup' ? `Pickup at ${store}, total ${total}` : `${option.label} shipping, total ${total}`)
  }
  return (
    <main>
      <fieldset>
        <legend>Shipping</legend>
        {OPTIONS.map((o) => (
          <label key={o.id}>
            <input type="radio" name="shipping" value={o.id} data-testid={`ship-${o.id}`} checked={method === o.id} onChange={() => setMethod(o.id)} />
            {o.label}
          </label>
        ))}
      </fieldset>
      {method === 'pickup' && (
        <p>
          <label htmlFor="store">Pickup store</label>
          <select id="store" data-testid="store" value={store} onChange={(e) => (setStore(e.target.value), e.target.value && setStoreError(false))}>
            <option value="">Choose a store</option>
            <option>Downtown</option>
            <option>Airport</option>
          </select>
        </p>
      )}
      {storeError && method === 'pickup' && <p data-testid="store-error">Choose a pickup store</p>}
      <dl>
        <dt>Subtotal</dt><dd data-testid="subtotal">{money(SUBTOTAL)}</dd>
        <dt>Shipping</dt><dd data-testid="shipping">{option.cost ? money(option.cost) : 'Free'}</dd>
        <dt>Total</dt><dd data-testid="total">{total}</dd>
      </dl>
      <button data-testid="place-order" onClick={place}>Place order</button>
      {result && <p data-testid="result">{result}</p>}
    </main>
  )
}
