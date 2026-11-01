// docs/testing.md's tests, verbatim but for the import paths (they point into examples/shop/src)
import { expect, it } from 'vitest'
import { render, golden } from 'qat/test'
import Likes from '../../../../../../examples/shop/src/components/likes.qx'
import { cart } from '../../../../../../examples/shop/src/stores/cart.js'
import Cart from '../../../../../../examples/shop/src/pages/cart.tsx'
import '../../../../../../examples/shop/src/routes.js'
import { api } from '../../../../../../examples/shop/src/contract/index.ts'
import Checkout from '../../../../../../examples/shop/src/pages/checkout.qx'
import { SearchField } from '../../../../../../examples/shop/src/ui/input/input.qx'

it('a like updates its count, and runs the effect that reads it', () => {
  const r = render(Likes)
  const u = r.click('.likes button')
  expect(u).toUpdate(['.likes .count'])
  expect(u).toRunEffects(1)
})

it('removing a line updates the lines and the total, nothing else', () => {
  cart.add({ id: '1', name: 'Kettle', price: 40 }, 2)
  cart.add({ id: '2', name: 'Teapot', price: 25 })
  const r = render(Cart)
  expect(r.click('.lines li:last-child .remove')).toUpdate(['ul.lines', '.total'])
  expect(r.q('.total').textContent).toContain('80')
})

it('the order waits for the API, the button disabled meanwhile', async () => {
  const r = render(Checkout, {}, { mock: { api } })
  r.input('input[name="email"]', 'ada@example.com')
  r.input('input[name="name"]', 'Ada')
  r.input('input[name="zip"]', '12345')
  r.submit('form.checkout')
  expect(r.pending()).toEqual(['api.orders.create'])
  expect(r.q('button.btn').hasAttribute('disabled')).toBe(true)
  // (testing.md:114) the sequence v1
  const s = r.sequence()
  expect(s.version ?? s.v ?? s.$schema).toBeTruthy()
})

it('every state of the search field', async () => {
  const g = await golden(SearchField, { props: { label: 'Search' } })
  expect(g.dimensions).toEqual(['prop:size', 'prop:disabled'])
  expect(g.count).toBe(12)
})
