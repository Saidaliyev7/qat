import { layout, page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/settings': layout('./layouts/settings.qx', {
    '/profile': page('./pages/settings/profile.qx'),
    '/account': page('./pages/settings/account.qx'),
  }),
  '*': page('./pages/404.qx'),
})
