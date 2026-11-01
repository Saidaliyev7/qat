// docs/load.md examples run: user.qx (refetch on prop change, abort), orders.qx (reload), pending(), mutate rollback
import { qx, tick, lib } from './harness.mjs'
const { render, signal } = await lib('qat')
const { invalidate, prefetch } = await lib('@qat/load')

const reqs = []
globalThis.fetch = (url, init) => {
  const r = { url, aborted: false }
  reqs.push(r)
  init?.signal?.addEventListener('abort', () => (r.aborted = true))
  return new Promise((ok) => setTimeout(() => ok({ json: async () => (url.includes('orders') ? [1, 2] : { name: 'U' + url.split('/').pop() }) }), 5))
}
const m = await qx({
  'user.qx': `export default function User({ id }) {
  let user = load(({ signal }) => fetch(\`/api/users/\${id}\`, { signal }).then((r) => r.json()))
  return (
    <section>
      {if (user.loading)}<p>Loading…</p>
      {else if (user.error)}<p>Could not load: {String(user.error)}</p>
      {else}<h1>{user.data.name}</h1>
      {/if}
    </section>
  )
}`,
  'orders.qx': `export default function Orders() {
  let orders = load(() => fetch('/api/orders').then((r) => r.json()))
  return (
    <section>
      <button on:click={() => orders.reload()} disabled={orders.loading}>Refresh</button>
      <button on:click={() => orders.reload({ clear: true })}>Start over</button>
      {if (orders.loading)}<p>Refreshing…</p>{/if}
      <p>{orders.data?.length ?? 0} orders</p>
    </section>
  )
}`,
  'dashboard.qx': `import { pending } from '@qat/load'
const api = { stats: () => new Promise((r) => setTimeout(() => r({ users: 7 }), 5)), feed: () => new Promise((r) => setTimeout(() => r([]), 15)) }
export default function Dashboard() {
  const busy = pending() // before the loads below it
  let stats = load(() => api.stats())
  let feed = load(() => api.feed())
  return <main>{if (busy)}<div class="spinner" />{/if}<p>{stats.data?.users} users</p></main>
}`,
  'reviews.qx': `export const api = { reviews: async () => [{ text: 'a' }], addReview: () => Promise.reject(new Error('no')) }
export default function Reviews({ id }) {
  let reviews = load(() => api.reviews(id), { key: ['reviews', id] })
  const post = (text) => reviews.mutate((list) => [...(list ?? []), { text }], api.addReview(id, text)).catch(() => {})
  return <button on:click={() => post('Great')}>Post a review ({reviews.data?.length ?? 0})</button>
}`,
})
const el = document.createElement('div')
document.body.append(el)
const id = signal(1)
render(() => m['user.qx'].default({ get id() { return id() } }), el)
console.log('user t0:', el.textContent)
await tick(10)
console.log('user t1:', el.textContent)
id.set(2)
id.set(3)
await tick(1)
console.log('user after id→3 (immediate):', el.textContent, '| requests', reqs.map((r) => r.url + (r.aborted ? ' (aborted)' : '')).join(', '))
await tick(10)
console.log('user after id→3 settled:', el.textContent)

const o = document.createElement('div')
document.body.append(o)
render(() => m['orders.qx'].default({}), o)
await tick(10)
console.log('orders:', o.textContent)
o.querySelector('button').click()
await tick(0)
console.log('orders during reload:', o.textContent, 'disabled=', o.querySelector('button').disabled)
await tick(10)
o.querySelectorAll('button')[1].click()
await tick(0)
console.log('orders during clear reload:', o.textContent)
await tick(10)

const d = document.createElement('div')
render(() => m['dashboard.qx'].default({}), d)
console.log('dashboard t0 spinner:', !!d.querySelector('.spinner'))
await tick(8)
console.log('dashboard t8 spinner (feed still loading):', !!d.querySelector('.spinner'), d.textContent)
await tick(15)
console.log('dashboard t23 spinner:', !!d.querySelector('.spinner'))

const r = document.createElement('div'); document.body.append(r)
render(() => m['reviews.qx'].default({ id: 3 }), r)
await tick(1)
console.log('reviews:', r.textContent)
r.querySelector('button').click()
console.log('reviews optimistic:', r.textContent)
await tick(1)
console.log('reviews rolled back:', r.textContent)

// prefetch + invalidate from plain code
let n = 0
const v = await prefetch(['reviews', '3'], async () => (++n, ['x']))
console.log('prefetch resolved', v, 'calls', n)
invalidate(['reviews', '3'])
console.log('invalidate with no live load: calls', n)
