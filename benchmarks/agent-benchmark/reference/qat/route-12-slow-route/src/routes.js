import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  // defer: the page renders at once with `data` = { loading: true }, then { value } or { error }
  '/report': page('./pages/report.qx', { load: ({ signal }) => fetch('/api/slow', { signal }).then((r) => r.json()), defer: true }),
  '*': page('./pages/404.qx'),
})
