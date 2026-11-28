import { store } from '@qatjs/store'

export const favs = store({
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
