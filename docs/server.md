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
| `'auto'` | what `qat compress` picks: `'server'` or `'client'` | (as the pick) |

Write `mode` as a literal: the build reads it. A page's mode is its literal `mode`, else
`QAT_MODE`, else `'client'`. `QAT_MODE=server qat compress` renders every route without a `mode`
that way, for a trial, and `QAT_MODE=server qat check` checks them that way. On the server, setup
and the markup run; `mount`, `effect` and `idle` do not. Use `store.scoped` for per-user state. `throw redirect()` is a 302, `notFound()` a 404,
`<Head>` goes into `<head>`, `{try}` renders its catch branch, and `define(…, { shadow: true })`
is written as Declarative Shadow DOM. A `form(schema)` works without JavaScript: the browser posts
it, the server validates it with the same schema and runs its submit handler
([progressive forms](form.md#progressive-forms-they-work-without-javascript)).

## `mode: 'auto'`: the build chooses

```js
export default router({
  '/pricing': page('./pages/pricing.qx', { mode: 'auto' }),
})
```

`qat compress` runs the render-mode checks of `qat check` for every `'auto'` route as a server
route, route by route, and picks:

- `'client'` behind a `guard()`: what it protects is the browser's to fetch;
- `'client'` when a check fails for it (a browser API in what it renders, a module-scope store it
  reads): the reason names the codes;
- else `'server'` (`'static'` under the static adapter: the page is rendered at build).

It never picks a mode the checks fail, and never `'island'`: on the admin example's orders page
island cost 783 B more JS than server, so it stays a choice you write. The pick replaces the
literal in the built route table, and `dist/report.json` lists it under `decisions` with its
reason (`--analyze` prints them). A route that names its mode keeps it: `mode: 'server'` pins it.
In `qat dev` and `qat check` an `'auto'` route is a client route.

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
- `stream: 'critical'`: the page waits for it. Otherwise (`stream: 'deferred'`, the default, which
  may be written out) the page goes out at once with the loading state, and the value follows
  (`<script type="qat/data">`), in the order the loads finish. A load that is already resolved
  when the page renders (a value in memory, a `Promise.resolve`) is in the markup, so it is seeded,
  not streamed: only data still pending when the page is written streams.

`resume: ['#search']` makes the listed parts interactive first; the rest resumes in idle slices,
its interactive elements `aria-busy` meanwhile, with clicks and keys replayed when ready.

## What the server does not render

`qat check` warns where a server-rendered page depends on the browser:

| code | when | fix |
|---|---|---|
| `QX-SEO-CLIENT-ONLY` | a `cache: 'user'` load shown on a `'static'` route; a deferred load filling the page's headings, `<title>` or `<meta>`; state filled in `mount`/`effect`/`idle` that decides a block or a heading | `cache: 'static', then: 'user'`; `stream: 'critical'` (or write `stream: 'deferred'` to keep it streamed); `load(…)` |
| `QX-RESUME-STRUCTURE` | a `cache: 'user'` value the server leaves out (a `'static'` route, or `then: 'user'`) decides an `{if}`/`{switch}`: that branch is built after resume, and the page shifts | decide it with data the server renders, or a default of the same shape |

The server build warns (`QX-RESUME-LARGE-SEED`, once per path, on stderr) when a page's seeds —
the route data and loads the browser parses before it resumes — exceed 50 kB, naming the largest.
Streamed loads are not seeds; send less, stream it, or leave per-user data to the browser. When
a load is among the largest parts, the warning adds the limit above: a load already resolved at
render time is seeded, not streamed, even with `stream: 'deferred'`.

## Navigating between server routes

After the first page, a link to another server-rendered page does not make the browser load the
data itself. It asks the server once, with `Accept: application/qat-delta`, for what changed:

- the route data the browser does not have yet (a layout's unchanged list is not sent again);
- the loads of the part that renders anew;
- that part's HTML, when the page around it changes (another layout).

`/users/1` → `/users/2` keeps every node of the page and changes only the texts and attributes
whose values changed: about 260 bytes in the example. The navigation still runs in a view
transition. Pages that are `keep`, or that `speculate`, do not ask; a page the server cannot
render (an error, a redirect) answers 204, and the browser renders as it always does. A response
holding a per-user or uncached value is `private, no-store`.

## Deploying

### The server target

`dist/server/` is the server target: what `qat compress` builds for the server, next to the
browser's `dist/assets/`, when a route is not `'client'`. Every adapter starts from it:

| file | what it is |
|---|---|
| `dist/server/entry.mjs` | `handler`, a `(request: Request) => Promise<Response>` that renders the routes and serves `dist/`; run directly, a Node server |
| `dist/server/routes.json` | each route module's client chunk and stylesheet, the default mode, the prerendered paths |
| `dist/server/pages/` | the `'static'` routes without params, rendered at build |
| `dist/server/cache.json` | the `'static'` load values, filled at build |

The handler is the standard `Request → Response` function, so a host adapter is a few lines
around it (Node's is `@qat/server/node`). The browser-only parts of the app — workers,
`mount`, handlers — are in the client build only: a worker started by a server-rendered page is
the client build's own hashed entry ([workers](compress.md#workers)).

### Adapters

`package.json#qat.adapter` picks the target:

| `adapter` | `qat compress` writes |
|---|---|
| `node` (default) | `dist/server/entry.mjs` (`node` it; `PORT=3000`) |
| `edge` | `dist/_worker.js` (Cloudflare), `dist/server/fetch.mjs` (`{ fetch }`) |
| `edge-cloudflare` | the same two files, plus forms without JavaScript; the Worker needs `nodejs_compat` ([edge](#edge)) |
| `static` | files only, `dist/<path>/index.html` |

Each fills `#qat-env` ([dev](dev.md#env)): node from `process.env`, edge from `env`, static from
the build's environment.

`qat compress --static` renders every `'static'` route at build (under `static`, `'server'` ones
too), with its resume state. A route with params is rendered per entry of
`paths: () => [{ slug: 'a' }]`. With `package.json#qat.site` (or `--site`) it writes
`sitemap.xml`: those paths, no guarded route, no `'*'`.

`qat preview` serves each build as its target would. `qat dev` renders every route in the browser.

### Edge

There are two edge targets, built the same way. They differ in one import: `edge-cloudflare` adds
progressive forms, whose per-request context is `AsyncLocalStorage` (`node:async_hooks`).

| on the server | `node` | `edge` | `edge-cloudflare` |
|---|---|---|---|
| server, static and island routes, streaming, resume | yes | yes | yes |
| progressive forms: a POST without JavaScript (422 / 303 / 403) | yes | no: the browser's form (`QX-EDGE-NO-ALS`) | yes |
| federation `remote(…, { ssr: 'fragment' })` | yes | yes | yes |
| federation `remote(…, { ssr: 'import' })` | yes | no: the browser's (`QX-EDGE-NO-EVAL`) | no: the browser's (`QX-EDGE-NO-EVAL`) |
| Node APIs in the build | all | none | `node:async_hooks` only |

All of this is tested in workerd, Cloudflare's runtime (`examples/workerd`): the form suite runs
on the `edge-cloudflare` build, and a shell built for each target renders a remote by fragment.
Other edge runtimes are not verified. **Vercel Edge** in particular is unverified: its runtime cannot
be run locally, so nothing here is claimed for it until a CI job runs the same suite there (Phase 11).

- **`edge`** imports no Node API, so it runs on any runtime with `fetch`. On it a form is rendered
  as the browser renders it, with no `method`/`action`/`name` from the server. It works once the
  page resumes; a POST without JavaScript is not answered.
- **`edge-cloudflare`** answers forms posted without JavaScript, as the node adapter does. Its
  Worker needs the `nodejs_compat` compatibility flag. Qat writes no platform config, so set it in
  your own wrangler file (`compatibility_flags = ["nodejs_compat"]`); `qat compress` prints this
  line. Without the flag, the Worker does not start: `No such module "node:async_hooks"`.
- **`ssr: 'fragment'`** needs only `fetch`, so both targets render it. The worker asks the remote's
  own server (`/__qat/fragment`) within the timeout. A late remote leaves its marker, and the
  browser renders it.
- **`ssr: 'import'`** runs the remote's server entry, loaded from a string
  (`import('data:…')`). Workers refuse that under every flag, so both edge builds mount such a
  remote as if it had no `ssr`: the worker sends the shell, and the browser renders the remote.
  Use `'fragment'` on edge.

`qat preview --target edge` serves either edge build (`dist/server/fetch.mjs`, with `dist/` as its
`ASSETS`) and names the routes it leaves to the browser, one note per cause:

```
[qat] QX-EDGE-NO-ALS (info) the edge build has no AsyncLocalStorage (node:async_hooks), so this route works as in the browser on edge: /apply (a form: rendered in the browser; a POST without JavaScript is not answered). Where a route must work without JavaScript, deploy with the edge-cloudflare adapter (nodejs_compat) or the node adapter (docs/server.md#edge)
[qat] QX-EDGE-NO-EVAL (info) Workers refuse code loaded from a string (import('data:…'), new Function), so ssr: 'import' cannot run a remote's server entry on edge, and this route works as without ssr: /pay/** (remote payments: resolved in the browser). Use ssr: 'fragment' (the remote's own server renders it) or the node adapter (docs/server.md#edge)
```

Deploy an app whose forms must work without JavaScript (public-sector forms, [form](form.md))
with `edge-cloudflare` or the node adapter.
