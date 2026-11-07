import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/products/:id': page('./pages/product.qx'),
})
