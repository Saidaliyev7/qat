import { page, router } from '@qat/router'

export default router({
  '/': page('./pages/home.qx'),
  '/users/:id': page('./pages/user.qx', { load: ({ params, signal }) => fetch(`/api/users/${params.id}`, { signal }).then((r) => r.json()) }),
  '*': page('./pages/404.qx'),
})
