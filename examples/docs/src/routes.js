// The site's routes: the landing page at /, one route per docs page (README at /docs, every other
// docs/<slug>.md at /<slug>), qat/ui's pages (/ui, and /ui/<folder>: the folder's live example in
// the qat/ui layout, which shows its props, events and keys), the two playgrounds, the benchmark
// pages and 404. The site layout holds the top bar and the sidebar; the docs layout inside it
// (keyed '': it adds no path) holds the table of contents and the previous/next links. Every page
// is 'static': `qatjs compress --static` renders it at build (each docs page through `paths`), and
// the browser resumes it.
import { layout, notFound, page, redirect, router } from '@qatjs/router'
import { doc, pages } from '~docs'
import { archived, paths as versioned } from '~docs/archive'

/** a docs page's content (its own chunk), or the 404 page */
const read = async (slug) => {
  const d = slug === 'README' ? null : await doc(slug)
  if (d) return d
  // (the router attaches its handler to the loads once the route's modules are in: a load that
  // rejects before that is reported as an unhandled rejection, so wait for them — they are cached)
  await Promise.all([import('./layouts/site.qx'), import('./layouts/doc.qx'), import('./pages/doc.qx')])
  throw slug === 'README' ? redirect('/docs') : notFound()
}
/** a qat/ui page's data (every slug here has one: test/ui-pages.test.js) */
const component = async (slug) => (await (await import('~docs/ui')).ui(slug)) ?? Promise.reject(notFound())

export default router({
  '/': layout(
    './layouts/site.qx',
    {
      '/': page('./pages/home.qx', { mode: 'static', load: () => import('~docs/home').then((m) => m.default) }),
      '/play': page('./pages/play.qx', { mode: 'static' }),
      '/play/migrate': page('./pages/migrate.qx', { mode: 'static' }),
      '/benchmark': page('./pages/benchmark.qx', { mode: 'static' }),
      '/agents': page('./pages/agents.qx', { mode: 'static' }),
      '/ui': page('./pages/ui.qx', { mode: 'static' }),
      '/ui/button': layout('./layouts/ui.qx', { '/': page('./ui-examples/button.qx', { mode: 'static' }) }, { load: () => component('button') }),
      '/ui/link': layout('./layouts/ui.qx', { '/': page('./ui-examples/link.qx', { mode: 'static' }) }, { load: () => component('link') }),
      '/ui/segmented': layout('./layouts/ui.qx', { '/': page('./ui-examples/segmented.qx', { mode: 'static' }) }, { load: () => component('segmented') }),
      '/ui/toggle': layout('./layouts/ui.qx', { '/': page('./ui-examples/toggle.qx', { mode: 'static' }) }, { load: () => component('toggle') }),
      '/ui/input': layout('./layouts/ui.qx', { '/': page('./ui-examples/input.qx', { mode: 'static' }) }, { load: () => component('input') }),
      '/ui/checkbox': layout('./layouts/ui.qx', { '/': page('./ui-examples/checkbox.qx', { mode: 'static' }) }, { load: () => component('checkbox') }),
      '/ui/form': layout('./layouts/ui.qx', { '/': page('./ui-examples/form.qx', { mode: 'static' }) }, { load: () => component('form') }),
      '/ui/select': layout('./layouts/ui.qx', { '/': page('./ui-examples/select.qx', { mode: 'static' }) }, { load: () => component('select') }),
      '/ui/combobox': layout('./layouts/ui.qx', { '/': page('./ui-examples/combobox.qx', { mode: 'static' }) }, { load: () => component('combobox') }),
      '/ui/listbox': layout('./layouts/ui.qx', { '/': page('./ui-examples/listbox.qx', { mode: 'static' }) }, { load: () => component('listbox') }),
      '/ui/menu': layout('./layouts/ui.qx', { '/': page('./ui-examples/menu.qx', { mode: 'static' }) }, { load: () => component('menu') }),
      '/ui/dialog': layout('./layouts/ui.qx', { '/': page('./ui-examples/dialog.qx', { mode: 'static' }) }, { load: () => component('dialog') }),
      '/ui/popover': layout('./layouts/ui.qx', { '/': page('./ui-examples/popover.qx', { mode: 'static' }) }, { load: () => component('popover') }),
      '/ui/tooltip': layout('./layouts/ui.qx', { '/': page('./ui-examples/tooltip.qx', { mode: 'static' }) }, { load: () => component('tooltip') }),
      '/ui/toast': layout('./layouts/ui.qx', { '/': page('./ui-examples/toast.qx', { mode: 'static' }) }, { load: () => component('toast') }),
      '/ui/command': layout('./layouts/ui.qx', { '/': page('./ui-examples/command.qx', { mode: 'static' }) }, { load: () => component('command') }),
      '/ui/tabs': layout('./layouts/ui.qx', { '/': page('./ui-examples/tabs.qx', { mode: 'static' }) }, { load: () => component('tabs') }),
      '/ui/breadcrumb': layout('./layouts/ui.qx', { '/': page('./ui-examples/breadcrumb.qx', { mode: 'static' }) }, { load: () => component('breadcrumb') }),
      '/ui/pagination': layout('./layouts/ui.qx', { '/': page('./ui-examples/pagination.qx', { mode: 'static' }) }, { load: () => component('pagination') }),
      '/ui/shell': layout('./layouts/ui.qx', { '/': page('./ui-examples/shell.qx', { mode: 'static' }) }, { load: () => component('shell') }),
      '/ui/stepper': layout('./layouts/ui.qx', { '/': page('./ui-examples/stepper.qx', { mode: 'static' }) }, { load: () => component('stepper') }),
      '/ui/table': layout('./layouts/ui.qx', { '/': page('./ui-examples/table.qx', { mode: 'static' }) }, { load: () => component('table') }),
      '/ui/grid': layout('./layouts/ui.qx', { '/': page('./ui-examples/grid.qx', { mode: 'static' }) }, { load: () => component('grid') }),
      '/ui/list': layout('./layouts/ui.qx', { '/': page('./ui-examples/list.qx', { mode: 'static' }) }, { load: () => component('list') }),
      '/ui/disclosure': layout('./layouts/ui.qx', { '/': page('./ui-examples/disclosure.qx', { mode: 'static' }) }, { load: () => component('disclosure') }),
      '/ui/calendar': layout('./layouts/ui.qx', { '/': page('./ui-examples/calendar.qx', { mode: 'static' }) }, { load: () => component('calendar') }),
      '/ui/date': layout('./layouts/ui.qx', { '/': page('./ui-examples/date.qx', { mode: 'static' }) }, { load: () => component('date') }),
      '/ui/week': layout('./layouts/ui.qx', { '/': page('./ui-examples/week.qx', { mode: 'static' }) }, { load: () => component('week') }),
      '/ui/vault': layout('./layouts/ui.qx', { '/': page('./ui-examples/vault.qx', { mode: 'static' }) }, { load: () => component('vault') }),
      '/ui/otp': layout('./layouts/ui.qx', { '/': page('./ui-examples/otp.qx', { mode: 'static' }) }, { load: () => component('otp') }),
      '/ui/chips': layout('./layouts/ui.qx', { '/': page('./ui-examples/chips.qx', { mode: 'static' }) }, { load: () => component('chips') }),
      '/ui/color': layout('./layouts/ui.qx', { '/': page('./ui-examples/color.qx', { mode: 'static' }) }, { load: () => component('color') }),
      '/ui/slider': layout('./layouts/ui.qx', { '/': page('./ui-examples/slider.qx', { mode: 'static' }) }, { load: () => component('slider') }),
      '/ui/upload': layout('./layouts/ui.qx', { '/': page('./ui-examples/upload.qx', { mode: 'static' }) }, { load: () => component('upload') }),
      '/ui/badge': layout('./layouts/ui.qx', { '/': page('./ui-examples/badge.qx', { mode: 'static' }) }, { load: () => component('badge') }),
      '/ui/avatar': layout('./layouts/ui.qx', { '/': page('./ui-examples/avatar.qx', { mode: 'static' }) }, { load: () => component('avatar') }),
      '/ui/progress': layout('./layouts/ui.qx', { '/': page('./ui-examples/progress.qx', { mode: 'static' }) }, { load: () => component('progress') }),
      '/ui/skeleton': layout('./layouts/ui.qx', { '/': page('./ui-examples/skeleton.qx', { mode: 'static' }) }, { load: () => component('skeleton') }),
      '/ui/card': layout('./layouts/ui.qx', { '/': page('./ui-examples/card.qx', { mode: 'static' }) }, { load: () => component('card') }),
      '/ui/kpi': layout('./layouts/ui.qx', { '/': page('./ui-examples/kpi.qx', { mode: 'static' }) }, { load: () => component('kpi') }),
      '/ui/timeline': layout('./layouts/ui.qx', { '/': page('./ui-examples/timeline.qx', { mode: 'static' }) }, { load: () => component('timeline') }),
      '/ui/empty': layout('./layouts/ui.qx', { '/': page('./ui-examples/empty.qx', { mode: 'static' }) }, { load: () => component('empty') }),
      '/ui/banner': layout('./layouts/ui.qx', { '/': page('./ui-examples/banner.qx', { mode: 'static' }) }, { load: () => component('banner') }),
      '/ui/kbd': layout('./layouts/ui.qx', { '/': page('./ui-examples/kbd.qx', { mode: 'static' }) }, { load: () => component('kbd') }),
      '/ui/framework': layout('./layouts/ui.qx', { '/': page('./ui-examples/framework.qx', { mode: 'static' }) }, { load: () => component('framework') }),
      // (the docs by minor: the previous one's as they were when it shipped, the current one's under its version — B3, D303)
      '/v/:minor/:slug': page('./pages/doc.qx', {
        mode: 'static',
        load: async ({ params }) => (await archived(params.minor, params.slug)) ?? Promise.reject(notFound()),
        paths: () => versioned,
      }),
      // (the docs layout's data: the page's table of contents, from the page's own chunk — the page's load imports the same)
      '': layout(
        './layouts/doc.qx',
        {
          '/docs': page('./pages/doc.qx', { mode: 'static', load: () => doc('README') }),
          '/:slug': page('./pages/doc.qx', { mode: 'static', load: ({ params }) => read(params.slug), paths: () => pages.filter((p) => p.slug !== 'README').map((p) => ({ slug: p.slug })) }),
        },
        { load: ({ params }) => doc(params.slug ?? 'README').then((d) => d?.toc ?? []) },
      ),
    },
    { catch: './pages/error.qx' },
  ),
  '*': page('./pages/404.qx', { mode: 'static' }),
})
