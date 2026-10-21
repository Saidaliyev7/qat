# Shipping: `qat compress`, `qat preview`

```sh
qat compress
qat preview --port 4180
```

`qat compress` builds `dist/` with Rolldown, from the same compiler output `qat dev` serves:

- **Each route loads exactly what it needs** ([route sets](#exact-route-sets)): every `page()`,
  `layout()`, `lazy()` and `remote()` is its own chunk, and every other module goes where the
  routes that use it are — no route downloads code it does not run.
- **Chunks are addressed by their content through the import map**
  ([below](#content-addressing)): a chunk imports `./tabs.js`, the page's import map points that at
  `tabs-Ab3dE9xY.js`, so editing one component changes one file, and the browser keeps the rest.
  Minified, with `manifest.json` listing every chunk's file, imports and CSS, and
  `<link rel="modulepreload">` for every chunk the first page needs.
- **CSS**: each component's `<style>` is extracted; the entry route's CSS is inlined into
  index.html, a lazy route's chunk loads its own file next to it; stylesheets linked from
  index.html are hashed. All of it through Lightning CSS for your `browserslist`.
- **Dev code is gone**: the HMR client, the hot wrappers and every `import.meta.env.DEV` branch
  (the router's dev hooks among them) are 0 B of `dist/`; env values are inlined.
- **Assets** imported from JS (`import logo from './logo.svg'`) are copied with a hash; `public/`
  is copied as it is.

On examples/shop: 20 chunks, 9 kB gzip of JavaScript in the entry's set, 10.3–14.3 kB per route;
a second build with nothing changed takes 0.07 s. Every build also writes `report.json` and
`proof.json` ([below](#the-report-and-the-regression-gate)).

```sh
qat compress --analyze
```

prints each chunk's gzip size, then every route's set, then each chunk with the rule that placed
each of its modules:

```
route sets (each route loads exactly these chunks)
route                          gzip       chunks
/                               12.16 kB  7: head, home, main, qat, routes, shell, tabs
/products/:id                   13.94 kB  10: catalog, detail, head, load, main, qat, routes, shell, tabs, view
/checkout                       11.92 kB  7: checkout, form, head, main, qat, routes, shell

chunks, and the rule that placed each module (entry · split · own · merged · route-set · package)
home                             1.17 kB  split
    merged    src/components/likes.qx  → into src/pages/home.qx
    split     src/pages/home.qx
form                             1.13 kB  route-set
    route-set @qat/form/dist/chunk-5W73D4DT.js
qat                              7.17 kB  package
    package   9 modules of qat, @qat/router, @qat/store
…
```

## Exact route sets

A module's *route set* is the set of split points (entries, `page()`, `layout()`, `lazy()`,
`remote()`) whose static imports reach it. `compress` places every module by one of six rules, in
this order, and `--analyze` names the one it used:

| rule | what goes there |
|---|---|
| `entry` | index.html's module script (or a federation expose): its own chunk |
| `split` | a `page()`/`layout()`/`lazy()`/`remote()` target: its own chunk |
| `package` | a package's modules of one route set are one unit (`qat` and `@qat/*` count as one package) |
| `own` | a module (or unit) of 3 kB or more, minified: its own chunk |
| `merged` | under 3 kB: merged into its most common requester among the modules of the *same* route set |
| `route-set` | under 3 kB with no requester of its set: one chunk per route set |

A module the entry loads is loaded on every route, so it counts once (with the entry). Merging
never adds a module to a route that does not need it (only requesters with the same set qualify),
modules of one import cycle stay together, and no merge creates a cycle between chunks. The result
is checked: the build compares Rolldown's chunks with the plan, and the shop's and the scale app's
Playwright suites check every route against the network — each opened directly loads exactly its
set, nothing else, every chunk of it preloaded, none fetched twice.

## Content addressing

Chunks import each other by stable names (`import "./tabs.js"`), and index.html's import map maps
each stable URL to the file named by the hash of that chunk's bytes:

```html
<script type="importmap">{"imports":{"/assets/tabs.js":"/assets/tabs-Ab3dE9xY.js",…},"integrity":{…}}</script>
```

A chunk's bytes therefore never contain another chunk's hash: a change to one module re-addresses
the one chunk that holds it, its importers keep their names, and a returning visitor downloads that
chunk again and nothing else (the scale app: 0.11 % of its JavaScript after editing a leaf
component, against 99.4 % before — [scale](scale.md#compress)). When a route's page is imported,
its whole set is preloaded at once: `import("./p1.js")` is compiled to
`__qatP([0,3],()=>import("./p1.js"))`, which adds a `<link rel="modulepreload">` (with the file's
integrity) for each chunk of the set not loaded yet. A federated app keeps hashed file names in its
chunks' imports (its import map is built at boot, and a remote's chunks load from another origin).

## Incremental builds

`compress` keeps a cache in `node_modules/.qat/compress/` (one file): each module's compile result
and the runtime facts read from it, keyed by its source and the compiler's version and build. A
second build compiles only the modules whose source changed, skips the scan pass when the app uses
the same runtime units as last time (it checks that after the build, and builds again if not),
and writes only the files whose bytes changed — unchanged chunks keep their names. What the build
no longer produces is removed from `dist/`.

```sh
qat compress --no-cache   # a full build (the cache is written again)
```

The cache is safe to delete at any time, and a damaged one is ignored: the next build is a clean
one, with the same output (tested).

## The report and the regression gate

Every build writes `dist/report.json` (`$schema: https://qat.dev/schema/report/v1.json`): per
route, its chunk set, its gzip size and budget, the runtime units its modules use (core trimming),
its dependencies (`name@version`), its i18n keys (literal `t('…')` calls of an imported `t`) and
the env names it reads; per chunk, its file, sizes and rule; per module, its chunk and rule.

```sh
qat compress --compare prev/report.json --fail-on size,deps,budget
qat compare base/report.json dist/report.json --markdown
```

After a build, `compress` prints what changed against `--compare` (by default the last build's
report): size deltas per route, the runtime units a change brings in (“this change brings `portal`
into 12 routes, +80 B each”), new dependencies, budgets crossed, i18n keys lost. `--fail-on` makes
the exit code 1 when a route grew (`size`), a dependency is new (`deps`) or a route is over its
budget (`budget`). `qat compare` diffs two existing reports (`--markdown` for a pull-request
comment). `node_modules/@qat/toolchain/templates/github/qat-report.yml` is a GitHub Action that builds a pull request's base and head and posts that
diff as one comment, updated on each push.

## Deterministic, provable output

The same source and the same toolchain write the same bytes, in any directory and on Linux or
macOS: no timestamps, file and module order fixed, hashes made from content only, every path in
the output relative to the app (`scripts/ci/deterministic.mjs` builds an app twice in two fresh
directories and diffs; CI runs it on both systems and diffs them too).

`dist/proof.json` (`$schema: https://qat.dev/schema/proof/v1.json`) records the source commit,
the toolchain and compiler versions, the lockfile's SHA-256 and every output file's hash:

```sh
qat compress --sign keys/release.pem   # ed25519 (openssl genpkey -algorithm ed25519)
qat verify dist/proof.json --key keys/release.pub.pem
```

`qat verify` checks every file of the build against the proof (a changed, added or missing file
fails) and, with `--key`, that the proof was signed by that key.

## The production size while you work

`qat dev` shows, in a corner of the page, what the current route costs in production — “this
route: 13.9 kB in production, budget 15.0 kB, 10 chunks” — and `__qat.explain().production` has
the details (each chunk, its size and rule). It is computed from the compiler's module graph with
the same plan as `compress`, without bundling: the app's modules are compiled and measured as
`compress` would ship them, packages as the last `qat compress` shipped them. It updates after
each navigation and each hot update.

## Streaming output (deferred)

`compress --stream` (writing each route's chunks as soon as they are final, for adapters that
upload route by route) is not built. The adapter interface, `createHandler({ app, template, … })`,
serves a finished `dist/`; nothing consumes a partial one, and chunk names are only final once
every chunk is hashed. It waits for an adapter that uploads as it goes.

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

## Machine-readable files

Every JSON file and `--json` output Qat writes starts with its schema and version:

```json
{ "$schema": "https://qat.dev/schema/csp/v1.json", "version": 1, "policy": "default-src 'self'; …" }
```

| File or output | Written by | Schema |
|---|---|---|
| `qat.json` | `qat federate`, `qat dev` | `qat` |
| `dist/env.json`, `csp.json`, `audit.json`, `core.json`, `manifest.json` | `qat compress` | `env`, `csp`, `audit`, `core`, `manifest` |
| `dist/report.json`, `dist/proof.json` | `qat compress` | `report`, `proof` |
| `dist/server/routes.json`, `dist/server/cache.json` | `qat compress` (server routes) | `routes`, `cache` |
| `qat check --json`, `check --unused --json`, `explain --json`, `env --json` | the CLI | `check`, `unused`, `explain`, `variables` |
| the `@qat/vitals` beacon | the browser | `vitals` (versioned by its `v`) |

The schemas ship in `@qat/schemas` (`@qat/schemas/schemas/<name>/v<n>.json`). Read a file through
`readManifest`: it takes any version ever written, including the unversioned files from before
schemas (v0), and returns the current shape, validated. A file from a newer Qat is refused.

```js
import { readManifest, validate } from '@qat/schemas'

const remote = readManifest(await (await fetch('https://pay.example/qat.json')).json(), 'qat')
validate(JSON.parse(readFileSync('dist/csp.json', 'utf8'))) // [] when valid
```

`qat.json` and `proof.json` may be signed (ed25519): `qat federate --sign key.pem` adds a
`signature` over the file's canonical JSON. `qat verify dist/qat.json --key public.pem` checks
the schema and that signature. Make a key with `openssl genpkey -algorithm ed25519 -out key.pem`
and its public half with `openssl pkey -in key.pem -pubout -out public.pem`.
