import { layout, page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/shop': layout('./layouts/shop.qx', {
    '/': page('./pages/shop/index.qx'),
    '/:cat': page('./pages/shop/category.qx'),
    '/:cat/:item': page('./pages/shop/item.qx'),
  }),
  '*': page('./pages/404.qx'),
})
