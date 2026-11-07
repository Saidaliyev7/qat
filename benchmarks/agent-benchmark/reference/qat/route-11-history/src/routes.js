import { notFound, page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/guide/:n': page('./pages/step.qx', {
    load: ({ params }) => {
      if (!['1', '2', '3'].includes(params.n)) throw notFound()
      return Number(params.n)
    },
  }),
  '*': page('./pages/404.qx'),
})
