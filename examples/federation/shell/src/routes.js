import { layout, page, router } from '@qat/router'
import { remote } from '@qat/federate'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    // Qat remotes: their route tables mount below these prefixes, fetched on the first visit
    '/pay/**': remote('payments', './routes'),
    '/account/**': remote('account', './routes'),
  }),
})
