// The cart: a global store persisted in localStorage (main spec §6, additions §4.1).
import { store } from '@qatjs/store'

// The cart lives in the browser (persist: local): a server render only reads its empty initial
// state, and the browser resumes with the saved one (only its own nodes update).
// qat-ignore QX-SERVER-GLOBAL
export const cart = store({
  name: 'cart',
  state: { items: /** @type {{ id: string, name: string, price: number, qty: number }[]} */ ([]) },
  derived: {
    count: (s) => s.items.reduce((n, i) => n + i.qty, 0),
    total: (s) => s.items.reduce((n, i) => n + i.qty * i.price, 0),
  },
  actions: {
    add(s, product, qty = 1) {
      const line = s.items.find((i) => i.id === product.id)
      if (line) line.qty += qty
      else s.items.push({ id: product.id, name: product.name, price: product.price, qty })
    },
    remove(s, id) {
      s.items = s.items.filter((i) => i.id !== id)
    },
    clear(s) {
      s.items = []
    },
  },
  persist: 'local',
})
