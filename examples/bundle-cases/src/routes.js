// `audience` (Phase 7b): `qat compress --audience officer` builds dist/officer/ without /admin;
// `--audience admin` has every route. A route without it is in every build.
import { layout, page, router } from '@qat/router'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    '/about': page('./pages/about.qx'),
    '/reports': page('./pages/reports.qx', { audience: ['officer', 'admin'] }),
    '/admin': page('./pages/admin.qx', { audience: ['admin'] }),
  }),
  '*': page('./pages/404.qx'),
})
