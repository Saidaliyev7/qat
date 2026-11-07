import { page } from '@qatjs/router'

export default {
  '/': page('./profile.qx'),
  // (its data takes 3 s on the server: longer than a shell waits for a fragment, so that shell's
  // browser renders this page itself)
  '/slow': page('./slow.qx', { load: () => new Promise((ok) => setTimeout(() => ok({ note: 'Statements are ready' }), typeof window === 'undefined' ? 3000 : 0)) }),
}
