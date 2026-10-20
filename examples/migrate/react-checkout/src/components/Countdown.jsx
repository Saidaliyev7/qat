import React, { useEffect, useState } from 'react'

// children as a function: the parent decides what the remaining seconds look like
export default function Countdown({ from, children }) {
  const [left, setLeft] = useState(from)
  useEffect(() => {
    const t = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000)
    return () => clearInterval(t)
  }, [])
  return children(left)
}
