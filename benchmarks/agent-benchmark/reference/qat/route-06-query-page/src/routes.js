import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/products': page('./pages/products.qx'),
  '*': page('./pages/404.qx'),
})
