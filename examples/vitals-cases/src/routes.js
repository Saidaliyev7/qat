import { page, router } from '@qat/router'

export default router({
  '/': page('./pages/home.qx'),
  '/products/:id': page('./pages/product.qx'),
})
