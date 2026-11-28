import { store } from '@qatjs/store'

// (a page rendered ahead of time is everybody's: each visitor's favorites are a store of the
// shell's own, made where it runs — in the browser from localStorage)
export const Favs = Symbol('favs')
export const favorites = () =>
  store.scoped({
    name: 'favs',
    state: { ids: /** @type {number[]} */ ([]) },
    derived: { count: (s) => s.ids.length },
    actions: {
      toggle(s, /** @type {number} */ id) {
        s.ids = s.ids.includes(id) ? s.ids.filter((x) => x !== id) : [...s.ids, id]
      },
    },
    persist: 'local',
  })
