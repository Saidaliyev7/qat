// The route table (main spec §7). Page and layout files are split points; `to` (typed links) and
// routes.d.ts are generated from this table by @qatjs/compiler.
import { guard, layout, notFound, page, redirect, router } from '@qatjs/router'
import { can } from '@qatjs/policy'
import { api } from './api.js'
import { cart } from './stores/cart.js'
import './session.js'

export default router(
  {
    '/': layout('./layouts/shell.qx', {
      '/': page('./pages/home.qx', { load: ({ signal }) => api.featured(signal) }),
      '/products': layout(
        './layouts/catalog.qx',
        {
          // (its own load, a page at a time: @qatjs/load/pages)
          '/': page('./pages/products/list.qx'),
          '/:id': page('./pages/products/detail.qx', {
            // runs in parallel with the layout's load; parent() joins it for the category
            load: async ({ params, signal, parent }) => {
              const [product, cats] = await Promise.all([api.product(params.id, signal), parent()])
              if (!product) throw notFound()
              return { product, category: cats.find((c) => c.id === product.category) }
            },
            keep: { max: 2 },
            catch: './pages/product-error.qx',
          }),
        },
        { load: ({ signal }) => api.categories(signal) },
      ),
      '/sale': page('./pages/home.qx', {
        load: () => {
          throw redirect('/products')
        },
      }),
      '/cart': page('./pages/cart.tsx'),
      '/checkout': guard(() => can('orders.place') && cart.count() > 0, page('./pages/checkout.qx'), { redirect: '/cart' }),
      // (admins only: policy.json's roles)
      '/reports': guard(() => can('reports.view'), page('./pages/reports.qx', { mode: 'client' }), { redirect: '/' }),
      // (it reads the order from sessionStorage: the browser's)
      '/done': page('./pages/done.qx', { mode: 'client' }),
      // (an offline form is the browser's: IndexedDB, the online event — this route stays client-rendered)
      '/contact': page('./pages/contact.qx', { mode: 'client' }),
    }, { catch: './pages/error.qx' }),
    '*': page('./pages/404.qx'),
  },
)
