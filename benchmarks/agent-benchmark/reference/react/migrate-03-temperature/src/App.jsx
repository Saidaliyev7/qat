import { useState } from 'react'
import './App.css'

// '' → null (empty), '1e2' → 100, 'abc' → NaN
const parse = (text) => (text.trim() === '' ? null : Number(text))
// at most one decimal: 98.60000000000001 → '98.6', 10 → '10'
const format = (n) => String(Math.round(n * 10) / 10)
const toF = (c) => (c * 9) / 5 + 32
const toC = (f) => ((f - 32) * 5) / 9
const NAMES = { celsius: 'Celsius', fahrenheit: 'Fahrenheit' }

function Converter() {
  const [celsius, setCelsius] = useState('20')
  const [fahrenheit, setFahrenheit] = useState('68')
  const [invalid, setInvalid] = useState(null) // 'celsius' | 'fahrenheit' | null

  // typing in one field rewrites the other one; the field being typed in is never rewritten
  function edit(field, text) {
    const [setOwn, setOther, convert] = field === 'celsius' ? [setCelsius, setFahrenheit, toF] : [setFahrenheit, setCelsius, toC]
    setOwn(text)
    const n = parse(text)
    if (Number.isNaN(n)) return setInvalid(field) // the other field keeps its value
    setInvalid(null)
    setOther(n === null ? '' : format(convert(n)))
  }

  return (
    <form className="converter" data-testid="converter" onSubmit={(e) => e.preventDefault()}>
      <label>
        Celsius{' '}
        <input
          data-testid="celsius"
          inputMode="decimal"
          autoComplete="off"
          className={invalid === 'celsius' ? 'invalid' : ''}
          aria-invalid={invalid === 'celsius'}
          value={celsius}
          onChange={(e) => edit('celsius', e.target.value)}
        />
      </label>
      <span className="equals">=</span>
      <label>
        Fahrenheit{' '}
        <input
          data-testid="fahrenheit"
          inputMode="decimal"
          autoComplete="off"
          className={invalid === 'fahrenheit' ? 'invalid' : ''}
          aria-invalid={invalid === 'fahrenheit'}
          value={fahrenheit}
          onChange={(e) => edit('fahrenheit', e.target.value)}
        />
      </label>
      <p className="error" data-testid="error" role="alert" hidden={!invalid}>
        {invalid && `${NAMES[invalid]} must be a number`}
      </p>
    </form>
  )
}

export default function App() {
  return <Converter />
}
