import { layout, page, router } from '@qatjs/router'

export default router({
  '/': layout('./shell.qx', {
    '/': page('./pages/catalog.qx'),
    '/item/:id': page('./pages/item.qx'),
    '/order': page('./pages/order.qx'),
    '*': page('./pages/missing.qx'),
  }),
})
