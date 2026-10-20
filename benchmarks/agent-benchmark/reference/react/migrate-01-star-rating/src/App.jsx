import { useState } from 'react'
import './App.css'

function StarRating() {
  const [rating, setRating] = useState(0)
  const [hover, setHover] = useState(0)
  return (
    <>
      <div className="rating" data-testid="rating" role="group" aria-label="Rating" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            className={['star', n <= rating && 'on', n <= hover && 'hover'].filter(Boolean).join(' ')}
            data-testid={`star-${n}`}
            aria-label={n === 1 ? '1 star' : `${n} stars`}
            aria-pressed={n === rating}
            onClick={() => setRating((r) => (r === n ? 0 : n))}
            onMouseEnter={() => setHover(n)}
          >
            ★
          </button>
        ))}
      </div>
      <p data-testid="rating-label">{rating ? `${rating} of 5` : 'No rating'}</p>
    </>
  )
}

export default function App() {
  return <StarRating />
}
