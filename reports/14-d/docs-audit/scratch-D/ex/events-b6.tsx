import { state, withModifiers } from 'qat'
import { listen } from 'qat/events'

export default function Search() {
  const q = state('')
  const y = listen(window, 'scroll', () => scrollY)
  return <input aria-label="Search" data-y={y()} on:input={withModifiers((e) => q.set(e.currentTarget.value), ['debounce:300'])} />
}
