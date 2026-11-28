import { createEffect, createRoot, createSignal } from 'solid-js'

const read = () => {
  try {
    return JSON.parse(localStorage.getItem('favs') ?? '[]')
  } catch {
    return []
  }
}
const [favs, setFavs] = createSignal(read())
createRoot(() => createEffect(() => localStorage.setItem('favs', JSON.stringify(favs()))))
export { favs }
export const toggle = (id) => setFavs((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
