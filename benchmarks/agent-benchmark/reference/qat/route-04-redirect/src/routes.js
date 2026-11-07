import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '/new': page('./pages/new.qx'),
  // (the documented `page(…, { load: () => { throw redirect('/new') } })` replaces the entry *before*
  // /old when /old is reached by a link, so Back skips Home: a router bug, reported with this task)
  '/old': page('./pages/old.qx'),
  '*': page('./pages/404.qx'),
})
