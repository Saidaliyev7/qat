// The shop's backend, in memory: latency, abort support, a failing product and a slow one, so the
// router's abort, catch and pending paths can be exercised. Aborted requests are logged on
// `window.__api.aborted` for the e2e tests.
const products = [
  { id: '1', name: 'Kettle', price: 40, category: 'kitchen', blurb: 'Boils water, beautifully.' },
  { id: '2', name: 'Teapot', price: 25, category: 'kitchen', blurb: 'Six cups, cast iron.' },
  { id: '3', name: 'Lamp', price: 60, category: 'home', blurb: 'Warm light for long evenings.' },
  { id: '4', name: 'Chair', price: 120, category: 'home', blurb: 'Sit well.' },
  { id: '5', name: 'Notebook', price: 8, category: 'office', blurb: 'Dotted, 120 pages.' },
  { id: 'slow', name: 'Slow product', price: 1, category: 'office', blurb: 'Takes its time.' },
  { id: 'broken', name: 'Broken product', price: 1, category: 'office', blurb: 'Never loads.' },
]
const categories = [
  { id: 'kitchen', name: 'Kitchen' },
  { id: 'home', name: 'Home' },
  { id: 'office', name: 'Office' },
]
const reviews = { 1: [{ text: 'Fast and quiet.' }], 3: [{ text: 'Lovely glow.' }, { text: 'Bright enough.' }] }
/** products per page (five in all: two pages) */
const PAGE = 3
const log = () => ((globalThis.__api ??= { aborted: [], calls: [] }))

const sleep = (ms, signal, what) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      log().aborted.push(what)
      reject(new DOMException('aborted', 'AbortError'))
    })
  })

export const api = {
  async featured(signal) {
    await sleep(100, signal, 'featured')
    return products.filter((p) => ['1', '3'].includes(p.id))
  },
  async categories(signal) {
    log().calls.push('categories')
    await sleep(150, signal, 'categories')
    return categories
  },
  async products(signal) {
    log().calls.push('products')
    await sleep(150, signal, 'products')
    return products.filter((p) => p.id !== 'slow' && p.id !== 'broken')
  },
  /** the catalog a page at a time (@qatjs/load/pages): `cursor` is where the page starts; `next`, the next one's */
  async productsPage(cursor = 0, signal) {
    log().calls.push('products ' + cursor)
    await sleep(150, signal, 'products ' + cursor)
    const all = products.filter((p) => p.id !== 'slow' && p.id !== 'broken')
    return { items: all.slice(cursor, cursor + PAGE), next: cursor + PAGE < all.length ? cursor + PAGE : null, prev: cursor ? Math.max(0, cursor - PAGE) : null }
  },
  async product(id, signal) {
    log().calls.push('product ' + id)
    await sleep(id === 'slow' ? 1500 : 150, signal, 'product ' + id)
    if (id === 'broken') throw new Error('The product service failed')
    return products.find((p) => p.id === id) ?? null
  },
  async reviews(id) {
    await sleep(100)
    return [...(reviews[id] ?? [])]
  },
  async addReview(id, text) {
    await sleep(200)
    if (text.includes('fail')) throw new Error('Review rejected')
    ;(reviews[id] ??= []).push({ text })
    return [...reviews[id]]
  },
  async order(values, items) {
    await sleep(200)
    return { id: 'A' + Math.round(Math.random() * 1e6), email: values.email, items: items.length }
  },
}
