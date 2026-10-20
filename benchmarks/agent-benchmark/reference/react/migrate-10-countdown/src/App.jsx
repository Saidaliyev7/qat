import { useEffect, useState } from 'react'
import './App.css'

const pad = (n) => String(n).padStart(2, '0')
const toTotal = (text) => Math.max(1, Math.floor(Number(text)) || 1)

function Countdown() {
  const [duration, setDuration] = useState('90')
  const [left, setLeft] = useState(90) // seconds left
  const [running, setRunning] = useState(false)
  const total = toTotal(duration)

  // one tick a second while running
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000)
    return () => clearInterval(timer)
  }, [running])
  // at 0 it stops by itself
  useEffect(() => {
    if (left === 0) setRunning(false)
  }, [left])

  return (
    <section className="countdown" data-testid="countdown">
      <label>
        Seconds{' '}
        <input
          type="number"
          min="1"
          data-testid="duration"
          value={duration}
          disabled={running}
          onChange={(e) => {
            // while stopped, changing the duration resets the countdown to it
            setDuration(e.target.value)
            setLeft(toTotal(e.target.value))
          }}
        />
      </label>
      <p className={left > 0 && left <= 10 ? 'display urgent' : 'display'} data-testid="display" role="timer" aria-live="off">
        {pad(Math.floor(left / 60))}:{pad(left % 60)}
      </p>
      <div className="controls">
        <button data-testid="start" disabled={running || left === 0} onClick={() => setRunning(true)}>
          {!running && left > 0 && left < total ? 'Resume' : 'Start'}
        </button>
        <button data-testid="pause" disabled={!running} onClick={() => setRunning(false)}>Pause</button>
        <button data-testid="reset" onClick={() => (setRunning(false), setLeft(total))}>Reset</button>
      </div>
      <p className="done" data-testid="done" role="alert" hidden={left !== 0}>Time's up!</p>
    </section>
  )
}

export default function App() {
  return <Countdown />
}
