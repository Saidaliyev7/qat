import { effect, signal } from '@preact/signals'

const read = () => {
  try {
    return JSON.parse(localStorage.getItem('favs') ?? '[]')
  } catch {
    return []
  }
}
// (none while the page is the one the build rendered: hydration keeps the markup's attributes as
// they are, so a visitor's own favorites are read once it is done — `restore()`)
export const favs = signal([])
export const restore = () => {
  favs.value = read()
  effect(() => localStorage.setItem('favs', JSON.stringify(favs.value)))
}
export const toggle = (id) => (favs.value = favs.value.includes(id) ? favs.value.filter((x) => x !== id) : [...favs.value, id])
