# Server rendering: render modes

A route can render on the server. The browser then **resumes** the page: it runs setup again but
keeps every node the server wrote. Nothing is rebuilt or hydrated; only the values of the `load`s
and the route's data are sent along.

```js
// routes.js
import { page, router } from '@qatjs/router'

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
| `'auto'` | what `qatjs compress` picks: `'server'` or `'client'` | (as the pick) |

Write `mode` as a literal: the build reads it. A page's mode is its literal `mode`, else
`QAT_MODE`, else `'client'`. `QAT_MODE=server qatjs compress` renders every route without a `mode`
that way, for a trial, and `QAT_MODE=server qatjs check` checks them that way. On the server, setup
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

`qatjs compress` runs the render-mode checks of `qatjs check` for every `'auto'` route as a server
route, route by route, and picks:

- `'client'` behind a `guard()`: what it protects is the browser's to fetch;
- `'client'` when a check fails for it (a browser API in what it renders, a module-scope store it
  reads): the reason names the codes;
- else `'server'` (`'static'` under the static adapter: the page is rendered at build).

It never picks a mode the checks fail, and never `'island'`: on the admin example's orders page
island cost 783 B more JS than server (measured when `mode: 'auto'` was built, not repeated
since), so it stays a choice you write. The pick replaces the
literal in the built route table, and `dist/report.json` lists it under `decisions` with its
reason (`--analyze` prints them). A route that names its mode keeps it: `mode: 'server'` pins it.
In `qatjs dev` and `qatjs check` an `'auto'` route is a client route.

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
- **What a shared value is kept under.** A `'5m'` or `'static'` value is the same for every
  visitor, so only share what is. With a `key`, equal keys are one value wherever they are asked
  for. Without one, a value is kept for the load (where it is written) and the address asked for:
  the host, the path and the query (`?a=1&b=2` and `?b=2&a=1` are one); a `'static'` value is the
  build's, so for the path alone. A load written in a component that is rendered more than once
  on a page (a row of a list) is not shared without a `key` that tells the rows apart, and says so
  once on the console; nor is a `createLoad` written by hand with `cache` and no `key`. What
  depends on who is asking — a cookie, a role, a tenant that is not the host — is `cache: 'user'`,
  or has it in its `key`. At most 5,000 values that run out are kept; the oldest goes first.
- `then: 'user'`: the server renders the shared value, the browser then loads its own.
- `stream: 'critical'`: the page waits for it. Otherwise (`stream: 'deferred'`, the default, which
  may be written out) the page goes out at once with the loading state, and the value follows
  (`<script type="qat/data">`), in the order the loads finish. A load that is already resolved
  when the page renders (a value in memory, a `Promise.resolve`) is in the markup, so it is seeded,
  not streamed: only data still pending when the page is written streams.

`resume: ['#search']` makes the listed parts interactive first; the rest resumes in idle slices,
its interactive elements `aria-busy` meanwhile, with clicks and keys replayed when ready.

## What the server does not render

`qatjs check` warns where a server-rendered page depends on the browser:

| code | when | fix |
|---|---|---|
| `QX-SEO-CLIENT-ONLY` | a `cache: 'user'` load shown on a `'static'` route; a deferred load filling the page's headings, `<title>` or `<meta>`; state filled in `mount`/`effect`/`idle` that decides a block or a heading | `cache: 'static', then: 'user'`; `stream: 'critical'` (or write `stream: 'deferred'` to keep it streamed); `load(…)` |
| `QX-RESUME-STRUCTURE` | a `cache: 'user'` value the server leaves out (a `'static'` route, or `then: 'user'`) decides an `{if}`/`{switch}`: that branch is built after resume, and the page shifts | decide it with data the server renders, or a default of the same shape |

The server build warns (`QX-RESUME-LARGE-SEED`, once per path, on stderr) when a page's seeds —
the route data and loads the browser parses before it resumes — exceed 50 kB, naming the largest.
Streamed loads are not seeds; send less, stream it, or leave per-user data to the browser with
`then: 'user'` (the server renders a shared value, the browser loads the user's own). `cache:
'user'` alone does not: on a `'server'` route that load is still rendered and seeded per request. When
a load is among the largest parts, the warning adds the limit above: a load already resolved at
render time is seeded, not streamed, even with `stream: 'deferred'`.

### What the browser knows and the server does not

A store kept in `localStorage` (`persist: 'local'`), the viewport, the clock: the server renders
without them, and the browser's first value is its own. That is allowed. The page resumes with the
browser's value: a text is changed in place, a branch that is not the one the server rendered makes
its own content, the server's is removed — the rest of the page stays the server's nodes. The page
shifts where the two differ (an empty cart, then its lines), so decide what is above the fold with
what the server renders.

## Guards on the server

A guard runs on the server for a server-rendered route, before anything is rendered. It is given
where the navigation goes — `path`, `params`, `url` — and there the request being answered:

```js
// routes.js
const signedIn = ({ request }) =>
  /(^|; )in=1/.test(typeof document !== 'undefined' ? document.cookie : (request?.headers.get('cookie') ?? ''))

export default router({
  '/orders': guard(signedIn, page('./pages/orders.qx', { mode: 'server', load: ({ request }) => orders(request) }), { redirect: '/login' }),
})
```

A guard that says no is a `302` to its `redirect`. A route's `load` is given `request` too (on the
server only): what the visitor may read is checked there, by your backend — a cookie that only
says "signed in" decides what to render, not what to send. `mode: 'auto'` picks `'client'` for a
guarded route; name the mode to render it on the server. (Rendered for a file — a static build —
there is no request: write the guard so it says no.)

A guard or a route `load` that reads a module-scope store is `QX-SERVER-GLOBAL` on the routes it
is written on, when they render on the server — there one store is every visitor's. The same
store read by the guard of a `'client'` route is that browser's own, and is not reported for the
server routes beside it in the table.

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

`dist/server/` is the server target: what `qatjs compress` builds for the server, next to the
browser's `dist/assets/`, when a route is not `'client'`. Every adapter starts from it:

| file | what it is |
|---|---|
| `dist/server/entry.mjs` | `handler`, a `(request: Request) => Promise<Response>` that renders the routes and serves `dist/`; run directly, a Node server |
| `dist/server/routes.json` | each route module's client chunk and stylesheet (`modules`), the default mode (`mode`), the prerendered paths (`pages`) — see below |
| `dist/server/pages/` | the `'static'` routes without params, rendered at build |
| `dist/server/cache.json` | the `'static'` load values, filled at build |

Reading `routes.json`: `"mode"` is the app's **default** mode only — `QAT_MODE` at build, else
`'client'` — the mode of a route that names none. `"pages"` is only the paths **prerendered at
build** (`'static'` routes without params). So `{ "mode": "client", "pages": [] }` is what an app
whose routes say `mode: 'server'` themselves has: its routes' own modes are in the route table,
inside `entry.mjs`, and a `'server'` route is rendered per request, never listed. To see whether
the server renders a route, ask it: `curl -s localhost:3000/the/route` is the page's HTML, not the
empty shell.

The handler is the standard `Request → Response` function, so a host adapter is a few lines
around it (Node's is `@qatjs/server/node`). The browser-only parts of the app — workers,
`mount`, handlers — are in the client build only: a worker started by a server-rendered page is
the client build's own hashed entry ([workers](compress.md#workers)).

### One install of `@qatjs/*` (monorepos)

A package of Qat holds state in its module: the core its reactive graph and its renderer, the
router its route, a load its cache. Two copies of one in an app are two of each, so an app and
everything it is built with must resolve **one copy of each `@qatjs/*` package**. In a monorepo:
make the app (`apps/web`) a member of the workspace, and install once, at the root, with one
lockfile — pnpm, npm and yarn workspaces then give every member the same copy. Do not run a
separate install inside the app's folder while the toolchain is the root's: that leaves
`apps/web/node_modules/@qatjs/core` beside the root's.

What the toolchain does about it:

- **A build takes the app's copy for every import.** `qatjs compress` resolves each `@qatjs/*`
  import as the app's folder resolves it, whoever imports it — `@qatjs/server` and
  `@qatjs/resume`, which come with the toolchain, and a library installed above the app. (Before
  0.9.0-rc.5 the toolchain's `@qatjs/server` imported the core beside *it*: the server set its
  renderer on one core and the pages rendered with the other, and a server route answered 500,
  `document is not defined`.)
- **`QX-COMPRESS-DUPLICATE`** (`qatjs compress`, an error): a build that still holds a package
  twice — one the app does not depend on, that two dependencies each carry — stops, and names
  both folders.
- **`QX-INSTALL-DUPLICATE`** (`qatjs check`): a package installed twice where the app and the
  toolchain find it. An error, a package, when the versions differ — the toolchain's
  `@qatjs/server` then runs with a core it was not released with. At the same version it is one
  note (`info`) for the whole install, whatever the number of packages: the build is right, and a
  script or a test outside it may get the other copy.

### What a load may give

A load's value — a route's `load`, a component's — goes from the server's page to the browser
with the page. Beside what JSON carries it may hold a `Date`, a `Map`, a `Set`, a `BigInt`,
`NaN`, the infinities and `-0`: each arrives as what it was. What does not arrive: a class's
methods (its fields do), a function, a symbol, and the sameness of two references to one object.
A value that holds itself cannot be sent at all: the server says so, sends the page without it,
and the browser loads it itself — the page is not an error for it.

### Adapters

`package.json#qat.adapter` picks the target:

| `adapter` | `qatjs compress` writes |
|---|---|
| `node` (default) | `dist/server/entry.mjs` (`node` it; `PORT=3000`) |
| `edge` | `dist/_worker.js` (Cloudflare), `dist/server/fetch.mjs` (`{ fetch }`) |
| `edge-cloudflare` | the same two files, plus forms without JavaScript; the Worker needs `nodejs_compat` ([edge](#edge)) |
| `static` | files only, `dist/<path>/index.html` |

The node server refuses a request body over 10 MiB with 413 (`listen(handler, port, { maxBody })`
from `@qatjs/server/node` sets another limit), and it never serves `dist/server/` or the shell as
files, however the request spells the path.

Each fills `#qat-env` ([dev](dev.md#env)): node from `process.env`, edge from `env`, static from
the build's environment.

`qatjs compress --static` renders every `'static'` route at build (under `static`, `'server'` ones
too), with its resume state. Such a page is one page for its path: opened with a query
(`/catalog?q=lamp`), its loads start with the page's values and then load for what the URL says,
as a `then: 'user'` load does. A route with params is rendered per entry of
`paths: () => [{ slug: 'a' }]`. With `package.json#qat.site` (or `--site`) it writes
`sitemap.xml`: those paths, no guarded route, no `'*'`.

`qatjs preview` serves each build as its target would. `qatjs dev` renders every route in the browser.

### Edge

There are two edge targets, built the same way. They differ in one import: `edge-cloudflare` adds
progressive forms, whose per-request context is `AsyncLocalStorage` (`node:async_hooks`).

| what works, by platform | Node (`node`) | Cloudflare Workers (`edge-cloudflare`) | Cloudflare Workers, Vercel Edge (`edge`) | a static host (`static`) |
|---|---|---|---|---|
| server, static and island routes, streaming, resume | yes | yes | yes | prerendered pages only |
| delta navigation between server routes | yes | yes | yes | no: no server |
| forms without JavaScript (422 / 303 / 403) | yes | yes | no: the browser's form (`QX-EDGE-NO-ALS`) | no |
| federation `remote(…, { ssr: 'fragment' })` | yes | yes | yes | no |
| federation `remote(…, { ssr: 'import' })` | yes | no: the browser's (`QX-EDGE-NO-EVAL`) | no: the browser's (`QX-EDGE-NO-EVAL`) | no |
| a new deploy never breaks an open session (`versions.json`, its kept chunks) | yes | yes | yes | yes |
| store migrations (`store({ version, migrate })`) | yes | yes | yes | yes |
| a newer deploy switched in place (`@qatjs/core/version/live`) | client-rendered routes | client-rendered routes | client-rendered routes | yes: every route is the browser's |
| Node APIs in the build | all | `node:async_hooks` only | none | — |

Each column is tested:

- **Node:** the shop and examples/ssr in every render mode.
- **Cloudflare Workers:** in workerd, Cloudflare's runtime (`examples/workerd`). The form suite runs
  on the `edge-cloudflare` build, and a shell built for each target renders a remote by fragment.
- **Vercel Edge:** in edge-runtime, the runtime `vercel dev` runs Edge Functions in
  (`examples/vercel-edge`, a CI job). The `edge` build's `dist/server/fetch.mjs` runs there as the
  function behind `dist/`'s files, and examples/ssr's render-mode and delta suites pass on it.
  Deploying it to Vercel is the host's part: Qat writes no platform config. Another runtime with
  `fetch`, `Request` and `Response` (Deno, Bun's own server) should run the same file, but is not
  tested here.
- **A static host:** the shop's static mode, and the docs site.

A deploy keeps an open session working only if it serves the files of the builds `versions.json`
keeps (see [Deploying](compress.md#deploying-keep-the-earlier-builds)). A host that makes each
deploy a fresh copy, as Vercel and Cloudflare Pages do, keeps them only if the build ran in the
last deploy's `dist/`: restore it before `qatjs compress`. A server-rendered page also switches in
place when its markup is unchanged
([the live switch](compress.md#switching-in-place-qatjscoreversionlive)). The server restarts with the
newer build, as any deploy does.

- **`edge`** imports no Node API, so it runs on any runtime with `fetch`. On it a form is rendered
  as the browser renders it, with no `method`/`action`/`name` from the server. It works once the
  page resumes; a POST without JavaScript is not answered.
- **`edge-cloudflare`** answers forms posted without JavaScript, as the node adapter does. Its
  Worker needs the `nodejs_compat` compatibility flag. Qat writes no platform config, so set it in
  your own wrangler file (`compatibility_flags = ["nodejs_compat"]`); `qatjs compress` prints this
  line. Without the flag, the Worker does not start: `No such module "node:async_hooks"`.
- **`ssr: 'fragment'`** needs only `fetch`, so both targets render it. The worker asks the remote's
  own server (`/__qat/fragment`) within the timeout. A late remote leaves its marker, and the
  browser renders it.
- **`ssr: 'import'`** runs the remote's server entry, loaded from a string
  (`import('data:…')`). Workers refuse that under every flag, so both edge builds mount such a
  remote as if it had no `ssr`: the worker sends the shell, and the browser renders the remote.
  Use `'fragment'` on edge.

`qatjs preview --target edge` serves either edge build (`dist/server/fetch.mjs`, with `dist/` as its
`ASSETS`) and names the routes it leaves to the browser, one note per cause:

```
[qat] QX-EDGE-NO-ALS (info) the edge build has no AsyncLocalStorage (node:async_hooks), so this route works as in the browser on edge: /apply (a form: rendered in the browser; a POST without JavaScript is not answered). Where a route must work without JavaScript, deploy with the edge-cloudflare adapter (nodejs_compat) or the node adapter (docs/server.md#edge)
[qat] QX-EDGE-NO-EVAL (info) Workers refuse code loaded from a string (import('data:…'), new Function), so ssr: 'import' cannot run a remote's server entry on edge, and this route works as without ssr: /pay/** (remote payments: resolved in the browser). Use ssr: 'fragment' (the remote's own server renders it) or the node adapter (docs/server.md#edge)
```

Deploy an app whose forms must work without JavaScript (public-sector forms, [form](form.md))
with `edge-cloudflare` or the node adapter.
