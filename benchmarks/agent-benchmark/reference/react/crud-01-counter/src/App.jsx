import { useState } from 'react'

export default function App() {
  const [count, setCount] = useState(0)
  const [step, setStep] = useState(1)
  return (
    <main>
      <p data-testid="count">{count}</p>
      <label>
        Step <input data-testid="step" type="number" value={step} onChange={(e) => setStep(Number(e.target.value))} />
      </label>
      <button data-testid="inc" onClick={() => setCount((c) => c + step)}>+</button>
      <button data-testid="dec" onClick={() => setCount((c) => Math.max(0, c - step))}>−</button>
      <button data-testid="reset" onClick={() => setCount(0)}>Reset</button>
    </main>
  )
}
