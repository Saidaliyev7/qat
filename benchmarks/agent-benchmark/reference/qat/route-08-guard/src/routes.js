import { guard, page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/login': page('./pages/login.qx'),
  '/dashboard': guard(() => localStorage.getItem('loggedIn') === '1', page('./pages/dashboard.qx'), { redirect: '/login' }),
  '*': page('./pages/404.qx'),
})
