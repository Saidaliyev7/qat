// The cart: a store saved in localStorage (persist: 'local'), shared by every page with no provider.
// Actions are synchronous and batched; `cart.count` and `cart.total` follow the items.
import { store } from '@qatjs/store'

// The cart lives in the browser: a server render reads its empty first state, and the browser resumes
// with the saved one (only the nodes that show it update).
// qat-ignore QX-SERVER-GLOBAL — persist: 'local', so the server never holds a user's cart
export const cart = store({
  name: 'cart',
  state: { items: /** @type {{ id: string, name: string, price: number, qty: number }[]} */ ([]) },
  derived: {
    count: (s) => s.items.reduce((n, i) => n + i.qty, 0),
    total: (s) => s.items.reduce((n, i) => n + i.qty * i.price, 0),
  },
  actions: {
    add(s, /** @type {{ id: string, name: string, price: number }} */ product, qty = 1) {
      const line = s.items.find((i) => i.id === product.id)
      if (line) line.qty += qty
      else s.items.push({ id: product.id, name: product.name, price: product.price, qty })
    },
    remove(s, /** @type {string} */ id) {
      s.items = s.items.filter((i) => i.id !== id)
    },
    clear(s) {
      s.items = []
    },
  },
  persist: 'local',
})
