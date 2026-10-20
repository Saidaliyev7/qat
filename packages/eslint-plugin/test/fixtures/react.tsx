// a React component next to Qat ones: no `qat` import, so qat/check leaves it alone
import { useState } from 'react'

export function Counter() {
  const [count, setCount] = useState(0)
  return <button className="btn" onClick={() => setCount(count + 1)}>{count}</button>
}
