import { useEffect, useState } from 'react'

export default function App() {
  const [countries, setCountries] = useState([])
  const [country, setCountry] = useState('')
  const [cities, setCities] = useState([])
  const [city, setCity] = useState('')

  useEffect(() => {
    fetch('/api/form/countries').then((r) => r.json()).then(setCountries)
  }, [])
  useEffect(() => {
    setCities([])
    if (!country) return
    const ac = new AbortController()
    fetch(`/api/form/cities?country=${country}`, { signal: ac.signal })
      .then((r) => r.json())
      .then(setCities)
      .catch(() => {})
    return () => ac.abort()
  }, [country])

  const name = countries.find((c) => c.code === country)?.name
  return (
    <main>
      <label htmlFor="country">Country</label>
      <select id="country" data-testid="country" value={country} onChange={(e) => (setCountry(e.target.value), setCity(''))}>
        <option value="">Choose a country</option>
        {countries.map((c) => (
          <option key={c.code} value={c.code}>{c.name}</option>
        ))}
      </select>
      <label htmlFor="city">City</label>
      <select id="city" data-testid="city" value={city} disabled={!country} onChange={(e) => setCity(e.target.value)}>
        <option value="">Choose a city</option>
        {cities.map((c) => (
          <option key={c} value={c}>{c}</option>
        ))}
      </select>
      <p data-testid="choice">{country && city ? `${city}, ${name}` : 'Nothing chosen'}</p>
    </main>
  )
}
