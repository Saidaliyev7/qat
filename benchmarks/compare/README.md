# Qat beside seven other frameworks

One app, written eight times — Qat, React, Preact, Solid, Vue, Svelte, Angular, Qwik — each with
its framework's own recommended pieces, each passing the same Playwright suite; and the official
js-framework-benchmark for the same eight. What follows is what was measured on 2026-11-28, what
it shows, and what it does not. `SPEC.md` is the app; `measure/` is every script; `results/` is
their output.

## What is compared, and with what

| | routing | data | forms | shared state | build |
|---|---|---|---|---|---|
| Qat 0.9.0-rc.2 | `@qatjs/router` | `load()` | `@qatjs/form` | `@qatjs/store` | `qatjs compress` |
| React 19.3.1 | react-router 8.5.1 | @tanstack/react-query 5.107.1 | react-hook-form 7.92.0 | zustand 5.1.0 | Vite 8.3.8 |
| Preact 11.2.0 | preact-iso 2.12.2 | a hook written for it | written for it | @preact/signals 2.11.4 | Vite 8.3.8 |
| Solid 1.9.19 | @solidjs/router 1.0.3 | the router's `query` + `createAsync` | written for it | a signal | Vite 8.3.8 |
| Vue 3.5.45 | vue-router 5.5.1 | a composable written for it | written for it | pinia 4.1.0 | Vite 8.3.8 |
| Svelte 5.57.3 | SvelteKit 3.2.0 (a single-page app, adapter-static) | SvelteKit's `load` | written for it | a `$state` module | Vite 8.3.8 |
| Angular 22.2.6 | @angular/router | `resource()` | reactive forms | a signal service | Angular CLI 22.2.7 |
| Qwik 1.20.4 | Qwik City (a static site, one page an item) | asked for in the browser | written for it | context | Vite 7.3.8 |

Every release is the newest that was at least two weeks old (`npm install --before=2026-11-14
--ignore-scripts`). Where a framework's documentation names no library for a thing — forms in
Preact, Solid, Vue, Svelte and Qwik; data in Preact and Vue — it was written by hand, and its
lines are counted as the app's.

All eight are served the same way: built files from one server (`shared/serve.mjs`) that also
answers the API, compressed with brotli. Nothing renders on a server at request time — a deployment
every one of them supports, and not the one Qwik, SvelteKit, Angular or Qat's own server modes
are at their best in.

<!-- measured -->

### What is sent (brotli, bytes on the wire)

|  | JavaScript, first visit | JavaScript, whole app | everything, whole app | requests, first visit | JavaScript to parse |
|---|--:|--:|--:|--:|--:|
| Preact | 12.7 kB | 14.1 kB | 15.3 kB | 4 | 36.5 kB |
| **Qat** | 16.0 kB | 16.0 kB | 18.5 kB | 15 | 30.2 kB |
| Solid | 17.3 kB | 20.3 kB | 21.5 kB | 5 | 53.1 kB |
| Vue | 36.3 kB | 38.0 kB | 39.2 kB | 4 | 106.0 kB |
| Svelte | 36.7 kB | 38.9 kB | 40.4 kB | 16 | 97.4 kB |
| Qwik | 38.5 kB | 40.2 kB | 202.2 kB | 526 | 86.1 kB |
| Angular | 74.2 kB | 85.2 kB | 86.6 kB | 6 | 303.8 kB |
| React | 95.4 kB | 107.9 kB | 109.1 kB | 4 | 390.7 kB |

### A first visit on a slow phone (4x slowdown, slow 4G: 1.6 Mbit/s, 150 ms, HTTP/2; median of 9, ms)

|  | first paint | largest paint | 500 rows there | main thread blocked |
|---|--:|--:|--:|--:|
| Preact | 436 (428–440) | 856 (844–868) | 813 (805–829) | 0 (0–0) |
| Solid | 468 (460–468) | 856 (848–864) | 818 (809–823) | 0 (0–0) |
| **Qat** | 476 (468–488) | 880 (872–884) | 835 (828–841) | 0 (0–0) |
| Vue | 576 (572–584) | 988 (980–992) | 947 (940–950) | 16 (12–18) |
| Qwik | 220 (212–232) | 1088 (1080–1100) | 1044 (1039–1057) | 40 (38–43) |
| Angular | 776 (768–784) | 1228 (1216–1232) | 1186 (1175–1191) | 44 (39–85) |
| Svelte | 1344 (1336–1356) | 1344 (1336–1356) | 1268 (1261–1283) | 52 (50–57) |
| React | 876 (868–1132) | 1320 (1304–1580) | 1279 (1265–1538) | 1 (1–4) |

### Using the catalog (4x slowdown; from the event to the frame that shows its result; median of 15, ms)

|  | a letter typed | the letter deleted | sorted by price | one favorite | the first of each in a page |
|---|--:|--:|--:|--:|--:|
| **Qat** | 11 | 10.6 | 31.4 | 14.5 | 7.8 / 11.2 / 32.9 / 38.7 |
| React | 11.9 | 11.9 | 30.8 | 14.9 | 9 / 10.9 / 31.5 / 43 |
| Solid | 12.4 | 11.9 | 30.2 | 15.1 | 11.5 / 11.4 / 26.9 / 37.6 |
| Svelte | 12.4 | 10.3 | 29.6 | 14.6 | 7.6 / 8.7 / 29 / 37.8 |
| Preact | 12.8 | 12 | 31 | 14.7 | 10.4 / 9.7 / 31 / 39.6 |
| Vue | 14.3 | 19.9 | 34.9 | 14.8 | 22 / 21.9 / 35.3 / 43.5 |
| Angular | 27.9 | 21 | 34.7 | 32.4 | 17.7 / 21.8 / 46.4 / 57.3 |
| Qwik | 44.2 | 37.3 | 41.9 | 33 | 43.4 / 43.5 / 39.2 / 55.5 |

### What was written, and what is installed

|  | lines of app code | characters | files | configuration | direct dependencies | packages installed | node_modules |
|---|--:|--:|--:|--:|--:|--:|--:|
| Svelte | 146 | 3972 | 10 | 5 lines in 2 files | 5 | 79 | 41 MB |
| **Qat** | 189 | 4299 | 10 | none | 6 | 273 ¹ | — |
| Vue | 200 | 5563 | 10 | 3 lines in 1 files | 5 | 112 | 56 MB |
| Solid | 201 | 5020 | 7 | 3 lines in 1 files | 4 | 107 | 53 MB |
| Preact | 218 | 5721 | 8 | 3 lines in 1 files | 5 | 124 | 54 MB |
| Qwik | 219 | 6151 | 8 | 21 lines in 4 files | 4 | 239 | 109 MB |
| Angular | 224 | 6384 | 9 | 25 lines in 2 files | 12 | 363 | 231 MB |
| React | 227 | 5561 | 9 | 3 lines in 1 files | 8 | 58 | 53 MB |

¹ Qat is not installed from a registry here: the count is what its packages name in this workspace.


### Each one's own tools (median of 5, ms)

|  | build, nothing kept | build, again | dev server to the page, first | again | an edit shows in | what was typed is kept | the page reloads |
|---|--:|--:|--:|--:|--:|--:|--:|
| **Qat** | 257 | 122 | 220 | 202 | 29 | yes | no |
| Vue | 185 | 184 | 364 | 312 | 146 | yes | no |
| Preact | 175 | 173 | 411 | 341 | 55 | no | no |
| React | 168 | 168 | 412 | 368 | 64 | yes | no |
| Solid | 263 | 264 | 441 | 366 | 60 | no | no |
| Qwik | 1825 | 1762 | 819 | 806 | 220 | no | yes |
| Svelte | 1401 | 1377 | 988 | 873 | 161 | no | no |
| Angular | 1220 | 1013 | 1382 | 1140 | 214 | yes | no |

<!-- /measured -->

### The official js-framework-benchmark (keyed; `benchmarks/official/results/2026-11-28.md`)

Factor against the fastest, as the harness computes it (1.00 is the best):

| | Qat | Solid | Svelte | Vue | Preact | React | Angular | Qwik |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| duration, weighted geometric mean | **1.02** | 1.04 | 1.07 | 1.19 | 1.28 | 1.41 | 1.69 | 3.70 |
| memory, geometric mean | 1.08 | **1.01** | 1.16 | 1.55 | 3.00 | 2.03 | 1.85 | 3.63 |
| compressed size | 5.4 kB | **4.5 kB** | 9.7 kB | 23.3 kB | 8.3 kB | 51.4 kB | 33.8 kB | 30.6 kB |
| first paint | 55 ms | 49 ms | 48 ms | 104 ms | 54 ms | 238 ms | 150 ms | **46 ms** |

The implementations are the harness's own at its pinned commit (so their versions are older than
the app's above: Solid 1.9.3, Svelte 5.42.1, Preact 11.0.0, Qwik 1.11.0), Qat's is this
repository's. One run, the harness's default iterations, on a machine that was in use.

## What the numbers say

**Where Qat is ahead**

- *Against React, on everything measured.* 6.7 times less JavaScript for the same app (16.0 kB
  against 107.9), the catalog there a third sooner on a slow phone (835 ms against 1,279), 1.4
  times faster in the benchmark and 6.7 times in its row swap, half the memory, an edit on the
  screen in 29 ms against 64, and 17 % fewer lines with no configuration file.
- *Its own tools.* The dev server has the page in Chrome in 220 ms; the next is Vue's at 364. An
  edit shows in 29 ms; the next is Preact's at 55 — and what was typed in the page is still there,
  which it is not after an edit in Preact, Solid, Svelte or Qwik.
- *No configuration.* It is the only one of the eight with no file of configuration at all.
- *Speed, with Solid and Svelte.* First in the benchmark's weighted mean in this run (1.02
  against Solid's 1.04, Svelte's 1.07), first in five of its nine rows. Those three are one
  class: the gaps between them are one to four percent, inside what one run on a machine in use
  can tell apart. Selecting a row is the exception: 3.9 ms against Solid's 5.4.
- *Everything is in it.* Router, data, forms and a persisted store are Qat's own, typed together;
  in five of the other seven the form's validation was written by hand, in three the data loading.

**Where Qat is not ahead**

- *Preact sends less.* 14.1 kB against Qat's 16.0 for this app, and its first paint on a slow
  phone is 40 ms sooner (436 against 476). Qat's 16 kB hold a router with typed routes, a cache
  for data, constraint validation and a persisted store; Preact's 14 hold a router and signals,
  and the rest was written by hand. Smaller is still smaller.
- *Solid's benchmark build is smaller.* 4.5 kB against 5.4, and its memory is 7 % less. In
  October's trial run both were 4.5 kB: Qat's core has grown since (4,194 B on 2026-11-27, 4,680
  now), with fixes for inputs that broke it.
- *Svelte is shorter.* 146 lines against Qat's 189 for the same app.
- *Qwik paints first.* 220 ms: its page arrives as HTML. (It then takes the longest to answer a
  key — 44 ms against 11 — and asked for 526 files, one for each row's link.) Qat has server
  modes that send HTML too; they were not what was measured.
- *A cold build.* Vite 8 builds the React, Preact and Vue apps in about 170 ms; `qatjs compress`
  takes 257 with nothing kept (122 with its cache).
- *What it installs.* 273 packages for Qat's toolchain, counted in this workspace; React's app
  installs 58.
- *In an app of this size, nobody is slow.* A letter typed into the search box is on the screen
  in 11 to 15 ms in six of the eight. The benchmark's differences are real and are a thousand
  rows at a time.

**What was found on the way, and fixed**

The first measurement had Qat's first paint on a slow phone at 636 ms — behind Preact, Solid and
Vue, with fewer bytes than two of them. The build named, in the page, the entry and what it
imports; a route's layout and page were found only when the route table had run: three round
trips one after another. The build now asks for the route's own files as the page arrives
(D359): 636 → 476 ms, and the catalog there in 835 instead of 999.

## What this does not show

- **Whether an AI agent gets Qat right more often** — the claim Qat makes that the others do not.
  `benchmarks/agent-benchmark` measures it; it runs agents, and was not run here.
- **A large app.** Eight pages' worth of code is where a framework's fixed cost shows most and its
  cost per component least. React's 108 kB would be a smaller share of a large app; so would
  Qat's advantage.
- **Rendering on a server**, streaming, resuming, islands — where Qwik, SvelteKit, Angular and
  Qat's own modes differ most.
- **Other engines and machines.** Chrome 158 on one Apple M3 Pro. Not Safari, not Firefox, not a
  real phone: "a slow phone" is Chrome with its CPU slowed four times and its network throttled.
- **An idle machine.** The machine was in use. A difference under five percent between two
  frameworks should be read as none.
- **The ecosystem.** Libraries, people who know it, answers already written, years in
  production: React has all of them and Qat, unreleased, has none. No measurement here weighs
  that, and for most teams it weighs most.
- **The author.** Each app was written by the same author, who knows Qat best. Each follows its
  framework's documentation and passes the same suite; someone who writes Svelte or Angular every
  day might write theirs shorter or faster.

## Running it

```sh
# each app: npm install --before=2026-11-14 --ignore-scripts, then its build (apps/<name>/package.json)
cd e2e && APP=react npx playwright test          # the suite, for one implementation
node measure/bytes.mjs && node measure/load.mjs && node measure/interact.mjs
node measure/code.mjs && node measure/tooling.mjs
node measure/report.mjs                          # the tables above, from results/*.json
bash ../official/run.sh --frameworks qat,solid,svelte,vue,react-hooks,react-compiler-hooks,angular-cf-signals-nozone,preact-signals,qwik
```
