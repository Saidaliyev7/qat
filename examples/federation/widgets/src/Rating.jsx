import { useState, version } from 'react'

export default function Rating({ value = 0, max = 5, onRate }) {
  const [hover, setHover] = useState(0)
  return (
    <span className="rating" data-react={version} onMouseLeave={() => setHover(0)}>
      {Array.from({ length: max }, (_, i) => (
        <button key={i} className={i < (hover || value) ? 'on' : 'off'} aria-label={`${i + 1} stars`} onMouseEnter={() => setHover(i + 1)} onClick={() => onRate?.(i + 1)}>
          ★
        </button>
      ))}
    </span>
  )
}
