import { layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'),
    // Vue and Angular remotes qat builds, their runtimes shared (B3)
    '/bridged': page('./pages/bridged.qx'),
    // Qat remotes: their route tables mount below these prefixes, fetched on the first visit
    '/pay/**': remote('payments', './routes'),
    '/account/**': remote('account', './routes'),
  }),
  // server-rendered (additions §6.2.0): the shell's server renders payments in its own pass (it
  // imports the remote's server entry) and asks account's own server for its HTML (a fragment,
  // within 1 s, else the browser renders it); `/ssr/me` mounts account without `ssr`, so the
  // browser alone renders it. The page resumes either way.
  '/ssr': layout('./layouts/ssr.qx', {
    '/': page('./pages/ssr-home.qx', { mode: 'server' }),
    '/pay/**': remote('payments', './routes', { ssr: 'import' }),
    '/account/**': remote('account', './routes', { ssr: 'fragment', timeout: 1000 }),
    '/me/**': remote('account', './routes'),
  }),
})
