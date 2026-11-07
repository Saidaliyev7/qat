// One server-rendered page: the Angular component's host is in the server's HTML (its role and
// label; busy), and Angular renders it in the browser as a client island when the page resumes
// (Angular's own server rendering of it is a carry-over: Phase 10 B1, D268).
import { page, router } from '@qatjs/router'

export default router({
  '/': page('./app.qx', { mode: 'server' }),
})
