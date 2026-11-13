// The shop's data: 240 products made from a seed (the same on every load), their reviews, and the
// coupons. No network: lib/api.ts answers from here, late and — when asked — with a failure.
export interface Product {
  id: number
  slug: string
  title: string
  brand: string
  category: Category
  price: number
  was: number | null
  rating: number
  reviews: number
  stock: number
  colors: string[]
  sizes: string[]
  hue: number
  description: string
  added: number
}
export interface Review {
  id: number
  product: number
  author: string
  stars: number
  text: string
  date: string
}
export type Category = (typeof CATEGORIES)[number]['id']

export const CATEGORIES = [
  { id: 'audio', label: 'Audio', nouns: ['Headphones', 'Speaker', 'Earbuds', 'Turntable', 'Soundbar'] },
  { id: 'home', label: 'Home', nouns: ['Lamp', 'Kettle', 'Blanket', 'Clock', 'Vase'] },
  { id: 'wear', label: 'Clothing', nouns: ['Jacket', 'Sneakers', 'Backpack', 'Scarf', 'Cap'] },
  { id: 'desk', label: 'Desk', nouns: ['Keyboard', 'Notebook', 'Monitor Stand', 'Pen', 'Mouse'] },
  { id: 'outdoor', label: 'Outdoor', nouns: ['Tent', 'Bottle', 'Lantern', 'Hammock', 'Stove'] },
  { id: 'kitchen', label: 'Kitchen', nouns: ['Knife', 'Pan', 'Grinder', 'Scale', 'Board'] },
] as const
export const BRANDS = ['Nordlys', 'Kavir', 'Atlas & Co', 'Miro', 'Tuva', 'Halden', 'Ostra', 'Pico']
const ADJ = ['Classic', 'Compact', 'Studio', 'Field', 'Everyday', 'Pro', 'Mini', 'Heritage']
const COLORS = ['Black', 'Sand', 'Forest', 'Rust', 'Slate', 'Ivory']
const SIZES = ['S', 'M', 'L', 'XL']
const NAMES = ['Aysel', 'Tural', 'Nigar', 'Elvin', 'Leyla', 'Rauf', 'Sevda', 'Kamran', 'Günel', 'Orxan']
const SAID = ['Does what it says, and well.', 'Arrived a day early. Sturdy.', 'Good, though the colour is a shade darker than shown.', 'I bought a second one for my sister.', 'Fine for the price.', 'The packaging was damaged; the product was not.', 'Better than the one it replaced.', 'Returned it: too small for me.']

/** a small seeded generator (mulberry32): the catalog is the same on every load */
const seeded = (seed: number) => () => {
  let t = (seed += 0x6d2b79f5)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const r = seeded(20261113)
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
const some = <T,>(xs: readonly T[], n: number) => xs.filter(() => r() < n / xs.length)

export const PRODUCTS: Product[] = Array.from({ length: 240 }, (_, i) => {
  const category = CATEGORIES[i % CATEGORIES.length]
  const noun = pick(category.nouns)
  const brand = pick(BRANDS)
  const title = `${pick(ADJ)} ${noun}`
  const price = Math.round((8 + r() * 392) * 100) / 100
  const sale = r() < 0.25
  return {
    id: i + 1,
    slug: `${title}-${i + 1}`.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    title,
    brand,
    category: category.id,
    price,
    was: sale ? Math.round(price * (1.15 + r() * 0.4) * 100) / 100 : null,
    rating: Math.round((2.5 + r() * 2.5) * 10) / 10,
    reviews: Math.floor(r() * 180),
    stock: r() < 0.12 ? 0 : 1 + Math.floor(r() * 40),
    colors: some(COLORS, 3).concat(COLORS[0]).filter((c, k, a) => a.indexOf(c) === k),
    sizes: category.id === 'wear' ? SIZES : [],
    hue: Math.floor(r() * 360),
    description: `${title} by ${brand}. Made to be used every day: ${pick(['solid in the hand', 'light to carry', 'quiet', 'easy to clean', 'built to be repaired'])}, ${pick(['with a two-year warranty', 'in recycled packaging', 'made in small batches', 'with spare parts on sale'])}.`,
    added: 1_760_000_000_000 - Math.floor(r() * 400) * 86_400_000,
  }
})

const rr = seeded(7)
export const REVIEWS: Review[] = PRODUCTS.flatMap((p) =>
  Array.from({ length: Math.min(p.reviews, 12) }, (_, k) => ({
    id: p.id * 100 + k,
    product: p.id,
    author: NAMES[Math.floor(rr() * NAMES.length)],
    stars: Math.max(1, Math.min(5, Math.round(p.rating + (rr() - 0.5) * 2))),
    text: SAID[Math.floor(rr() * SAID.length)],
    date: new Date(p.added + k * 86_400_000 * 3).toISOString().slice(0, 10),
  })),
)

export const COUPONS: Record<string, { percent?: number; off?: number; min?: number; label: string }> = {
  WELCOME10: { percent: 10, label: '10% off' },
  FIVER: { off: 5, min: 30, label: '5 ₼ off orders over 30 ₼' },
  FREESHIP: { label: 'Free delivery' },
}

export const money = (n: number) => `${n.toFixed(2)} ₼`
/** a product's picture: a tile of its colour with its initials (no image files in the example) */
export const tile = (p: Pick<Product, 'hue' | 'title'>) => `linear-gradient(135deg, hsl(${p.hue} 55% 78%), hsl(${(p.hue + 40) % 360} 60% 62%))`
