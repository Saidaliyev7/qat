// The route table: the shell's own pages (rendered on the server by default — QAT_MODE picks
// another for the tests) and the remotes. The vault's notes are an app of their own, on their own
// origin (examples/vault-notes): a remote's code never runs in the page that decrypts them.
import { guard, layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'
import { can } from '@qatjs/policy'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/dashboard.qx'),
    '/orders': guard(() => can('orders.read'), page('./pages/orders.qx'), { redirect: '/' }),
    '/log': guard(() => can('log.read'), page('./pages/log.qx', { mode: 'client' }), { redirect: '/' }),
    '/widgets': page('./pages/widgets.qx', { mode: 'client' }),
    '/pay/**': remote('payments', './routes'),
  }),
  '*': page('./pages/404.qx'),
})
