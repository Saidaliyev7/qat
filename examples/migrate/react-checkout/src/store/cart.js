import { create } from 'zustand'

export const useCart = create((set, get) => ({
  items: [],
  coupon: null,
  add: (product) =>
    set((s) => ({ items: [...s.items, { ...product, qty: 1 }] })),
  remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
  applyCoupon: (code) => set({ coupon: code }),
  clear: () => set({ items: [], coupon: null }),
  total: () => get().items.reduce((n, i) => n + i.price * i.qty, 0),
}))
