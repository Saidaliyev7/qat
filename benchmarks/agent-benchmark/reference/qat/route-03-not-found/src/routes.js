import { notFound, page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/todos/:id': page('./pages/todo.qx', {
    load: async ({ params, signal }) => {
      const res = await fetch(`/api/todos/${params.id}`, { signal })
      if (res.status === 404) throw notFound()
      return res.json()
    },
  }),
  '*': page('./pages/404.qx'),
})
