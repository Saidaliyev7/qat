import { effect, signal } from '@preact/signals'

const read = () => {
  try {
    return JSON.parse(localStorage.getItem('favs') ?? '[]')
  } catch {
    return []
  }
}
export const favs = signal(read())
effect(() => localStorage.setItem('favs', JSON.stringify(favs.value)))
export const toggle = (id) => (favs.value = favs.value.includes(id) ? favs.value.filter((x) => x !== id) : [...favs.value, id])
