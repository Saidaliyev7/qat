import { effect, signal } from 'qat'

export function useDebounce(value, ms) {
  const debounced = signal(value())
  effect(() => {
    const t = setTimeout(() => debounced.set(value()), ms())
    return () => clearTimeout(t)
  })
  return debounced
}
