# Shipping: `qat compress`, `qat preview`

```sh
qat compress
qat preview --port 4180
```

`qat compress` builds `dist/` with Rolldown, from the same compiler output `qat dev` serves:

- **Chunks follow the routes.** Every `page()` (and `remote()`) is a dynamic import, so each page is
  its own chunk; `qat` and the `@qat/*` packages share one chunk (an opt-in entry,
  `@qat/form/offline`, stays with the pages that import it); the rest is split by what imports
  it.
- **Hashed names** (`home-nD6CNdhW.js`), minified, with `manifest.json` listing every chunk's
  file, imports and CSS, and `<link rel="modulepreload">` for what the entry imports.
- **CSS**: each component's `<style>` is extracted; the entry route's CSS is inlined into
  index.html, a lazy route's chunk loads its own file next to it; stylesheets linked from
  index.html are hashed. All of it through Lightning CSS for your `browserslist`.
- **Dev code is gone**: the HMR client, the hot wrappers and every `import.meta.env.DEV` branch
  (the router's dev hooks among them) are 0 B of `dist/`; env values are inlined.
- **Assets** imported from JS (`import logo from './logo.svg'`) are copied with a hash; `public/`
  is copied as it is.

On examples/shop: 16 chunks in 0.1–0.4 s, 10.7 kB gzip of JavaScript for the first route; a
generated app of 10,000 lines (100 routes, 103 chunks) builds in 0.35–0.5 s.

```sh
qat compress --analyze
```

prints each chunk's gzip size, its route and the packages in it:

```
chunk                                  gzip   route / packages
qat-a6prOKfG.js                         8.89 kB  (shared)  ← qat, @qat/router, @qat/store, @qat/head, @qat/form, @qat/load
main-GrRjcu4J.js                        1.53 kB  (entry)
detail-C4Y3S-rt.js                      1.25 kB  src/pages/products/detail.qx
…
initial route JS: 10.42 kB gzip
```

```sh
qat compress --sourcemap
qat compress --sourcemap hidden
```

write source maps (`.map` next to each file, pointing at your `.qx` sources); `hidden` leaves the
`//# sourceMappingURL` comment out, for an error tracker that has the maps but users do not.

```sh
qat compress --out build --mode staging
```

builds into `build/` with `.env.staging`.

## Serving from a subdirectory: `--base`

```sh
qat compress --base /shop/
```

builds an app served at `https://example.com/shop/`. The same setting can live in `package.json`,
as `"qat": { "base": "/shop/" }`; the flag wins. Everything the build writes is then under the base:

- **index.html**: the entry script, its modulepreloads, the stylesheets, the import map (the
  integrity of each lazy chunk), the federation boot's shared imports, and `src`/`href`s that name
  a file of `public/` by its root-absolute URL (`/icon.svg` → `/shop/icon.svg`);
- **CSS**: `url(/…)` naming a file of `public/`;
- **the router**: the route table is prefixed when compress compiles it. `/` matches `/shop/` (and
  `/shop`), `to.products.list()` is `/shop/products`, and `redirect('/cart')` written in the
  route table goes to `/shop/cart`, as does a guard's redirect (default: the base). The router
  ships no base code. A path outside the base is the `'*'` route;
- **`--pwa`**: the worker is `/shop/sw.js` with the scope `/shop/`, and the manifest's `start_url`
  and `scope` are the base;
- **server-rendered routes**: the server matches below the base, serves `dist/` there and
  prerenders `'static'` pages at their URLs under it;
- **`import.meta.env.BASE_URL`**: the base (`/` in `qat dev` and without `--base`), for URLs
  the build cannot see: `fetch(import.meta.env.BASE_URL + 'hours.json')`.

Chunks already import each other by relative URLs, so they are the same with any base. What is not
rewritten is a path you write yourself in a component: `<a href="/products">`, `navigate('/done')`
or `fetch('/data.json')`. Use `to.*` for routes and `BASE_URL` for files, and `qat dev` (which
serves at `/`) and the build agree.

`--base ./` writes relative URLs (`./assets/main-x.js`), for a page served from a directory whose
path is not known at build time, such as the official js-framework-benchmark, which serves each
app at `/frameworks/keyed/<name>/dist/`. The router then reads its prefix in the browser, from the
URL of the chunk that holds the route table. A relative page only works at its own directory: a
deep link such as `/shop/products/3` would load `./assets/…` from `/shop/products/`. An app with
routes uses an absolute base, and server-rendered routes require one.

`qat preview` serves a build under its base (read from `dist/index.html`): `/` redirects to the
base, and anything else outside it is a 404.

## Server-rendered routes

When a route's `page()` sets a `mode` other than `'client'`, `compress` also writes `dist/server/`:
`entry.mjs` (a `(request) => Promise<Response>` handler, and a server when run with
`node dist/server/entry.mjs`), the pages of `'static'` routes rendered at build, and their
`'static'` load values. The browser build resumes those pages instead of rendering them, and
`qat preview` serves the build through `entry.mjs`. See [server rendering](server.md).

## The core, trimmed to the app

The runtime core is a set of units — the `{for}` reconciler, `{if}`/`{switch}`, the delegated
event table, each binder, SVG templates, `transition:` leave hooks, `{try}` routing — and
`qat compress` ships only the ones your app uses. The compiled modules are standard ESM calling
the public runtime API, so a first pass reads every call (`.qx`, `.tsx`, plain `.js`/`.ts` and
packages alike) with the arguments that pick an algorithm: `on:`'s event type and modifiers, a
`{for}`'s `key` and index, an `<svg>` template, `render(…, { onError })`. The build then takes the
core from `qat/dist/units/` with the units it does not need folded away. Nothing is configured,
and nothing changes in the compiled code: an algorithm the app uses is the same code as in the
full core. Anything the reader cannot follow — `import * as q from 'qat'`, a runtime function
passed around as a value, an event type that is not a literal — keeps everything it could reach.
`qat dev` always loads the full core.

A static landing page ships 1.6 kB of core; the shop 3.6 kB; the full core is 4.1 kB.
`--analyze` lists every unit, kept or removed, and why — the syntax, file and line that needed it:

```
core units — core 3.65 kB gzip (the full core: 4.06 kB)
  kept     core              every app: signals, effects, ownership, components, templates, `{expr}` content, render()
  removed  svg               nothing uses an SVG template (`<svg>` root)
  kept     attr              href={…} at src/layouts/shell.qx:15:26 (+18 more)
  kept     class             class:selected at src/components/tabs.qx:66:7
  removed  style             nothing uses `style:prop={…}` / `style={{…}}`
  kept     events.delegated  on:input at src/pages/products/list.qx:20:105 (+10 more) — table: click, input, keydown
  kept     events.direct     on:submit at src/pages/products/detail.qx:45:32 (+1 more)
  kept     list              {for} at src/layouts/catalog.qx:13:11 (+6 more)
  kept     list.key          {for} with key={…} at src/pages/products/list.qx:24:9 (+1 more)
  removed  list.index        nothing uses `{for}` with an index (`entries()`)
  removed  transition        nothing uses `transition:`
  removed  boundary          nothing uses `{try}…{catch}` or `render(…, { onError })`
  …
```

The same, as data, is `dist/core.json`. `qat compress --full-core` ships the whole core. In a
federation the shell's core serves its remotes too, so it keeps the union of every party's units
(each `qat.json` declares its `uses`): see [federation](federation.md#core-trimming).

## Security: SRI, a CSP, the audit

Every build also writes:

- **`integrity` (SRI)** on each script, stylesheet and module preload `index.html` references
  (sha384). The chunks loaded later, the lazy routes, are listed in an import map's `integrity`
  section, so a changed file is refused wherever it comes from. A federated shell builds its
  import map at boot, so there only the page's own references are covered.
- **`dist/csp.json`**: a strict Content-Security-Policy for this build — `'self'`, the hashes of
  each inline script (the env bootstrap, the federation boot, the import map) and inline style
  (the entry route's CSS), `object-src 'none'`, no `unsafe-inline`, no `unsafe-eval` — as
  `policy`, ready for a header, and as `directives`. Filling `#qat-env` at deploy time changes no
  hash: it is JSON, not script. For servers that send a nonce per response, `nonce.policy` uses
  `__QAT_CSP_NONCE__`, which every inline script and style in `index.html` carries: replace it in
  both. Add your API's origin to `connect-src`.
- **`dist/audit.json`**: every package in the bundle, its version, license and chunks.

The shop's end-to-end suite runs the build under its own `csp.json` policy with no violation, and
checks that a tampered chunk does not run.

## Offline and installable: `--pwa`

```sh
qat compress --pwa
```

adds three files to `dist/`, each built from what `compress` already knows. There is still no config:

- **`sw.js`**, a service worker that knows your routes:

  | request | strategy |
  |---|---|
  | install | precaches the shell (`index.html`), the offline page, the manifest and its icons, and the entry route's set: every chunk and stylesheet `/` needs (the same files as its route budget) |
  | a navigation | network first. Offline, a route whose whole set is cached (precached, or visited before) gets the shell and the router renders it; any other URL gets the offline page |
  | `/assets/…` (hashed) | cache first; a miss is fetched with the file's SRI hash, so the cache never keeps a file the page would refuse |
  | a `load`'s GET | fresh within the load's `stale` from the cache (no request); after that, the network, with the cache as the offline answer |
  | anything else | not touched (POSTs, other origins, plain `fetch` outside a `load`) |

  `@qat/load` marks each request's `signal` with its `stale`. While the worker controls the page,
  the page's `fetch` carries that value to the worker in an `x-qat-stale` header, and the worker
  removes the header before the request leaves. A new build gets a new worker. The first worker
  takes over at once. A later one waits until the pages of the old build are closed, so a running
  page never loses its chunks.
- **`app.webmanifest`**, from `index.html`: `<title>`, `<meta name="description">`,
  `<meta name="theme-color">`, `<meta name="application-name">` (the short name), `<html lang>`,
  and the `<link rel="icon">`s. If the page links its own manifest, that one is precached and
  none is generated.
- **`offline.html`**: your own `offline.html` next to `index.html`, or a plain page with your
  title and stylesheets.

`index.html` gains `<link rel="manifest">` and one inline script, which registers the worker.
Both go through the same steps as the rest of the page: the script gets its hash in `csp.json`
and the nonce placeholder, and every script and stylesheet keeps its SRI. The offline page has no
inline script or style, so the same policy covers it. Without `--pwa`, the build is byte for byte
what it was.

The worker also replays the queue of [offline forms](form.md#offline-forms) on Background Sync.

## Route budgets

```js
import { page, router } from '@qat/router'

export default router({
  '/products/:id': page('./pages/products/detail.qx', { budget: '30kb' }),
})
```

A route's `budget` (gzip: `'30kb'`, `'1.5 kB'`, or bytes) is checked by `qat compress` against
the route's initial JavaScript. That covers the entry's chunks plus the route's layouts and page,
with everything they import statically: what the browser loads to show it. Over the budget, the
build fails, naming the route, the sizes and the files. `--analyze` shows every route:

```
route                          initial JS   budget
/                                12.88 kB   —
/products/:id                    13.88 kB   30.00 kB ok
```

`qat preview` serves `dist/` as it would be deployed: hashed files cached forever, a directory's
own `index.html` (a prerendered page: `dist/guide/index.html` for `/guide`), `index.html` for any
other path (the router takes it from there), gzip for text and `.wasm` when the browser accepts it,
and CORS headers (a federation remote's files load from other origins).

`qat federate` is `qat compress` for an app with `qat.federate.js`: exposes as entries, the shared
packages built once, and `qat.json` — see [federation](federation.md).
