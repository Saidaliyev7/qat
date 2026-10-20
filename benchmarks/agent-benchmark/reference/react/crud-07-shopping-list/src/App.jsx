import { useState } from 'react'

const money = (n) => n.toFixed(2)

export default function App() {
  const [lines, setLines] = useState([])
  const [nextId, setNextId] = useState(1)
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const add = (e) => {
    e.preventDefault()
    const n = name.trim()
    const p = Number(price)
    if (!n || price === '' || !(p >= 0)) return
    setLines((l) => [...l, { id: nextId, name: n, price: p, qty: 1 }])
    setNextId((i) => i + 1)
    setName('')
    setPrice('')
  }
  const change = (id, by) =>
    setLines((l) => l.map((x) => (x.id === id ? { ...x, qty: x.qty + by } : x)).filter((x) => x.qty > 0))
  const total = lines.reduce((s, x) => s + x.price * x.qty, 0)
  const count = lines.reduce((s, x) => s + x.qty, 0)
  return (
    <main>
      <form data-testid="add-form" onSubmit={add}>
        <input data-testid="name" aria-label="Item" value={name} onChange={(e) => setName(e.target.value)} />
        <input data-testid="price" aria-label="Price" type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      <ul data-testid="lines">
        {lines.map((x) => (
          <li key={x.id} data-testid={`line-${x.id}`}>
            {x.name} × <span data-testid={`qty-${x.id}`}>{x.qty}</span> = <span data-testid={`line-total-${x.id}`}>{money(x.price * x.qty)}</span>
            <button data-testid={`inc-${x.id}`} aria-label={`More ${x.name}`} onClick={() => change(x.id, 1)}>+</button>
            <button data-testid={`dec-${x.id}`} aria-label={`Less ${x.name}`} onClick={() => change(x.id, -1)}>−</button>
          </li>
        ))}
      </ul>
      <p>
        <span data-testid="count">{count}</span> items, total <span data-testid="total">{money(total)}</span>
      </p>
    </main>
  )
}
