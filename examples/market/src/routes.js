// The shop's routes: a frame around every page; the account's pages behind a sign-in.
import { guard, layout, page, router } from '@qatjs/router'
import { api } from './lib/api.ts'

/**
 * Is someone signed in? A guard runs outside the frame that holds the session's store, and on the
 * server too: it reads the cookie the frame keeps beside the session — the browser's, or the
 * request's.
 */
const signedIn = ({ request }) => /(^|; )market-in=1/.test(typeof document !== 'undefined' ? document.cookie : (request?.headers.get('cookie') ?? ''))

export default router({
  '/': layout('./layouts/app.qx', {
    '/': page('./pages/home.qx', { mode: 'server' }),
    '/catalog': page('./pages/catalog.qx', { mode: 'server' }),
    '/product/:id': page('./pages/product.qx', { load: ({ params, signal }) => api.product(params.id, signal), catch: './pages/missing.qx', keep: true, mode: 'server' }),
    '/cart': page('./pages/cart.qx', { mode: 'server' }),
    '/wishlist': page('./pages/wishlist.qx', { mode: 'server' }),
    '/login': page('./pages/login.qx', { mode: 'server' }),
    '/checkout': guard(signedIn, page('./pages/checkout.qx', { mode: 'server' }), { redirect: '/login?next=/checkout' }),
    '/orders': guard(signedIn, page('./pages/orders.qx', { mode: 'server' }), { redirect: '/login?next=/orders' }),
    '/orders/:id': guard(signedIn, page('./pages/order.qx', { mode: 'server' }), { redirect: '/login?next=/orders' }),
    '/account': guard(signedIn, page('./pages/account.qx', { mode: 'server' }), { redirect: '/login?next=/account' }),
    '*': page('./pages/404.qx'),
  }),
})
