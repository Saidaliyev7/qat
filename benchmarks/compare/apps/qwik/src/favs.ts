import { $, createContextId, useContext, type Signal } from '@builder.io/qwik'

export const Favs = createContextId<Signal<number[]>>('favs')

/** the favorites, and the way one is made or unmade (kept in localStorage) */
export function useFavs() {
  const ids = useContext(Favs)
  const toggle = $((id: number) => {
    ids.value = ids.value.includes(id) ? ids.value.filter((x) => x !== id) : [...ids.value, id]
    localStorage.setItem('favs', JSON.stringify(ids.value))
  })
  return { ids, toggle }
}
