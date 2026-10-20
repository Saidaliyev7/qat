import { useSearchParams } from 'react-router-dom'

const tabs = [
  { id: 'overview', name: 'Overview' },
  { id: 'specs', name: 'Specs' },
  { id: 'reviews', name: 'Reviews' },
]

export default function App() {
  const [params, setParams] = useSearchParams()
  const current = tabs.find((t) => t.id === params.get('tab')) ?? tabs[0]
  return (
    <main>
      <div role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" data-testid={`tab-${t.id}`} aria-selected={t === current ? 'true' : 'false'} onClick={() => setParams({ tab: t.id })}>
            {t.name}
          </button>
        ))}
      </div>
      <div role="tabpanel" data-testid="panel">{current.name}</div>
    </main>
  )
}
