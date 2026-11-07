// The route table. The catalog is rendered on the server per request and only its interactive parts
// resume in the browser ('island'); the cart, the checkout and the thank-you page are the browser's
// (they read localStorage and sessionStorage). Each page() is its own chunk; `to` (typed links) and
// routes.d.ts are generated from this table.
import { layout, notFound, page, router } from '@qatjs/router'
import { api } from './data.js'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx', { mode: 'island', load: () => api.featured() }),
    '/products': page('./pages/products.qx', { mode: 'island', load: () => api.products() }),
    '/products/:id': page('./pages/product.qx', {
      mode: 'island',
      load: async ({ params }) => (await api.product(params.id)) ?? Promise.reject(notFound()),
    }),
    '/cart': page('./pages/cart.qx'),
    '/checkout': page('./pages/checkout.qx'),
    '/done': page('./pages/done.qx'),
    '*': page('./pages/404.qx', { mode: 'island' }),
  }),
})
