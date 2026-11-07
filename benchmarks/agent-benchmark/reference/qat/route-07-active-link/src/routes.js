import { layout, page, router } from '@qatjs/router'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    '/about': page('./pages/about.qx'),
    '/team': page('./pages/team.qx'),
    '/team/:name': page('./pages/member.qx'),
  }),
  '*': page('./pages/404.qx'),
})
