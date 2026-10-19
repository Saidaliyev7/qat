# Shipping: `qat compress`, `qat preview`

```sh
qat compress
qat preview --port 4180
```

`qat compress` builds `dist/` with Rolldown, from the same compiler output `qat dev` serves:

- **Chunks follow the routes.** Every `page()` (and `remote()`) is a dynamic import, so each page is
  its own chunk; `qat` and the `@qat/*` packages share one chunk; the rest is split by what imports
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

On examples/shop: 15 chunks in 0.1–0.4 s, 10.4 kB gzip of JavaScript for the first route; a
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

`qat preview` serves `dist/` as it would be deployed: hashed files cached forever, `index.html` for
any other path (the router takes it from there), CORS headers (a federation remote's files load
from other origins).

`qat federate` is `qat compress` for an app with `qat.federate.js`: exposes as entries, the shared
packages built once, and `qat.json` — see [federation](federation.md).
