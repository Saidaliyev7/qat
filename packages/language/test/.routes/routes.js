import { router, page } from '@qat/router'
export default router({
  '/': page('./pages/home.qx'),
  '/users/:id': page('./pages/users/detail.qx'),
})
