// The route table: each page file is a split point. `to` (typed links) is generated from it.
import { page, layout, router } from '@qat/router'
import { api } from './api.js'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    '/about': page('./pages/about.qx', { load: ({ signal }) => api.stats(signal) }),
  }),
  '*': page('./pages/404.qx'),
})
