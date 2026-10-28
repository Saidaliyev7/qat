import { useMemo, useState } from 'react'

export function Total({ items }) {
  const [tip, setTip] = useState(10)
  const total = useMemo(() => items.reduce((s, i) => s + i.price, 0) * (1 + tip / 100), [items, tip])
  return (
    <p>
      <button onClick={() => setTip(tip + 5)}>More tip</button>
      <strong>{total.toFixed(2)} ₼</strong>
    </p>
  )
}
