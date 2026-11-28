const read = () => {
  try {
    return JSON.parse(localStorage.getItem('favs') ?? '[]')
  } catch {
    return []
  }
}
// (none in the page the build rendered: a visitor's own are read once it is hydrated — `restore()`)
export const favs = $state({ ids: [] })
export const restore = () => (favs.ids = read())
export function toggle(id) {
  favs.ids = favs.ids.includes(id) ? favs.ids.filter((x) => x !== id) : [...favs.ids, id]
  localStorage.setItem('favs', JSON.stringify(favs.ids))
}
