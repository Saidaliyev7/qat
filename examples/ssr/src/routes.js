// Every route is rendered on the server (mode is written on each page: the table is read at build).
import { layout, page, router } from '@qat/router'
import { applications } from './applications.js'
import { team, user, users } from './data.js'

const size = (query) => ({ n: Math.min(Number(query.get('n') ?? 100), 10000) })

export default router({
  // the search resumes first; the feed (n cards) in idle slices after it
  '/': page('./pages/feed.qx', { mode: 'server', resume: ['#search'], load: ({ query }) => size(query) }),
  // the same page resumed in one pass, in document order (the baseline)
  '/plain': page('./pages/feed.qx', { mode: 'server', load: ({ query }) => size(query) }),
  // custom elements with a shadow root: Declarative Shadow DOM, claimed on upgrade
  '/elements': page('./pages/elements.qx', { mode: 'server' }),
  // a load still pending when the page is sent: its skeleton, then its streamed chunk
  '/stream': page('./pages/stream.qx', { mode: 'server' }),
  // a worker started on resume: the client build gives it its own hashed entry
  '/worker': page('./pages/worker.qx', { mode: 'server' }),
  // a progressive form: it works with JavaScript disabled (the server validates and handles it)
  '/apply': page('./pages/apply.qx', { mode: 'server' }),
  '/apply/done': page('./pages/applied.qx', { mode: 'server', load: ({ query }) => applications.get(query.get('id')) }),
  // delta navigation: between users (same page, other data), to a team (another layout), and a
  // page whose load fails on the server (no delta: the browser renders it as it always does)
  '/users': layout('./layouts/users.qx', {
    '/broken': page('./pages/user.qx', { mode: 'server', load: () => Promise.reject(new Error('the server is down')), catch: './pages/oops.qx' }),
    '/:id': page('./pages/user.qx', { mode: 'server', load: ({ params }) => user(params.id) }),
  }, { load: () => users() }),
  '/teams': layout('./layouts/teams.qx', {
    '/:id': page('./pages/team.qx', { mode: 'server', load: ({ params }) => team(params.id) }),
  }),
  '*': page('./pages/404.qx', { mode: 'server' }),
})
