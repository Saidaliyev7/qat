// docs/testing.md:256-269, verbatim but for the import paths
import { expect, it } from 'vitest'
import { explore } from 'qat/test/explore'
import routes from '../../../../../../examples/shop/src/routes.js'
import { api } from '../../../../../../examples/shop/src/contract/index.ts'
import Checkout from '../../../../../../examples/shop/src/pages/checkout.qx'

it('no order of events breaks the checkout’s rules', async () => {
  const r = await explore(Checkout, { mock: { api, routes }, only: { api: ['orders.create'], routes: ['navigate'] }, walk: 500 })
  expect(r.rules.map((x) => x.message)).toEqual(['one order at a time', 'submitting only while an order is being placed', 'the cart is empty once the order is placed'])
  expect(r.findings).toEqual([])
}, 60000)
