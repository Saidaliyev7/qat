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
| **Qat** | 15.1 kB | 15.1 kB | 17.4 kB | 13 | 29.9 kB |
| Solid | 17.3 kB | 20.3 kB | 21.5 kB | 5 | 53.1 kB |
| Vue | 36.3 kB | 38.0 kB | 39.2 kB | 4 | 106.0 kB |
| Svelte | 36.7 kB | 38.9 kB | 40.4 kB | 16 | 97.4 kB |
| Qwik | 38.5 kB | 40.2 kB | 202.2 kB | 526 | 86.1 kB |
| Angular | 74.2 kB | 85.2 kB | 86.6 kB | 6 | 303.8 kB |
| React | 95.4 kB | 107.9 kB | 109.1 kB | 4 | 390.7 kB |

### A first visit on a slow phone (4x slowdown, slow 4G: 1.6 Mbit/s, 150 ms, HTTP/2; median of 9, ms)

|  | first paint | largest paint | 500 rows there | main thread blocked |
|---|--:|--:|--:|--:|
| Preact | 432 (428–448) | 844 (844–868) | 806 (804–827) | 0 (0–0) |
| Solid | 468 (456–476) | 856 (848–876) | 816 (809–838) | 0 (0–0) |
| **Qat** | 472 (456–476) | 868 (856–876) | 824 (811–834) | 0 (0–0) |
| Vue | 576 (568–588) | 988 (972–1004) | 947 (932–964) | 12 (10–19) |
| Qwik | 220 (212–236) | 1084 (1068–1088) | 1041 (1028–1048) | 40 (35–42) |
| Angular | 768 (764–776) | 1212 (1212–1228) | 1174 (1173–1188) | 39 (37–73) |
| Svelte | 1332 (1320–1340) | 1332 (1320–1340) | 1260 (1250–1267) | 48 (47–48) |
| React | 880 (868–1132) | 1316 (1304–1576) | 1275 (1263–1531) | 0 (0–1) |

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
| Svelte | 146 | 3972 | 10 | 5 lines in 2 files | 5 | 79 | 49 MB |
| **Qat** | 189 | 4299 | 10 | none | 6 | 124 ¹ | 88 MB |
| Vue | 200 | 5563 | 10 | 3 lines in 1 files | 5 | 112 | 58 MB |
| Solid | 201 | 5020 | 7 | 3 lines in 1 files | 4 | 107 | 53 MB |
| Preact | 218 | 5721 | 8 | 3 lines in 1 files | 5 | 124 | 54 MB |
| Qwik | 219 | 6151 | 8 | 21 lines in 4 files | 4 | 239 | 109 MB |
| Angular | 224 | 6384 | 9 | 25 lines in 2 files | 12 | 363 | 231 MB |
| React | 227 | 5561 | 9 | 3 lines in 1 files | 8 | 58 | 58 MB |

¹ Qat is not on a registry: its packages are packed as they would be published and installed from the tarballs. "Packages installed" is what each lockfile names, every platform's build of a native tool among them (72 of Qat's 124); `node_modules` is what one machine gets.


### Each one's own tools (median of 5, ms)

|  | build, nothing kept | build, again | dev server to the page, first | again | an edit shows in | what was typed is kept | the page reloads |
|---|--:|--:|--:|--:|--:|--:|--:|
| **Qat** | 235 | 99 | 208 | 197 | 29 | yes | no |
| Vue | 182 | 181 | 363 | 309 | 142 | yes | no |
| Preact | 171 | 169 | 407 | 339 | 144 | no | no |
| React | 166 | 166 | 415 | 365 | 47 | yes | no |
| Solid | 258 | 250 | 435 | 366 | 162 | no | no |
| Qwik | 1738 | 1713 | 799 | 807 | 257 | no | yes |
| Svelte | 1335 | 1330 | 983 | 846 | 161 | no | no |
| Angular | 1210 | 984 | 1374 | 1130 | 214 | yes | no |

### The catalog rendered at build, and in the browser (4x slowdown, slow 4G: 1.6 Mbit/s, 150 ms, HTTP/2; median of 9)

|  | first paint | 500 rows there | a letter typed at once: its result | main thread blocked | the document | JavaScript | everything | requests |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| **Qat, static** | 248 | 256 | 501 | 13 | 14.6 kB | 15.9 kB | 30.6 kB | 9 |
| Qwik, static | 248 | 344 | 730 | 30 | 37.4 kB | 34.3 kB | 83.9 kB | 36 |
| Preact, static | 404 | 454 | 508 | 16 | 13.0 kB | 12.8 kB | 26.3 kB | 3 |
| React, static | 480 | 469 | never | 7 | 16.3 kB | 112.3 kB | 129.0 kB | 12 |
| Svelte, static | 516 | 510 | 1155 | 6 | 13.7 kB | 34.5 kB | 88.8 kB | 20 |
| Preact | 432 | 814 | 892 | 0 | 0.2 kB | 12.5 kB | 53.3 kB | 4 |
| **Qat** | 468 | 831 | 909 | 0 | 1.7 kB | 13.0 kB | 54.8 kB | 12 |
| Qwik | 228 | 1053 | 1270 | 43 | 2.5 kB | 34.0 kB | 88.3 kB | 111 |
| Svelte | 1340 | 1267 | 1377 | 52 | 0.5 kB | 34.0 kB | 75.1 kB | 16 |
| React | 888 | 1289 | 1375 | 3 | 0.2 kB | 95.2 kB | 136.1 kB | 4 |

Milliseconds from the start of the visit; bytes as sent (brotli), the data the browser-rendered builds ask for counted in "everything". The letter is typed into the search box as soon as the box and the rows are there; "its result" is when the count says fewer than 500.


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

- *Against React, on everything measured.* 7.1 times less JavaScript for the same app (15.1 kB
  against 107.9), the catalog there a third sooner on a slow phone (824 ms against 1,275), 1.4
  times faster in the benchmark and 6.7 times in its row swap, half the memory, an edit on the
  screen in 29 ms against 47, and 17 % fewer lines with no configuration file.
- *Its own tools.* The dev server has the page in Chrome in 208 ms; the next is Vue's at 363. An
  edit shows in 29 ms; the next is React's at 47 — and what was typed in the page is still there,
  which it is not after an edit in Preact, Solid, Svelte or Qwik. A build with its cache takes
  99 ms; nothing else builds this app in under 166.
- *No configuration.* It is the only one of the eight with no file of configuration at all.
- *Speed, with Solid and Svelte.* First in the benchmark's weighted mean in this run (1.02
  against Solid's 1.04, Svelte's 1.07), first in five of its nine rows. Those three are one
  class: the gaps between them are one to four percent, inside what one run on a machine in use
  can tell apart. Selecting a row is the exception: 3.9 ms against Solid's 5.4.
- *Everything is in it.* Router, data, forms and a persisted store are Qat's own, typed together;
  in five of the other seven the form's validation was written by hand, in three the data loading.

**Where Qat is not ahead**

- *Preact sends less.* 14.1 kB against Qat's 15.1 for this app, and its first paint on a slow
  phone is 40 ms sooner (432 against 472). Qat's 15 kB hold a router with typed routes, a cache
  for data, constraint validation and a persisted store; Preact's 14 hold a router and signals,
  and the rest was written by hand. Smaller is still smaller.
- *Solid's benchmark build is smaller.* 4.5 kB against 5.4, and its memory is 7 % less. In
  October's trial run both were 4.5 kB: Qat's core has grown since (4,194 B on 2026-11-27, 4,680
  now), with fixes for inputs that broke it.
- *Svelte is shorter.* 146 lines against Qat's 189 for the same app.
- *Qwik paints first.* 220 ms: its page arrives as HTML. (It then takes the longest to answer a
  key — 44 ms against 11 — and asked for 526 files, one for each row's link.) Qat has server
  modes that send HTML too; they were not what was measured.
- *More files.* A first visit is 13 requests (15 before D360); Preact, React and Vue make 4. Over
  HTTP/2, asked for together, they cost no time that this measurement can see — the two files
  fewer moved the first paint by nothing — but they are there.
- *A cold build.* Vite 8 builds the React, Preact and Vue apps in about 170 ms; `qatjs compress`
  takes 235 with nothing kept (257 before D360). What is left is the compiler's own first run,
  in JavaScript.
- *What it installs.* Qat's lockfile names 124 packages — Preact's names 124, React's 58 — and
  one machine gets 88 MB of them, against 49 to 58 for the five Vite apps: the toolchain brings
  its own TypeScript for `qatjs check` (24 MB) and four native tools. (The first count here said
  273: it had read the workspace, which follows packages into what only their tests use.)
- *In an app of this size, nobody is slow.* A letter typed into the search box is on the screen
  in 11 to 15 ms in six of the eight. The benchmark's differences are real and are a thousand
  rows at a time.

**What was found on the way, and fixed**

The first measurement had Qat's first paint on a slow phone at 636 ms — behind Preact, Solid and
Vue, with fewer bytes than two of them. The build named, in the page, the entry and what it
imports; a route's layout and page were found only when the route table had run: three round
trips one after another. The build now asks for the route's own files as the page arrives
(D359): 636 → 476 ms, and the catalog there in 835 instead of 999.

The second pass (D360) took what the first had named as behind. *Files:* the build planned a
layout's chunks as if a page could be shown without it, so what the shell and its pages shared
was a file for every group of pages that used it; a page comes with its layouts, and a route
loads 7 files of JavaScript instead of 9, 0.9 kB less in all. *The build:* a YAML parser loaded
by every command and used by one, and Node's compile cache: 257 → 235 ms cold, 122 → 99 with
its cache. *The install count* was a miscount, above. The core gave back 13 B, not the 200 hoped
for: what is left in it is a feature or a message each.

**Rendered at build** (`apps/<name>-static`, SPEC.md's second part; five of the eight)

- *Qat's static pages are first where it counts.* The 500 rows are on the screen in 256 ms — a
  third of the 831 its browser-rendered build takes, and before Qwik's (344), Preact's (454),
  React's (469) and Svelte's (510). A letter typed the moment the box is there has its result at
  501 ms: Preact 508, Qwik 730, Svelte 1,155.
- *React never answered the letter, nine visits of nine.* The page shows the box before its
  script has run; after hydration the letter is still in the box and the list is still all 500
  rows — the state did not hear the key, and says so only at the next one (checked by hand: "q"
  beside "500 items" four seconds later). Qat and Qwik resume and replay the key; Preact and
  Svelte answered it here.
- *Preact still sends less:* 26.3 kB for the visit against Qat's 30.6, in 3 requests against 9.
  Qat's static build is 2.9 kB of script heavier than its browser-rendered one: what resumes.
- *Qwik paints as early* (248 ms both) with a document two and a half times the size (37.4 kB
  against 14.6) and 36 requests.
- *Favorites are a visitor's own, and each hydrating framework had to be told so:* Preact left
  `aria-pressed="false"` from the built page beside a favorite read from `localStorage` (the
  suite failed on it) until the store was read after hydration; the same was written for Svelte
  and React. In Qat `qatjs check` named the module-scope store on a static route as an error and
  said what to write (`store.scoped`).

Found by it, and fixed in the build (D362): a small stylesheet named by the page is written
into it (the first paint of the static page 400 → 248 ms: one round trip); the entry and what it
imports are named in the head (its script, at the end of 500 rows, was found last: a letter's
result 564 → 501 ms); the chunk plan's layout rule holds where a page resumes whole (11 requests
→ 9).

## What this does not show

- **Vue, Solid and Angular rendered at build**: no such implementation was written here.
- **A page rendered for each request** (a server that runs): every build above is files.

- **Whether an AI agent gets Qat right more often** — the claim Qat makes that the others do not.
  `benchmarks/agent-benchmark` measures it; it runs agents, and was not run here.
- **A large app.** Eight pages' worth of code is where a framework's fixed cost shows most and its
  cost per component least. React's 108 kB would be a smaller share of a large app; so would
  Qat's advantage.
- **Streaming and islands** — where Qwik, SvelteKit, Angular and Qat's own modes differ most.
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
APPS=qat,qat-static,… node measure/rendered.mjs  # the builds rendered ahead of time beside the others
node measure/report.mjs                          # the tables above, from results/*.json
bash ../official/run.sh --frameworks qat,solid,svelte,vue,react-hooks,react-compiler-hooks,angular-cf-signals-nozone,preact-signals,qwik
```
