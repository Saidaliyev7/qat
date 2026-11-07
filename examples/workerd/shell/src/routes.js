// Every route is rendered on the worker. account's routes mount twice: as a fragment (the worker
// asks account's own server for the HTML, within 1 s, else the browser renders it) and by import
// (account's server entry would be loaded from a string, which Workers refuse: the edge build
// mounts it without `ssr`, and the browser renders it; QX-EDGE-NO-EVAL).
import { layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'

export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx', { mode: 'server' }),
    '/account/**': remote('account', './routes', { ssr: 'fragment', timeout: 1000 }),
    '/imported/**': remote('account', './routes', { ssr: 'import', timeout: 1000 }),
  }),
})
