// The shop's backend, in the page: every call answers late (120–420 ms), honours its AbortSignal, and
// fails when `flaky` says so — the app is written against a network, not against an array.
import { COUPONS, PRODUCTS, REVIEWS, type Category, type Product, type Review } from './data.ts'

export interface Query {
  q?: string
  category?: string
  brands?: string[]
  min?: number
  max?: number
  inStock?: boolean
  sale?: boolean
  sort?: 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'new'
  page?: number
  size?: number
}
export interface Page<T> {
  items: T[]
  total: number
  pages: number
  page: number
  facets: { categories: Record<string, number>; brands: Record<string, number>; max: number }
}
export interface OrderLine {
  id: number
  title: string
  price: number
  qty: number
  color: string
  size: string
}
export interface Order {
  id: string
  placed: string
  status: 'Processing' | 'Shipped' | 'Delivered' | 'Cancelled'
  lines: OrderLine[]
  subtotal: number
  discount: number
  delivery: number
  total: number
  address: { name: string; line: string; city: string; phone: string }
  method: string
}

/** what the page asked for: `?flaky=1` (or the switch in the footer) makes every third call fail */
export const net = { flaky: typeof location == 'object' && /[?&]flaky=1/.test(location.search), calls: 0, slow: 1 }

const wait = <T,>(value: () => T, signal?: AbortSignal): Promise<T> =>
  new Promise((ok, no) => {
    const n = ++net.calls
    const t = setTimeout(() => {
      if (net.flaky && n % 3 === 0) return no(new Error('The shop did not answer. Try again.'))
      try {
        ok(value())
      } catch (e) {
        no(e)
      }
    }, (120 + (n % 4) * 100) * net.slow)
    signal?.addEventListener('abort', () => (clearTimeout(t), no(new DOMException('aborted', 'AbortError'))))
  })

const matches = (p: Product, f: Query, skip?: 'category' | 'brands') =>
  (!f.q || `${p.title} ${p.brand}`.toLowerCase().includes(f.q.toLowerCase())) &&
  (skip === 'category' || !f.category || p.category === f.category) &&
  (skip === 'brands' || !f.brands?.length || f.brands.includes(p.brand)) &&
  (f.min == null || p.price >= f.min) &&
  (f.max == null || p.price <= f.max) &&
  (!f.inStock || p.stock > 0) &&
  (!f.sale || p.was != null)

const SORT: Record<NonNullable<Query['sort']>, (a: Product, b: Product) => number> = {
  featured: (a, b) => b.reviews * b.rating - a.reviews * a.rating,
  'price-asc': (a, b) => a.price - b.price,
  'price-desc': (a, b) => b.price - a.price,
  rating: (a, b) => b.rating - a.rating || b.reviews - a.reviews,
  new: (a, b) => b.added - a.added,
}

const count = (xs: Product[], key: (p: Product) => string) => xs.reduce<Record<string, number>>((m, p) => ((m[key(p)] = (m[key(p)] ?? 0) + 1), m), {})

export const api = {
  products: (f: Query, signal?: AbortSignal): Promise<Page<Product>> =>
    wait(() => {
      const size = f.size ?? 12
      const all = PRODUCTS.filter((p) => matches(p, f)).sort(SORT[f.sort ?? 'featured'])
      const pages = Math.max(1, Math.ceil(all.length / size))
      const page = Math.min(Math.max(1, f.page ?? 1), pages)
      return {
        items: all.slice((page - 1) * size, page * size),
        total: all.length,
        pages,
        page,
        // (a facet counts what choosing it would show: its own filter left out)
        facets: { categories: count(PRODUCTS.filter((p) => matches(p, f, 'category')), (p) => p.category), brands: count(PRODUCTS.filter((p) => matches(p, f, 'brands')), (p) => p.brand), max: Math.ceil(Math.max(...PRODUCTS.map((p) => p.price))) },
      }
    }, signal),
  product: (id: number | string, signal?: AbortSignal): Promise<Product> =>
    wait(() => {
      const p = PRODUCTS.find((x) => x.id === Number(id) || x.slug === id)
      if (!p) throw Object.assign(new Error('No such product'), { status: 404 })
      return p
    }, signal),
  reviews: (id: number, signal?: AbortSignal): Promise<Review[]> => wait(() => REVIEWS.filter((r) => r.product === id), signal),
  related: (id: number, signal?: AbortSignal): Promise<Product[]> =>
    wait(() => {
      const p = PRODUCTS.find((x) => x.id === id)!
      return PRODUCTS.filter((x) => x.category === p.category && x.id !== id).sort((a, b) => Math.abs(a.price - p.price) - Math.abs(b.price - p.price)).slice(0, 4)
    }, signal),
  byIds: (ids: number[], signal?: AbortSignal): Promise<Product[]> => wait(() => ids.map((id) => PRODUCTS.find((p) => p.id === id)!).filter(Boolean), signal),
  suggest: (q: string, signal?: AbortSignal): Promise<Product[]> => wait(() => (q.trim().length < 2 ? [] : PRODUCTS.filter((p) => matches(p, { q })).slice(0, 6)), signal),
  coupon: (code: string, signal?: AbortSignal) =>
    wait(() => {
      const c = COUPONS[code.trim().toUpperCase()]
      if (!c) throw new Error('That code is not valid')
      return { code: code.trim().toUpperCase(), ...c }
    }, signal),
  login: (email: string, password: string) =>
    wait(() => {
      if (password.length < 6 || password === 'wrong1') throw Object.assign(new Error('The email or the password is wrong'), { field: 'password' })
      return { email, name: email.split('@')[0].replace(/^./, (c) => c.toUpperCase()), token: 't-' + email.length }
    }),
  /** places the order: stock is checked again here, as a backend would */
  order: (o: Omit<Order, 'id' | 'placed' | 'status'>): Promise<Order> =>
    wait(() => {
      const short = o.lines.find((l) => (PRODUCTS.find((p) => p.id === l.id)?.stock ?? 0) < l.qty)
      if (short) throw Object.assign(new Error(`Only ${PRODUCTS.find((p) => p.id === short.id)!.stock} left of ${short.title}`), { line: short.id })
      if (/^0+$/.test(o.address.phone.replace(/\D/g, ''))) throw Object.assign(new Error('That phone number cannot be reached'), { field: 'phone' })
      for (const l of o.lines) PRODUCTS.find((p) => p.id === l.id)!.stock -= l.qty
      return { ...o, id: 'M-' + (10_000 + Math.floor(Math.random() * 89_999)), placed: new Date().toISOString(), status: 'Processing' as const }
    }),
}
export type { Category, Product, Review }
