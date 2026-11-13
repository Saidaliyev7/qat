// What the shop remembers: the cart, the wishlist, the session, the orders placed and the page's
// preferences — each a store kept in localStorage. They are made per app instance (the frame
// provides them, a page injects them): on a server, one module-level store would be every
// visitor's (QX-SERVER-GLOBAL).
import { inject, provide } from '@qatjs/core'
import { store } from '@qatjs/store'
import { toast } from '../ui/toast/toast.qx'
import type { Order, OrderLine } from './api.ts'
import type { Product } from './data.ts'

export interface Coupon {
  code: string
  label: string
  percent?: number
  off?: number
  min?: number
}

const key = (l: Pick<OrderLine, 'id' | 'color' | 'size'>) => `${l.id}|${l.color}|${l.size}`

const makeCart = () => store.scoped({
  name: 'market-cart',
  persist: 'local',
  state: { lines: [] as OrderLine[], coupon: null as Coupon | null, open: false },
  derived: {
    count: (s) => s.lines.reduce((n, l) => n + l.qty, 0),
    subtotal: (s) => s.lines.reduce((n, l) => n + l.qty * l.price, 0),
    discount: (s) => {
      const sub = s.lines.reduce((n, l) => n + l.qty * l.price, 0)
      const c = s.coupon
      if (!c || (c.min && sub < c.min)) return 0
      return Math.min(sub, c.percent ? (sub * c.percent) / 100 : (c.off ?? 0))
    },
  },
  actions: {
    add(s, p: Product, qty = 1, color = p.colors[0] ?? '', size = p.sizes[0] ?? '') {
      const line = { id: p.id, title: p.title, price: p.price, qty, color, size }
      const had = s.lines.find((l) => key(l) === key(line))
      if (had) had.qty = Math.min(had.qty + qty, 20)
      else s.lines.push(line)
    },
    setQty(s, line: OrderLine, qty: number) {
      const l = s.lines.find((x) => key(x) === key(line))
      if (l) l.qty = Math.max(1, Math.min(20, qty))
    },
    remove(s, line: OrderLine) {
      s.lines = s.lines.filter((x) => key(x) !== key(line))
    },
    clear(s) {
      s.lines = []
      s.coupon = null
    },
  },
})
/** delivery: free over 100 ₼ or with FREESHIP */
export const deliveryOf = (method: string, subtotal: number, coupon: Coupon | null) => (coupon?.code === 'FREESHIP' || subtotal >= 100 || !subtotal ? 0 : method === 'express' ? 9.9 : method === 'pickup' ? 0 : 4.5)

const makeWishlist = () => store.scoped({
  name: 'market-wishlist',
  persist: 'local',
  state: { ids: [] as number[] },
  actions: {
    toggle(s, p: Pick<Product, 'id' | 'title'>) {
      const has = s.ids.includes(p.id)
      s.ids = has ? s.ids.filter((x) => x !== p.id) : [...s.ids, p.id]
      toast({ title: has ? `${p.title} removed from your wishlist` : `${p.title} saved to your wishlist`, kind: 'info' })
    },
  },
})

const makeSession = () => store.scoped({
  name: 'market-session',
  persist: 'local',
  state: { user: null as { email: string; name: string; token: string } | null, orders: [] as Order[], recent: [] as number[], address: null as Order['address'] | null },
  actions: {
    seen(s, id: number) {
      s.recent = [id, ...s.recent.filter((x) => x !== id)].slice(0, 8)
    },
    placed(s, o: Order) {
      s.orders = [o, ...s.orders]
      s.address = o.address
    },
    cancel(s, id: string) {
      const o = s.orders.find((x) => x.id === id)
      if (o) o.status = 'Cancelled'
    },
    logout(s) {
      s.user = null
    },
  },
})

const makePrefs = () => store.scoped({ name: 'market-prefs', persist: 'local', state: { theme: '' as '' | 'light' | 'dark', view: 'grid' as 'grid' | 'list' } })

const STORES = Symbol('market.stores')
const make = () => ({ cart: makeCart(), wishlist: makeWishlist(), session: makeSession(), prefs: makePrefs() })
export type Stores = ReturnType<typeof make>
/** the frame's: the shop's stores, for everything below it */
export const provideStores = (): Stores => provide(STORES, make())
/** a page's or a part's: the stores the frame provided */
export const useStores = (): Stores => inject<Stores>(STORES)

