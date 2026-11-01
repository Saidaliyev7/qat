import { router, page, layout, guard, redirect, notFound } from '@qat/router'
import { api } from './api.js'
import { session } from './session.js'
export default router({
  '/': page('./pages/home.qx'),
  '/users': layout('./layouts/users.qx', {
    '/': page('./pages/users/list.qx', { load: ({ signal }) => api.users(signal) }),
    '/:id': page('./pages/users/detail.qx', {
      load: async ({ params, signal }) => { const user = await api.user(params.id, signal); if (!user) throw notFound(); return user },
      keep: { max: 5 },
      catch: './pages/users/error.qx',
    }),
  }, { load: ({ signal }) => api.teams(signal) }),
  '/old': page('./pages/home.qx', { load: () => { throw redirect('/') } }),
  '/admin/**': guard(() => session.admin(), page('./pages/admin.qx'), { redirect: '/' }),
  '*': page('./pages/404.qx'),
})
