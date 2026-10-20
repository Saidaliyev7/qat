import { useState } from 'react'

const DAY = 86_400_000
// 'YYYY-MM-DD' as UTC midnight, so that daylight-saving changes do not shift the count
const toDay = (s) => Date.parse(s + 'T00:00:00Z') / DAY
const fromDay = (d) => new Date(d * DAY).toISOString().slice(0, 10)

export default function App() {
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [booked, setBooked] = useState('')
  const both = start !== '' && end !== ''
  const n = both ? toDay(end) - toDay(start) : 0
  const valid = both && n > 0
  const label = `${n} night${n === 1 ? '' : 's'}`
  return (
    <main>
      <form onSubmit={(e) => (e.preventDefault(), valid && setBooked(`Booked ${label} from ${start} to ${end}`))}>
        <label htmlFor="start">Check-in</label>
        <input id="start" type="date" data-testid="start" value={start} onChange={(e) => setStart(e.target.value)} />
        <label htmlFor="end">Check-out</label>
        <input id="end" type="date" data-testid="end" min={start ? fromDay(toDay(start) + 1) : undefined} value={end} onChange={(e) => setEnd(e.target.value)} />
        {both && !valid && <p data-testid="range-error">Check-out must be after check-in</p>}
        {valid && <p data-testid="nights">{label}</p>}
        <button type="submit" data-testid="book" disabled={!valid}>Book</button>
      </form>
      {booked && <p data-testid="booked">{booked}</p>}
    </main>
  )
}
