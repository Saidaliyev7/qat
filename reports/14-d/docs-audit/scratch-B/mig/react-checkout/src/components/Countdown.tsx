import { mount, state } from 'qat'

// children as a function: the parent decides what the remaining seconds look like
export default function Countdown({ from, children }) {
  const left = state(from)
  mount(() => {
    const t = setInterval(() => left.set((n) => (n > 0 ? n - 1 : 0)), 1000)
    return () => clearInterval(t)
  })
  return () => (children(left()))
}
