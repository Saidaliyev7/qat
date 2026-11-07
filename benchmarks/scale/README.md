# Scale test (Phase 5)

A generated app of about 100,000 lines — 1,000 routes, 300 components, one store — and the
measurements the owner's Phase 5 targets name. Results and the decision they led to:
[docs/scale.md](../../docs/scale.md).

```sh
node generate.js            # → app/ (deterministic; --routes, --components)
node measure.js --label x   # dev cold start, HMR leaf/shared, compress, check → results/x.json
node vscode.mjs             # LSP completion latency in a real VS Code on a 2,000-line .qx
node compress.mjs --label x # compress (Phase 7b): re-download after an edit (leaf, shared, store),
                            # incremental timings (clean, no change, one file) → results/x.json
                            # (--qat <bin/qatjs.js>: another toolchain, for "before" numbers)
node route-sets.mjs         # after `qatjs compress app`: sampled routes against the network in Chrome
node graph.mjs --base <bin/qatjs.js> --label x
                            # the program graph's cost (Phase 8 B1): compress against a toolchain
                            # without it (clean, no change, one file: leaf, shared, store), dev's
                            # per-transform cost, graph.json's size and the route slices'
node graph.mjs --only slices --runs 5 --label x
                            # what each build writes for the graph (D207: slices name chunks, the
                            # index maps chunk → part): clean, no change, one file (leaf, shared,
                            # a new state in the shared header), files written and time
```

`results/phase-*.json` are kept; other results are ignored.

SSR at scale (Phase 7b): `node generate.js --ssr && node measure-ssr.js --label phase-7b` — server
render, seeds, resume in Chrome and memory per request in server and island modes →
`results/phase-7b-ssr.json`; the table is in docs/scale.md. Phase 8 adds `/big/async` (a deferred
load pending when the page is written) and `--only render` (render and seeds, no memory or
Chrome); its run is `results/phase-8-ssr.json`.
