import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/users': page('./pages/users/list.qx'),
  '/users/:id': page('./pages/users/detail.qx', { load: ({ params }) => fetch(`/api/users/${params.id}`).then((r) => (r.ok ? r.json() : null)) }),
  '*': page('./pages/404.qx'),
})
