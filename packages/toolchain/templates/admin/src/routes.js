// The route table. Each page is rendered on the server per request (the orders as they are now,
// filtered by the URL's ?q= and ?status=, so a shared link shows the same list); in the browser only
// its interactive components resume ('island': the avatars and the timeline stay HTML). `to` (typed
// links) and routes.d.ts are generated from this table.
import { page, redirect, router } from '@qatjs/router'
import { orders } from './data.js'

export default router({
  '/': page('./pages/orders.qx', { mode: 'island', load: () => Promise.reject(redirect('/orders')) }),
  '/orders': page('./pages/orders.qx', { mode: 'island', load: () => orders() }),
  '*': page('./pages/404.qx', { mode: 'island' }),
})
