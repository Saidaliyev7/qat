// One server-rendered page: the date picker is rendered by Vue's own SSR on the server, and renders
// again as an island when the page resumes (Phase 10 B1).
import { page, router } from '@qatjs/router'

export default router({
  '/': page('./app.qx', { mode: 'server' }),
})
