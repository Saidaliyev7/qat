import { layout, page, router } from '@qatjs/router'

export default router({
  '/': layout('./shell.qx', {
    '/': page('./pages/catalog.qx', { mode: 'static' }),
    '/item/:id': page('./pages/item.qx'),
    '/order': page('./pages/order.qx', { mode: 'static' }),
    '*': page('./pages/missing.qx'),
  }),
})
