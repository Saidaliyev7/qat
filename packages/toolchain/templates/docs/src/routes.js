// The routes: the first content page at /, every other at /<its name> (content/02-writing.md is
// /writing), and 404. Every page is 'static': `qatjs compress --static` renders it to HTML at build
// (the content pages through `paths`), and the browser resumes it in place — no second render.
import { layout, notFound, page, router } from '@qatjs/router'
import { page as read, pages } from '~content'

/** a content page's data, or the 404 page */
const content = async (slug) => {
  const p = await read(slug)
  if (p) return p
  // (the router attaches its handler to a load once the route's modules are in: wait for them, so a
  // missing page is a 404 and not an unhandled rejection — they are cached)
  await Promise.all([import('./layouts/site.qx'), import('./pages/doc.qx')])
  throw notFound()
}

export default router({
  '/': layout('./layouts/site.qx', {
    '/': page('./pages/doc.qx', { mode: 'static', load: () => content('') }),
    '/:slug': page('./pages/doc.qx', { mode: 'static', load: ({ params }) => content(params.slug), paths: () => pages.filter((p) => p.slug).map((p) => ({ slug: p.slug })) }),
  }),
  '*': page('./pages/404.qx', { mode: 'static' }),
})
