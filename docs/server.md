# Server rendering: render modes

A route can render on the server. The browser then **resumes** the page: it runs setup again but
keeps every node the server wrote. Nothing is rebuilt or hydrated; only the values of the `load`s
and the route's data are sent along.

```js
// routes.js
import { page, router } from '@qat/router'

export default router({
  '/': page('./pages/home.qx', { mode: 'server' }),
  '/about': page('./pages/about.qx', { mode: 'static' }),
  '/search': page('./pages/search.qx', { mode: 'server', resume: ['#search'] }),
  '/docs/:slug': page('./pages/doc.qx', { mode: 'island' }),
  '/account': page('./pages/account.qx'),
})
```

| `mode` | the server | the browser |
|---|---|---|
| `'client'` (default) | sends the app shell | renders |
| `'server'` | renders each request, streamed | resumes |
| `'static'` | renders once (at build, or a path's first request) | resumes |
| `'island'` | renders each request | resumes interactive components only |

Write `mode` as a literal: the build reads it. `QAT_MODE=server qat compress` renders every route
that way, for a trial. On the server, setup and the markup run; `mount`, `effect` and `idle` do
not. Use `store.scoped` for per-user state. `throw redirect()` is a 302, `notFound()` a 404,
`<Head>` goes into `<head>`, `{try}` renders its catch branch, and `define(…, { shadow: true })`
is written as Declarative Shadow DOM.

## `load` on the server

```jsx
// product.qx
export default function Product({ id }) {
  let product = load(() => api.product(id), { cache: '5m' })
  let price = load(() => api.price(id), { cache: 'static', then: 'user' })
  return <h1>{product.data?.name} {price.data}</h1>
}
```

- `cache: 'static'`: computed once and reused; `'5m'`: reused for that long, then served stale
  while one request refreshes it; `'user'` (or none): per request, never shared — on a `'static'`
  route, left to the browser.
- `then: 'user'`: the server renders the shared value, the browser then loads its own.
- `stream: 'critical'`: the page waits for it. Otherwise the page goes out at once with the loading
  state, and the value follows (`<script type="qat/data">`), in the order the loads finish.

`resume: ['#search']` makes the listed parts interactive first; the rest resumes in idle slices,
its interactive elements `aria-busy` meanwhile, with clicks and keys replayed when ready.

## Deploying

`package.json#qat.adapter` picks the target:

| `adapter` | `qat compress` writes |
|---|---|
| `node` (default) | `dist/server/entry.mjs` (`node` it; `PORT=3000`) |
| `edge` | `dist/_worker.js` (Cloudflare), `dist/server/fetch.mjs` (`{ fetch }`) |
| `static` | files only, `dist/<path>/index.html` |

Each fills `#qat-env` ([dev](dev.md#env)): node from `process.env`, edge from `env`, static from
the build's environment.

`qat compress --static` renders every `'static'` route at build (under `static`, `'server'` ones
too), with its resume state. A route with params is rendered per entry of
`paths: () => [{ slug: 'a' }]`. With `package.json#qat.site` (or `--site`) it writes
`sitemap.xml`: those paths, no guarded route, no `'*'`.

`qat preview` serves each build as its target would. `qat dev` renders every route in the browser.
