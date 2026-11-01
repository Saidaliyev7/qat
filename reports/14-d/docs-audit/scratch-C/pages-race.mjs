// docs/load.md:162 "A new key (or reload()) starts the list again" — with a later page in flight?
import { lib, tick } from './harness.mjs'
const { root, signal } = await lib('qat')
const { pages } = await lib('@qat/load/pages')
const q = signal('a')
const seen = []
let orders
root(() => {
  orders = pages(() => ['orders', q()], async (cursor, ctx) => {
    const k = q(); seen.push([k, cursor ?? "first", !!ctx.signal])
    await tick(cursor ? 30 : 5)
    return { items: [`${k}-${cursor ?? 0}`], next: (cursor ?? 0) + 1 }
  })
})
await tick(10)
console.log('first page:', [...orders.items])
const p = orders.next() // page 2 of key 'a', 30 ms
await tick(1)
q.set('b') // a new key: the list starts again
await tick(10)
console.log('after new key:', [...orders.items])
await p
await tick(1)
console.log('after the old key’s page 2 lands:', [...orders.items], '| fetch calls [key, cursor, had signal]:', JSON.stringify(seen))
