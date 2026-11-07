# Method: the official js-framework-benchmark run

This directory runs the **official** [krausest/js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)
harness, unchanged, for Qat and six reference implementations (five frameworks, React in two builds),
all keyed, on this machine. Its result is
the number we publish (DECISIONS D5). Our own harness, `benchmarks/js-framework-benchmark`, stays the
CI gate against SolidJS.

Nothing leaves this machine (D116): the script downloads the harness and npm packages, and never
pushes, opens a pull request or publishes. Qat's implementation is not submitted upstream.

## What runs

| | |
|---|---|
| Harness | `krausest/js-framework-benchmark` @ `3ab4ceaf5591771228f83fb5161b9fda7e15934d` (master, 2026-10-17, "Merge branch 'merge-pr-2126'") |
| Runner | `webdriver-ts/dist/benchmarkRunner.js`, its default runner (puppeteer), Chrome headless (`--headless`; `--headed` for a window) |
| Benchmarks | The harness defaults: CPU 01–09, memory 21 (ready), 22 (run), 25 (create/clear ×5), size 41 (uncompressed), 42 (brotli), 43 (first paint). Startup (lighthouse, 30) is not in the default set, so it does not run. |
| Iterations | The harness defaults: 15 per CPU benchmark (select row: 25), 1 per memory benchmark, 1 for size |
| Table | The harness's `createResultJS` (`webdriver-ts/results.json`, and the results app at `/webdriver-ts-results/dist/index.html`). Our JSON and Markdown are computed from `results.json` the way the results app computes its table (see below). |

### Frameworks (all `frameworks/keyed/…`)

| name | harness dir | version (package-lock) | why this variant |
|---|---|---|---|
| qat | `qat` (ours, copied in) | the workspace's (0.9.0-rc.1) | the `.qx` app, built by `qatjs compress` |
| solid | `solid` | solid-js 1.9.3 | the only plain Solid one (`solid-store` uses stores) |
| svelte | `svelte` | svelte 5.42.1 | Svelte 5 with runes (`$state`); `svelte-classic` is the Svelte 4 syntax on Svelte 5 |
| vue | `vue` | vue 3.5.39 | Vue 3 SFC + vite, the plain keyed variant (not jsx, vapor or pinia) |
| react-hooks | `react-hooks` | react 19.2.0 | the **React hooks build**: `useReducer` + `memo`, no compiler; the latest React present |
| react-compiler | `react-compiler-hooks` | react 19.0.0, babel-plugin-react-compiler 19.0.0-beta-37ed2a7-20241206 | the **React Compiler build**: the harness's own React Compiler implementation (plain `useState` hooks, no `memo`: the compiler memoizes), webpack + babel with the compiler plugin (`compilationMode: "infer"`) |
| angular | `angular-cf-signals-nozone` | @angular/core 22.2.2 | the latest Angular present: control flow, signals, zoneless |

The versions are the ones the harness's lockfiles pin; the harness reads them from
`package-lock.json` (`frameworkVersionFromPackage`), and so does our table.

The two React columns are two builds, and each table names its build (the `build` column of the
framework list, and `build` in the JSON). They differ in more than the compiler: `react-compiler-hooks`
pins React 19.0.0 where `react-hooks` has 19.2.0, and its app is written for the compiler (no
`memo`, `useState`). Both are the harness's own directories at the pinned commit, used as they are:
the compiler variant was already there, so none was written here.

## How Qat is built and wired in

The source lives here, at `frameworks/keyed/qat/`, laid out as the harness expects:

- `package.json` — the `js-framework-benchmark` block: `frameworkVersionFromPackage: "qat"` (the
  harness reads the version from `package-lock.json`), `customURL: "/dist"` (the page is
  `frameworks/keyed/qat/dist/index.html`, as for `vue`), `includeInBuild: "dist"`, and
  `build-prod`.
- `index.html` — the page `qatjs compress` builds from; it links the harness's shared
  `/css/currentStyle.css` (bootstrap) like every implementation.
- `src/app.qx`, `src/button.qx`, `src/main.js` — the idiomatic `.qx` app of
  `benchmarks/js-framework-benchmark/src/qat-qx` (only the data import path and the `<h1>`
  differ). `src/data.js` is krausest's row generator (ids from 1, the same word lists).
- `package.json#qat.base` is `"./"`: the harness serves the page under
  `/frameworks/keyed/qat/dist/`, so `qatjs compress` writes relative URLs (`./assets/…`, the import
  map's integrity keys too; docs/compress.md, "Serving from a subdirectory"). The harness's shared
  `/css/currentStyle.css` is not a file of the app, so it stays as written.

Qat is not on npm, so `run.mjs` **vendors** it: it runs `pnpm install && pnpm build` in this repo,
then `pnpm pack` for `packages/qat`, `compiler`, `language`, `toolchain`, `server`, `resume`, `load`
and `router` into `frameworks/keyed/qat/vendor/` in the harness checkout, named without their
version (`vendor/qat-compiler.tgz`). `package.json` depends on them as `file:vendor/<name>.tgz` (`qat`
a dependency; the rest dev dependencies: the toolchain depends on `@qatjs/server` and `@qatjs/resume`,
and they on `@qatjs/load` and `@qatjs/router`), so no `@qatjs` package ever comes from a registry, `npm
install` installs what `npm install qat` would once it is published, and the rest (rolldown,
oxc-parser, lightningcss, …) comes from npm.
The Qat directory uses `npm install` rather than `npm ci`: the tarballs' integrity hashes change
with every build, so the lockfile is written at install time (the harness needs it to exist and
reads the version from it). `build-prod` is `qatjs compress`: Rolldown,
minified, content-hashed, two chunks (`qat` as the shared chunk, the app), SRI and `modulepreload`
in `index.html`, about 4.9 kB gzip of JS.

To try it by hand in a harness checkout: copy `frameworks/keyed/qat` in, create `vendor/` with
the eight tarballs, then `npm install --ignore-scripts && npm run build-prod` there.

**Install scripts:** every install `run.mjs` runs is `--ignore-scripts` — the harness root's
`npm ci`, each reference implementation's `npm ci` (from its own lockfile) and Qat's `npm install`
— since the packages are external code. Their code runs only in their own build step
(`npm run build-prod`). The harness's `npm run install-local` (webdriver-ts, the results app, the
server) is the harness's own process and runs as it is.

## How the numbers are computed

As the official results app does (`webdriver-ts-results/src/Common.ts`, `store.ts`):

- CPU: the "total" duration of each run (from the Chrome trace: the click to the end of the last
  paint/commit). Memory: `performance.measureUserAgentSpecificMemory()` after a forced GC, in MB.
  Size: the bytes the page loaded (uncompressed, brotli), in kB, and first paint in ms.
- Per framework and row: mean, median, 95% confidence interval `1.959964 · sd / √n` (sample sd).
- `factor` = the framework's **median** / the fastest median among the seven (the results app's
  default display mode is the median). Both `mean` and `median` are in the JSON.
- `geometricMean` = the weighted geometric mean of the CPU factors with the official weights
  (0.643, 0.561, 0.564, 0.193, 0.132, 0.528, 0.564, 0.551, 0.423 for rows 01–09).
  `geometricMeanByType` adds memory and size (unweighted, as the app shows them).

The output: `examples/docs/data/benchmark.json` (the shape the docs site reads) and
`benchmarks/official/results/<date>.md` + `<date>.json`. A smoke run writes
`results/smoke-<date>.{md,json}` and never touches `examples/docs/data`.

## Machine

Apple M3 Pro (11 cores, 18 GB), macOS 27.0.1, Chrome 155.0.8059.85 (the installed Google Chrome),
Node 24.22.0 for the run (the Angular CLI needs ≥ 22.22.3 or ≥ 24.15; Qat needs ≥ 22.12). The JSON
records the machine, the Chrome version and the load average at start; a run is only meaningful
when nothing else is using the CPU.

## How to rerun

On an **idle** machine, with Google Chrome installed, from the repo root:

```sh
bash benchmarks/official/run.sh               # clone, install, build all seven, run, table
```

`run.sh` runs `run.mjs` with Node 24 through nvm when nvm is installed; without nvm, run
`node benchmarks/official/run.mjs` with Node ≥ 24.15 (or ≥ 22.22.3). Both take the same options.

This clones the harness at the pinned commit into `$TMPDIR/qat-jfb-3ab4ceaf` (`--dir` to choose),
installs it, builds all seven, runs the benchmark and writes the table. Expect about 40–50 minutes on
the machine above: setup (clone, installs, seven builds) a few minutes, the bench step about 30
(estimated from the smoke run: 8.4 min at 1 iteration, of which memory is ~5 min and does not
grow; each further CPU iteration costs ~1.3 s per framework and row). The bench step prints its
duration and the JSON records it. Useful options:

```sh
bash benchmarks/official/run.sh --smoke                 # 1 iteration: proves the pipeline
bash benchmarks/official/run.sh --skip-install          # reuse an installed checkout
bash benchmarks/official/run.sh --benchmark 01_,07_     # a subset of rows
bash benchmarks/official/run.sh --table-only            # recompute the table from existing results
bash benchmarks/official/run.sh --headed                # a visible window, like the official runs
```

The official results table of the run: `http://localhost:8080/webdriver-ts-results/dist/index.html`
while the harness server runs (`cd <harness> && npm start`).

## How this differs from our CI harness

| | `benchmarks/official` (this) | `benchmarks/js-framework-benchmark` (CI gate) |
|---|---|---|
| Harness | krausest's webdriver-ts, unchanged | our `bench.js` (Playwright) |
| Frameworks | Qat, Solid, Svelte 5, Vue, React (hooks; React Compiler), Angular | Qat (raw API, `.qx`, `.tsx`), Solid |
| Timed | Chrome trace: the click event to the end of the paint (layout and paint included) | in-page `performance.now()` around the click plus a forced layout; paint excluded |
| CSS | the real bootstrap 3 (`/css/currentStyle.css`) | a small stand-in |
| Qat build | `qatjs compress` (Rolldown, 2 chunks, SRI, modulepreload), from packed tarballs | esbuild, one bundle, from the workspace |
| Solid build | the harness's (rollup + babel, solid-js 1.9.3) | esbuild + babel-preset-solid, solid-js 1.9.x |
| Statistic | median (factor), mean, 95% CI; weighted geometric mean | median, budget ratios vs. Solid |
| Memory | `measureUserAgentSpecificMemory`, 1 sample | `Runtime.getHeapUsage`, 5 samples |
| Purpose | the published comparison | the per-commit gate (≤ 1.05× Solid) |

## Limits

- One machine, one Chrome; the official site runs on a different machine and Chrome, so absolute
  numbers are not comparable with the published tables, only the factors within one run.
- Headless by default (the task asks for it; the harness supports it). The official published runs
  are headed; the harness README notes that paint events may be skipped when the window is hidden.
  `--headed` matches the official setup.
- Memory and size are 1 sample each (the harness defaults).
- `qatjs check` is not run on this copy of the app (it has no node_modules or bootstrap stylesheet
  outside the harness); the same source is checked in the CI bench job
  (`benchmarks/js-framework-benchmark/src/qat-qx`). The harness's own `isKeyed` check (keyed
  behaviour and HTML identical to vanillajs) runs before every bench.
- `results/smoke-2026-10-20.{md,json}` is a 1-iteration smoke run on a busy machine (load average
  ~10): it proves the pipeline and is not a result. `results/smoke-2026-10-21.{md,json}` is the
  same with seven frameworks (both React builds), the relative-URL build and `--ignore-scripts`
  installs, also on a busy machine: a smoke run, not results.
- The harness's root `npm ci` fails on an upstream peer conflict in its lint devDependencies
  (eslint 10 vs. eslint-plugin-react); `run.mjs` uses `--legacy-peer-deps` there. It does not touch
  any framework's install.
