// Kassa: the orders page, rendered on the server (each request: the orders as they are now, filtered
// by the URL's ?q= and ?status=, so a shared link shows the same list), then resumed in the browser.
import { page, redirect, router } from '@qatjs/router'
import { orders } from './data.js'

export default router({
  '/': page('./pages/orders.qx', { mode: 'server', load: () => Promise.reject(redirect('/orders')) }),
  '/orders': page('./pages/orders.qx', { mode: 'server', load: () => orders() }),
  '*': page('./pages/404.qx', { mode: 'server' }),
})
