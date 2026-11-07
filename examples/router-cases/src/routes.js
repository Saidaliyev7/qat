import { guard, page, redirect, router } from '@qatjs/router'

/** a route load that counts its calls (globalThis.__loads) and takes 50 ms */
const heavy = (kind, id) => {
  ;(globalThis.__loads ??= []).push(kind + ' ' + id)
  return new Promise((r) => setTimeout(() => r({ kind, id, rows: 3000 }), 50))
}

export default router({
  '/': page('./pages/home.qx'),
  '/long': page('./pages/long.qx'),
  // a guard that rejects, and a load that rejects before the page module arrives
  '/guarded': guard(() => Promise.reject(new Error('guard failed')), page('./pages/home.qx')),
  '/broken': page('./pages/home.qx', { load: () => Promise.reject(new Error('load failed')) }),
  '/moved': page('./pages/home.qx', { load: () => { throw redirect('/long') } }),
  // speculative navigation: the same page, built ahead on hover or viewport entry (fast) or not (slow)
  '/hub': page('./pages/hub.qx'),
  '/fast/:id': page('./pages/heavy.qx', { load: ({ params }) => heavy('fast', params.id), speculate: true }),
  '/slow/:id': page('./pages/heavy.qx', { load: ({ params }) => heavy('slow', params.id) }),
  '*': page('./pages/home.qx'),
})
