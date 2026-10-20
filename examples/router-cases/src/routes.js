import { guard, page, redirect, router } from '@qat/router'

export default router({
  '/': page('./pages/home.qx'),
  '/long': page('./pages/long.qx'),
  // a guard that rejects, and a load that rejects before the page module arrives
  '/guarded': guard(() => Promise.reject(new Error('guard failed')), page('./pages/home.qx')),
  '/broken': page('./pages/home.qx', { load: () => Promise.reject(new Error('load failed')) }),
  '/moved': page('./pages/home.qx', { load: () => { throw redirect('/long') } }),
  '*': page('./pages/home.qx'),
})
