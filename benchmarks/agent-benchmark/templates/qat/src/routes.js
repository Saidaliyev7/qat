// The route table: each page file is a split point. `to` (typed links) is generated from it.
import { page, router } from '@qatjs/router'

export default router({
  '/': page('./pages/home.qx'),
  '*': page('./pages/404.qx'),
})
