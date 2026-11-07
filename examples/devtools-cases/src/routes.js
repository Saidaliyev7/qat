import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/leak': page('./pages/leak.qx'),
  '/clean': page('./pages/clean.qx'),
  '/signup': page('./pages/signup.qx'),
})
