import { layout, page, router } from '@qatjs/router'
import { fetchTask } from './lib/tasks.js'

export default router({
  '/': layout('./layouts/app.qx', {
    '/': page('./pages/home.qx'),
    '/new': page('./pages/new.qx'),
    '/task/:id': page('./pages/task.qx', { load: ({ params }) => fetchTask(params.id), catch: './pages/missing.qx' }),
    '/v1.0/about': page('./pages/about.qx'),
  }, { load: () => ({ app: 'Tasks' }) }),
  '*': page('./pages/404.qx'),
})
