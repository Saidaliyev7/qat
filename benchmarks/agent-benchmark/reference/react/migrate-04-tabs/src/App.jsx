import { useRef, useState } from 'react'
import './App.css'

const TABS = [
  { id: 'description', label: 'Description', content: 'A sturdy oak desk, 140 × 70 cm.' },
  { id: 'specs', label: 'Specifications', content: 'Oak, steel legs, 32 kg.' },
  { id: 'reviews', label: 'Reviews (2)', content: '“Solid and beautiful.” — “Easy to assemble.”' },
  { id: 'shipping', label: 'Shipping', content: 'Free delivery in 5–7 days.' },
]

function Tabs() {
  const [selected, setSelected] = useState(0)
  const tabRefs = useRef([])

  // arrow keys move between tabs (wrapping), Home / End go to the first / last; the selection follows the focus
  function onKeyDown(e, i) {
    const last = TABS.length - 1
    const to = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[e.key]
    if (to === undefined) return
    e.preventDefault()
    setSelected(to)
    tabRefs.current[to].focus()
  }

  return (
    <div className="tabs" data-testid="tabs">
      <div className="tab-list" role="tablist" aria-label="Product">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => (tabRefs.current[i] = el)}
            type="button"
            className={i === selected ? 'tab selected' : 'tab'}
            id={`tab-${t.id}`}
            data-testid={`tab-${t.id}`}
            role="tab"
            aria-controls={`panel-${t.id}`}
            aria-selected={i === selected}
            tabIndex={i === selected ? 0 : -1}
            onClick={() => setSelected(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="tab-panels">
        {TABS.map((t, i) => (
          <div key={t.id} className="tab-panel" id={`panel-${t.id}`} data-testid={`panel-${t.id}`} role="tabpanel" aria-labelledby={`tab-${t.id}`} tabIndex={0} hidden={i !== selected}>
            {t.content}
          </div>
        ))}
      </div>
    </div>
  )
}

export default function App() {
  return <Tabs />
}
