import { useState } from 'react'
import './App.css'

const SECTIONS = [
  { id: 'shipping', title: 'Shipping', body: 'Orders ship within 2 business days.' },
  { id: 'returns', title: 'Returns', body: 'Return anything within 30 days for a full refund.' },
  { id: 'warranty', title: 'Warranty', body: 'Every product has a two-year warranty.' },
]

function Accordion() {
  // the open section's id; at most one is open, null = none
  const [open, setOpen] = useState('shipping')
  return (
    <div className="accordion" data-testid="accordion">
      {SECTIONS.map((s) => (
        <div key={s.id} className={s.id === open ? 'acc-item open' : 'acc-item'} data-testid={`item-${s.id}`}>
          <h3>
            <button
              className="acc-header"
              id={`header-${s.id}`}
              data-testid={`header-${s.id}`}
              aria-controls={`panel-${s.id}`}
              aria-expanded={s.id === open}
              onClick={() => setOpen((o) => (o === s.id ? null : s.id))}
            >
              {s.title}
            </button>
          </h3>
          <div className="acc-panel" id={`panel-${s.id}`} data-testid={`panel-${s.id}`} role="region" aria-labelledby={`header-${s.id}`} hidden={s.id !== open}>
            {s.body}
          </div>
        </div>
      ))}
    </div>
  )
}

export default function App() {
  return <Accordion />
}
