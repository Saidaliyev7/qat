# Server rendering: render modes

A route can render on the server. The browser then **resumes** the page: it runs your components'
setup again, but it keeps every node the server wrote. It never rebuilds the page and never
"hydrates" it. The only data sent along is the values of your `load`s and the route's data.

```js
// routes.js
import { page, router } from '@qat/router'
import { api } from './api.js'

export default router({
  '/': page('./pages/home.qx', { mode: 'server', load: ({ signal }) => api.featured(signal) }),
  '/about': page('./pages/about.qx', { mode: 'static' }),
  '/search': page('./pages/search.qx', { mode: 'server', resume: ['#search', '#cart'] }),
  '/docs/:slug': page('./pages/doc.qx', { mode: 'island' }),
  '/account': page('./pages/account.qx'), // 'client', the default
})
```

| `mode` | what the server does | in the browser |
|---|---|---|
| `'client'` (default) | sends the app shell | the app renders |
| `'server'` | renders each request, streamed | resumes |
| `'static'` | renders once: at build for a path without params, else on its first request | resumes |
| `'island'` | renders each request | resumes only interactive components; pure ones never run |

Write `mode` as a literal: the build reads it. There is no config file. To render every route
one way while you try things out, set `QAT_MODE=server` (or `static`, `island`) for `qat compress`.

## What runs where

- On the server, setup runs and the markup is rendered, with the route's data and the `load`s.
  `mount`, `effect` and `idle` do not run there: they are the browser's.
- Use `store.scoped(def)` with `provide`/`inject` for per-user state. A global `store()` or a
  module-scope `signal` is one instance for the whole server process. `qat check` reports one that
  a server-rendered route reads.
- `throw redirect('/login')` becomes a 302 response, and `throw notFound()` renders the `'*'`
  route with a 404 status. A load that fails renders the route's `catch` page with a 500 status.
- `<Head>` is written into `<head>`.
- `{try}…{catch (err, retry)}…{/try}` renders its catch branch on the server, and `retry` works in
  the browser.
- `define(tag, Comp, { shadow: true })` is written as Declarative Shadow DOM. The element claims
  it when it upgrades.

## Data: `load` options

```jsx
// product.qx
export default function Product({ id }) {
  let product = load(() => api.product(id), { cache: '5m' })
  let price = load(() => api.price(id), { cache: 'static', then: 'user' })
  let cart = load(() => api.cart(), { cache: 'user' })
  let reviews = load(() => api.reviews(id), { stream: 'critical' })
  return <article><h1>{product.data?.name}</h1><p>{price.data}</p></article>
}
```

| option | meaning |
|---|---|
| `cache: 'static'` | the server computes it once (at build where it can) and reuses it for every request |
| `cache: '5m'`, `'30s'`, `'1h'` | reused for that long; after that the old value is served while one request refreshes it |
| `cache: 'user'` | never shared. A `'static'` route leaves it to the browser and renders its loading state |
| no `cache` | rendered for each request, never shared |
| `then: 'user'` | the server renders the `cache` value; the browser then loads its own and updates only those nodes |
| `stream: 'critical'` | the page waits for it (content for search engines). By default the page is sent at once with the loading state, and the value follows when it is ready |

What is cached is the value: the markup bound to a load comes out the same from the same value, so
a page splits into shared and per-user parts by itself.

## Streaming

The page goes out at once. A `load` still pending shows its loading state. When it settles, its
value is appended to the page (`<script type="qat/data">`), in the order the loads finish, and
the browser fills the load as it arrives. There are no boundary components, and nesting is free.

## Prioritized resume

`page(p, { resume: ['#search', '#cart'] })`: the listed parts of the page become interactive first,
on the first script task. The rest resumes in short idle slices afterwards, in document order.
Until then, interactive elements in it are marked `aria-busy`. Clicks and keys on them are queued
and replayed once they are ready. Without the option, the page resumes in one pass, in document
order.

## Deploying

`qat compress` writes `dist/server/` next to the browser build whenever a route is not `'client'`:

```sh
qat compress && node dist/server/entry.mjs   # PORT=3000 by default
qat preview                                  # the same server, for a local check
```

`dist/server/entry.mjs` exports `handler`, a standard `(request: Request) => Promise<Response>`.
It also serves the files of `dist/`. Wrap it for any host:

```js
// server.js
import { handler } from './dist/server/entry.mjs'
import { listen } from '@qat/server/node'

listen(handler, 8080)
```

`qat dev` renders every route in the browser: the same app, without the server's first paint.

## How resume works

- **Markers.** The server marks the edges of dynamic content with short HTML comments. Each runtime
  text is preceded by `<!--,-->`. The browser removes those markers as it claims the nodes.
- **Claiming, not cloning.** In the browser, each template clone, text and range takes the server's
  node at that position. A value that differs in the browser, such as a cart restored from
  `localStorage`, updates only its own nodes.
- **What is sent.** Only signal values cross the wire: the loads' results, the route data and the
  route's modules. Component state comes back because setup runs again.
- **Ids.** Positions are the ids: a load's id is its order of creation on the page.

The design is in `packages/server/DESIGN.md`.
