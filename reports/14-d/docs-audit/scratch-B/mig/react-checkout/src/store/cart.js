import { store } from '@qat/store'

export const cart = store({
  name: "cart",
  state: {
    items: [],
    coupon: null,
  },
  derived: {
    total: (s) => s.items.reduce((n, i) => n + i.price * i.qty, 0),
  },
  actions: {
    add(s, product) {
      s.items = [...s.items, { ...product, qty: 1 }]
    },
    remove(s, id) {
      s.items = s.items.filter((i) => i.id !== id)
    },
    applyCoupon(s, code) {
      s.coupon = code
    },
    clear(s) {
      s.items = []
      s.coupon = null
    },
  },
})
