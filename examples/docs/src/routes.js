// The site's routes: one per docs page (README at /, every other docs/<slug>.md at /<slug>), the
// two playgrounds, the benchmark pages and 404. The site layout holds the header and the sidebar;
// the docs layout inside it holds the table of contents and the previous/next links. Every page is
// 'static': `qat compress --static` renders it at build (each docs page through `paths`), and the
// browser resumes it.
import { layout, notFound, page, redirect, router } from '@qat/router'
import { doc, pages } from '~docs'

/** a docs page's content (its own chunk), or the 404 page */
const read = async (slug) => {
  const d = slug === 'README' ? null : await doc(slug)
  if (d) return d
  // (the router attaches its handler to the loads once the route's modules are in: a load that
  // rejects before that is reported as an unhandled rejection, so wait for them — they are cached)
  await Promise.all([import('./layouts/site.qx'), import('./layouts/doc.qx'), import('./pages/doc.qx')])
  throw slug === 'README' ? redirect('/') : notFound()
}

export default router({
  '/': layout(
    './layouts/site.qx',
    {
      '/play': page('./pages/play.qx', { mode: 'static' }),
      '/play/migrate': page('./pages/migrate.qx', { mode: 'static' }),
      '/benchmark': page('./pages/benchmark.qx', { mode: 'static' }),
      '/agents': page('./pages/agents.qx', { mode: 'static' }),
      '/': layout('./layouts/doc.qx', {
        '/': page('./pages/doc.qx', { mode: 'static', load: () => doc('README') }),
        '/:slug': page('./pages/doc.qx', { mode: 'static', load: ({ params }) => read(params.slug), paths: () => pages.filter((p) => p.slug !== 'README').map((p) => ({ slug: p.slug })) }),
      }),
    },
    { catch: './pages/error.qx' },
  ),
  '*': page('./pages/404.qx', { mode: 'static' }),
})
