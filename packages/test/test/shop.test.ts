// @vitest-environment happy-dom
// Reactive-graph tests on examples/shop (9c B2): what a shop action updates — a like, a search, a
// product added, a line removed, a checkout submitted — exactly, and the effects it runs.
// QAT_PROBE=1 prints each case's updated nodes.
import { join } from 'node:path'
import { component, provide } from '@qatjs/core'
import { LoadCache, createCache } from '@qatjs/load'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { messages, render } from '../src/index.js'
import { loadAll } from './harness'

const root = join(process.cwd(), 'examples/shop')
// (the shop's messages, compiled as qatjs dev serves them: qatjs test does this from locales/)
beforeAll(async () => {
  const { readLocales } = await import('../../toolchain/src/bundle/locale.js' as string)
  const { compileDictionary } = await import('../../toolchain/src/icu.js' as string)
  messages(Object.fromEntries(Object.entries(readLocales(root) as Record<string, any>).map(([l, d]) => [l, compileDictionary(d).messages])))
})
const src = (f: string) => join(root, 'src', f)
const probe = (name: string, u: any) => process.env.QAT_PROBE && console.log(`PROBE ${name}: ${u.describe().split('\n').join(' | ')} effects ${u.effects}`)
/** the product list and the view store, the catalog's one page answered at once (the list loads it itself: @qatjs/load/pages) */
const catalog = async (items: object[]) => {
  const [list, view, api] = await loadAll([src('pages/products/list.qx'), src('stores/view.js'), src('api.js')], root)
  api.api.productsPage = async () => ({ items, next: null, prev: null })
  return [list, view]
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
}
// (and the URL: a search writes ?q=, which the next list would read)
beforeEach(() => (localStorage.clear(), history.replaceState(null, '', '/')))
afterEach(() => (document.body.innerHTML = ''))

describe('examples/shop', () => {
  it('a like updates its count, and runs the effect that reads it', async () => {
    const [m] = await loadAll([src('components/likes.qx')], root)
    const r = render(m.default)
    const u = r.click('.likes button')
    probe('likes', u)
    expect(u).toUpdate(['.likes .count'])
    expect(u).toRunEffects(1)
  })
  it('a search updates the list, and nothing else', async () => {
    const [list, view] = await catalog([{ id: '1', name: 'Kettle', price: 40 }, { id: '2', name: 'Teapot', price: 25 }, { id: '3', name: 'Lamp', price: 60 }])
    const r = render(() => (provide(LoadCache, createCache()), provide(view.View, view.viewStore()), component(list.default, {})))
    await settle()
    const u = r.input('input.search', 'te')
    probe('search', u)
    // (a window of both axes, rows of two in the grid view: [Kettle, Teapot], [Lamp] become [Teapot].
    // The list's size; the first row's first product shows Teapot — its link and price, its set size —
    // and its second cell empties; the second row hides, its product's set size changes)
    const first = '.products .row:nth-of-type(1)'
    expect(u).toUpdate(['.products', `${first} .cell:nth-of-type(1) .product`, `${first} .cell:nth-of-type(1) .product > a`, `${first} .cell:nth-of-type(1) .product > .price`, `${first} .cell:nth-of-type(2)`, '.products .row:nth-of-type(2)', '.products .row:nth-of-type(2) .product'])
    // (the rows shown: the window's recycled rows stay, hidden, when the list shrinks)
    expect(r.all('.products .row').filter((row) => row.style.display !== 'none').flatMap((row) => [...row.querySelectorAll('.product a')].map((a) => a.textContent))).toEqual(['Teapot'])
  })
  it('the view toggle updates the list’s class, the second column and the button, not the rows', async () => {
    const [list, view] = await catalog([{ id: '1', name: 'Kettle', price: 40 }])
    const r = render(() => (provide(LoadCache, createCache()), provide(view.View, view.viewStore()), component(list.default, {})))
    await settle()
    const u = r.click('button.toggle')
    probe('toggle', u)
    // (the list's class and size, the grid's second column hidden, and the button: not the rows, and
    // not Kettle's cell or product)
    expect(u).toUpdate(['.products', '.products .cell:nth-of-type(2)', 'button.toggle'])
  })
  it('the cart: removing a line updates the lines and the total; the count elsewhere follows the store', async () => {
    const [cart, store] = await loadAll([src('pages/cart.tsx'), src('stores/cart.js')], root)
    store.cart.add({ id: '1', name: 'Kettle', price: 40 }, 2)
    store.cart.add({ id: '2', name: 'Teapot', price: 25 })
    const r = render(cart.default)
    const u = r.click('.lines li:last-child .remove')
    probe('remove', u)
    expect(u).toUpdate(['ul.lines', '.total'])
    expect(r.q('.total').textContent).toContain('80')
  })
  it('adding to the cart from outside the page: the page shows only the lines and total it reads', async () => {
    const [cart, store] = await loadAll([src('pages/cart.tsx'), src('stores/cart.js')], root)
    store.cart.add({ id: '1', name: 'Kettle', price: 40 })
    const r = render(cart.default)
    const u = r.act(() => store.cart.add({ id: '1', name: 'Kettle', price: 40 }))
    probe('add', u)
    expect(u).toUpdate(['ul.lines li', '.total'])
  })
})
