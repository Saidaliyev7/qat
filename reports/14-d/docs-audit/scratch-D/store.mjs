// docs/state.md examples, run against packages/store/dist
import { pkg } from './setup.mjs'
const { store } = await import(pkg('store/dist/index.js'))
const { effect } = await import(pkg('qat/dist/index.js'))

localStorage.setItem('qat:cart', JSON.stringify({ items: [{ id: 1, qty: 2 }] }))
const cart = store({
  name: 'cart',
  state: { items: [] },
  derived: { count: (s) => s.items.reduce((n, i) => n + i.qty, 0) },
  actions: {
    add(s, product) {
      const line = s.items.find((i) => i.id === product.id)
      if (line) line.qty++
      else s.items.push({ ...product, qty: 1 })
    },
    clear(s) { s.items = [] },
  },
  persist: 'local',
  devtools: true,
})
let runs = 0
effect(() => { cart.count(); runs++ })
console.log('hydrated count', cart.count())
cart.add({ id: 1 })
console.log('after add same', cart.count(), 'effect runs', runs)
cart.add({ id: 2 })
console.log('after add new', cart.count(), 'saved', localStorage.getItem('qat:cart'))
console.log('devtools log', window.__QAT_DEVTOOLS__.log.length, JSON.stringify(window.__QAT_DEVTOOLS__.stores.cart()))
cart.items.set([])
console.log('after set []', cart.count())
const { items } = cart
console.log('destructured is signal', typeof items.set)

// Map field in a store without qat/deep/collections
const m = store({ name: 'm', state: { tags: new Map() }, actions: { tag(s, k) { s.tags.set(k, 1) } } })
let mr = 0
effect(() => { m.tags().size; mr++ })
m.tag('a')
console.log('Map in store: effect runs after tag()', mr, '(2 = reactive)')
const p = store({ name: 'p', state: { tags: new Map([['a', 1]]) }, persist: 'local' })
console.log('Map persisted as', localStorage.getItem('qat:p'))
// two unnamed persisted stores share qat:store
store({ state: { a: 1 }, persist: 'local' })
store({ state: { b: 2 }, persist: 'local' })
console.log('unnamed key', localStorage.getItem('qat:store'))
