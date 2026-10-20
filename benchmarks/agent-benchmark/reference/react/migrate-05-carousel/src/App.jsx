import { useEffect, useState } from 'react'
import './App.css'

const SLIDES = [
  { title: 'Mountains', color: '#4a7c59' },
  { title: 'Ocean', color: '#2b6cb0' },
  { title: 'Desert', color: '#c05621' },
  { title: 'Forest', color: '#276749' },
]
const DELAY = 5000 // autoplay: the next slide after 5 s

function Carousel() {
  const [current, setCurrent] = useState(0)
  const [playing, setPlaying] = useState(true)
  const go = (i) => setCurrent((i + SLIDES.length) % SLIDES.length)

  // every move (by hand or by autoplay) restarts the 5 s wait
  useEffect(() => {
    if (!playing) return
    const timer = setTimeout(() => setCurrent((c) => (c + 1) % SLIDES.length), DELAY)
    return () => clearTimeout(timer)
  }, [current, playing])

  const onKeyDown = (e) => {
    if (e.key === 'ArrowLeft') go(current - 1)
    if (e.key === 'ArrowRight') go(current + 1)
  }

  return (
    <section className="carousel" data-testid="carousel" aria-roledescription="carousel" aria-label="Featured" tabIndex={0} onKeyDown={onKeyDown}>
      <div className="slides">
        {SLIDES.map((s, i) => (
          <div
            key={s.title}
            className={i === current ? 'slide active' : 'slide'}
            data-testid={`slide-${i + 1}`}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${SLIDES.length}`}
            style={{ background: s.color }}
            hidden={i !== current}
          >
            {s.title}
          </div>
        ))}
      </div>
      <button className="nav prev" data-testid="prev" aria-label="Previous slide" onClick={() => go(current - 1)}>‹</button>
      <button className="nav next" data-testid="next" aria-label="Next slide" onClick={() => go(current + 1)}>›</button>
      <div className="dots">
        {SLIDES.map((s, i) => (
          <button
            key={s.title}
            className={i === current ? 'dot active' : 'dot'}
            data-testid={`dot-${i + 1}`}
            aria-label={`Go to slide ${i + 1}`}
            aria-current={i === current ? 'true' : undefined}
            onClick={() => go(i)}
          />
        ))}
      </div>
      <p className="counter" data-testid="counter">{current + 1} / {SLIDES.length}</p>
      <button className="toggle" data-testid="toggle" aria-pressed={!playing} onClick={() => setPlaying((p) => !p)}>
        {playing ? 'Pause' : 'Play'}
      </button>
    </section>
  )
}

export default function App() {
  return <Carousel />
}
