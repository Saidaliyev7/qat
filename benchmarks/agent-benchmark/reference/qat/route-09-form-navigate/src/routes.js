import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/todos/new': page('./pages/new.qx'),
  '/todos/:id': page('./pages/todo.qx', { load: ({ params, signal }) => fetch(`/api/todos/${params.id}`, { signal }).then((r) => r.json()) }),
  '*': page('./pages/404.qx'),
})
