const read = () => {
  try {
    return JSON.parse(localStorage.getItem('favs') ?? '[]')
  } catch {
    return []
  }
}
export const favs = $state({ ids: read() })
export function toggle(id) {
  favs.ids = favs.ids.includes(id) ? favs.ids.filter((x) => x !== id) : [...favs.ids, id]
  localStorage.setItem('favs', JSON.stringify(favs.ids))
}
