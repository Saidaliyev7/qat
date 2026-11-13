// The shop's routes: a frame around every page; the account's pages behind a sign-in.
import { guard, layout, page, router } from '@qatjs/router'
import { api } from './lib/api.ts'

/** is someone signed in? (read where the session is kept: a guard runs outside the frame that holds its store) */
const signedIn = () => {
  try {
    return !!JSON.parse(localStorage.getItem('qat:market-session') ?? 'null')?.user
  } catch {
    return false
  }
}

export default router({
  '/': layout('./layouts/app.qx', {
    '/': page('./pages/home.qx', { mode: 'server' }),
    '/catalog': page('./pages/catalog.qx', { mode: 'server' }),
    '/product/:id': page('./pages/product.qx', { load: ({ params, signal }) => api.product(params.id, signal), catch: './pages/missing.qx', keep: true, mode: 'server' }),
    '/cart': page('./pages/cart.qx'),
    '/wishlist': page('./pages/wishlist.qx'),
    '/login': page('./pages/login.qx'),
    '/checkout': guard(signedIn, page('./pages/checkout.qx'), { redirect: '/login?next=/checkout' }),
    '/orders': guard(signedIn, page('./pages/orders.qx'), { redirect: '/login?next=/orders' }),
    '/orders/:id': guard(signedIn, page('./pages/order.qx'), { redirect: '/login?next=/orders' }),
    '/account': guard(signedIn, page('./pages/account.qx'), { redirect: '/login?next=/account' }),
    '*': page('./pages/404.qx'),
  }),
})
