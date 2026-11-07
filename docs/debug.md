# Debug: explain, snapshot, replay, test, explore

A bug in a Qat app goes through four steps, each with its own tool, and every step names things by
the same [program graph](graph.md) id (`src/stores/cart.js#cart.items`,
`src/pages/checkout.qx#Checkout.on:submit<form>`):

1. **Explain** the element that is wrong, in the devtools panel: which binding, which effect,
   which signals, who wrote them last.
2. **Snapshot** the page: `snapshot()` is its whole reactive state as JSON, `report()` adds the
   errors and the action log.
3. **Replay** it: `qatjs replay bug.json` starts `qatjs dev` in that state and plays the steps back.
4. **Test** it: `qatjs replay --to-test` writes a Playwright test, `qatjs repro` a happy-dom test.

The bug you have not seen yet goes the other way round: **explore** finds it, writes its **test**,
and the **replay** shows it in the browser ([5](#5-explore-the-bug-before-anyone-records-it)).

This page walks through all four on `examples/shop`, with a bug recorded from the shop that is
committed to the repository: `examples/shop/bugs/cart-checkout.json`. The details of each tool
are in [dev.md](dev.md#devtools).

## Setup

```sh
pnpm add -D @qatjs/devtools     # the snapshot, the action log, replay (dev only, never in a build)
qatjs dev --devtools            # the panel, in a drawer at the bottom of every page (Alt+Shift+D)
```

`@qatjs/devtools` as a devDependency is enough for `qatjs dev` to load it before the app. `--devtools`
adds the panel; without it, `snapshot()`, `report()` and the action log still work.

## 1. Explain: start from the element

Open the panel's **Explain** tab and pick the element that shows the wrong thing (Pick an element,
then click it on the page, or type a CSS selector). The panel reads it element-first:

- the component that rendered it, and the source line;
- each of its bindings (`prop:value`, `text`, `class:hot`, …) and the effect that wrote it;
- the signals that effect reads, with their values, subscriber counts and declarations;
- the derived chain down to the state it comes from;
- the **last writer** of each signal, from the action log: the event, its target, and the
  handler's graph id and source span.

![The Explain tab on the shop's product page: the quantity field, its prop:value binding written by an effect of Detail, the Detail.qty state it reads, and its last writer, the input event on input.qty](assets/debug-explain.webp)

A disabled button that is bound to a form ends at the failing field: its constraint and the
browser's `validationMessage`. The **Stores** tab shows the same writes as a log, by handler, with
time travel over them and edits that go through a snapshot patch:

![The Stores tab after "Add to cart": the cart store's items, count and total, and the action log with the click on button.add and the input on input.qty, each with its handler's graph id](assets/debug-stores.webp)

## 2. Snapshot: the page's state as one JSON file

```js
import { report, snapshot } from '@qatjs/devtools'

const s = snapshot() // component state, stores, form values, loads, route loads, the router, <Head>
const bug = report() // the snapshot + the last 50 errors + the user agent + the action log (a sequence)
```

`report()` is what a bug report should carry. It is redacted, and the redacted ids are listed in
`redacted`. What is left out everywhere (the snapshot, the log, the start state):

- a store's `redact: ['token']` fields and `report({ redact })` ids;
- what is typed into a password field, or a field whose `autocomplete` is a password, a card
  (`cc-*`) or a one-time code, and from then on the state it was written to (a `bind:value` state
  too);
- in the URL and in error messages, the value of a `token=`, `key=`, `secret=`, `password=`,
  `auth…=`, `code=`, `session=` or `sig…=` pair, and a bearer token.

Anything else your app keeps in state goes in as it is: add it to `redact`.

The shop has a **Download report()** button at the foot of every page in `qatjs dev` (you can see it
above the drawer in the screenshots). It is a few lines of plain DOM in
`examples/shop/src/dev/report-button.js`, loaded from `main.js` under `import.meta.env.DEV`:

```js
if (import.meta.env.DEV) import('./dev/report-button.js').then((m) => m.mountReportButton())

// src/dev/report-button.js, on click:
const { report } = await import('@qatjs/devtools')
const a = document.createElement('a')
a.href = URL.createObjectURL(new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json' }))
a.download = 'qat-report.json'
a.click()
```

`qatjs compress` replaces `import.meta.env.DEV` with `false` and drops the branch, the module and
`@qatjs/devtools` with it: a build has no trace of the button (a test greps `dist/` for it). In
production, `report()` needs a recording build: `qatjs compress --report`.

### The recorded bug

`examples/shop/bugs/cart-checkout.json` was recorded by `examples/shop/bugs/record.mjs`: a
Playwright session against `qatjs dev` that clicks the shop's own button. It is a real `report()`:

| step | event | target | handler | writes |
|---|---|---|---|---|
| 1 | input `2` | `input.qty` | `Detail.bind:value<input>` | `Detail.qty = 2` |
| 2 | click | `button.add` | `Detail.on:click<button>` | `cart.items = [Kettle × 2]` |
| 3 | click | `a.cart-link` | (the router) | `router = /cart` |
| 4 | click | `a.btn` (Checkout) | (the router) | `router = /checkout` |
| 5–7 | input | the email, name and ZIP fields | (the form's fields) | `Checkout.f.email`, `.name`, `.zip` |
| 8 | submit | `form.checkout` | `Checkout.on:submit<form>` | after `await api.order(…)`: `cart.items = []`, `router = /done` (`async: true`) |

Its start state (`sequence.start`) was taken before the first event, on `/products/1`: it holds the
two route loads (`src/routes.js#/products/:id` and `src/routes.js#layout:/products`) and the keyed
reviews load, so a replay renders the page without a request. Step 8's writes happen after an
`await`; each `await` carries its event, so they are logged under the submit.

It holds nothing sensitive: example data only (`ada@example.com` is an RFC 2606 address), no
password field, no order id (the order lives in `sessionStorage`, not in a signal), and the
browser's version is stripped by the recording script. A test checks each of these.

## 3. Replay: back into a running app

```sh
qatjs replay examples/shop/bugs/cart-checkout.json examples/shop
```

starts `qatjs dev` with the page in the bug's start state and plays the eight steps with their
recorded timing, pausing on the first error that reaches `onError`. The restore makes no API call:
every load whose value the snapshot holds (route loads, keyed and keyless loads) is answered from
it while the restore runs; after it, loads request as usual. A `snapshot()` file (no action log)
just starts every page in that state.

## 4. Test: keep the bug fixed

```sh
qatjs replay examples/shop/bugs/cart-checkout.json examples/shop --to-test
#   tests/replay/cart-checkout.spec.ts: a Playwright test of the same steps
qatjs repro examples/shop/bugs/cart-checkout.json examples/shop
#   tests/repro/1.test.ts: the replay in happy-dom (Vitest), no browser
```

- **`--to-test`** replays headless, then writes the steps as Playwright actions and asserts only
  the nodes the handlers' write sets reach in the graph. For this bug, that is the header's cart
  link: `await expect(page.locator("a.cart-link")).toHaveText("Cart (0)")`. Run it against
  `qatjs dev` (the page needs `@qatjs/devtools` to start in the recorded state).
- **`qatjs repro`** bundles the app as a recording build, replays the report in happy-dom and
  compares the signals' final values with `sequence.expect`, by graph id. A signal whose component
  is gone by the end (the checkout form, after the navigation to `/done`) is compared by the last
  value the replay wrote to it.

Both files start with a `REVIEW:` line: they are a starting point, to be read before being trusted.
The repository runs both on the committed bug (`packages/toolchain/test/devtools-shop.test.ts`
and `devtools-build.test.ts`), and checks that its restore makes no request.

## 5. Explore: the bug before anyone records it

The four steps start from a bug someone saw. `qatjs check --explore` starts from a rule
(`invariant()`, see [testing](testing.md#invariants-and-exploration-rules-not-sequences)) and
searches the event orders that break it. The loop has three steps:

```sh
qatjs check --explore examples/shop
#   src/pages/checkout.qx:36:1 error QX-INVARIANT-VIOLATED 'one order at a time' breaks after … → submit form.checkout → submit form.checkout
#   test: tests/explore/checkout-1.test.ts
qatjs test examples/shop
#   × Checkout: one order at a time          (red until the fix)
qatjs replay examples/shop/tests/explore/checkout-1.json examples/shop
```

1. **Explore:** the finding is the shortest sequence that breaks the rule, with the step it broke
   at, the signals that changed and since which step, what was waiting, and the fix of a known
   pattern. It names its signals by the same graph ids as the four steps above
   (`Checkout.placing`).
2. **Test:** `tests/explore/checkout-1.test.ts` replays the exact sequence in happy-dom, with each
   answer in the order the explorer found: red while the bug is there, green once it is fixed. A
   step the fixed page no longer offers (the second submit, now ignored) is skipped, not an
   error.
3. **Replay:** `checkout-1.json` is the sequence (v1). `qatjs replay` plays its user steps in the
   running app, where the answers come from the app's own backend, in the order they arrive. The
   exact order of the answers is the test's to reproduce.

For the shop, this is how the checkout's double order was found and fixed: Enter in a field
submitted the form while the order was out, with the button disabled.

## The devtools' cost in dev

What `@qatjs/devtools` (the action log and the per-`await` attribution) and `qatjs dev --devtools`
(the agent, and the drawer closed or open) add to `qatjs dev`, against `qatjs dev` without either.
Two pages: the shop's `/products/1` (77 elements) and a heavy page, a route of the generated scale
app that renders all 300 of its components (7,432 elements). Medians of 7 interleaved runs, each in
a fresh browser context, Apple M3 Pro, Chrome 155, load average 2.4–2.7 during the run (a busy
machine, not a quiet one):

| page | configuration | content rendered | blocking (> 50 ms) | per event (sync) | heap after load | heap after 200 rounds |
|---|---|---|---|---|---|---|
| shop | none | 203.5 ms | 0 ms | 0.078 ms | 1.74 MB | 1.90 MB |
| shop | `@qatjs/devtools` | 203.7 ms | 0 ms | 0.134 ms | 1.80 MB | 2.09 MB |
| shop | `--devtools`, closed | 201.7 ms | 0 ms | 0.145 ms | 1.91 MB | 2.28 MB |
| shop | `--devtools`, open | 207.0 ms | 0 ms | 0.158 ms | 2.76 MB | 3.15 MB |
| heavy | none | 220.0 ms | 39 ms | 0.090 ms | 9.46 MB | 10.27 MB |
| heavy | `@qatjs/devtools` | 241.6 ms (+10 %) | 52 ms | 0.265 ms | 11.46 MB | 12.69 MB |
| heavy | `--devtools`, closed | 247.7 ms (+13 %) | 54 ms | 0.275 ms | 12.76 MB | 14.04 MB |
| heavy | `--devtools`, open | 255.5 ms (+16 %) | 53 ms | 0.278 ms | 16.40 MB | 17.58 MB |

"Content rendered" is navigation start to the page's content in the DOM (the shop's includes its
fake API's 150 ms latency). "Per event" is the mean synchronous time of dispatching one event of a
real interaction loop (the shop: type a quantity, add to cart; the heavy page: its counter, opening
or closing a component, typing in its filter): the capture listeners, the handler, the writes, the
DOM updates and the logging. The `--devtools` rows include `@qatjs/devtools` (the shop has it).

Per call (µs, the shop page; the agent wraps these only with `--devtools`):

| | none | `@qatjs/devtools` | `--devtools` |
|---|---|---|---|
| `addEventListener` + `removeEventListener` | 0.18 | 0.18 | 0.44 |
| … inside an owner (`mount`, `effect`) | 0.17 | 0.17 | 0.87 |
| `setTimeout` + `clearTimeout` | 0.72 | 0.69 | 0.68 |
| … inside an owner | 0.63 | 0.60 | 1.11 |
| `await` in an event handler, as compiled in dev (`hot.w(hot.k(), await x)`) | 0.06 | 0.40 | 0.28–0.30 |
| a plain `await`, for comparison | 0.04 | 0.04 | 0.02 |

`snapshot()` takes 0.1 ms and `report()` 0.4–0.7 ms on the shop.

What this says:

- **Load:** nothing measurable on the shop; on the heavy page, 10 % (`@qatjs/devtools`) to 16 % (the
  drawer open, whose panel and graph load after the page's content).
- **The per-`await` attribution** costs about 0.3 µs per `await` (`hot.w`/`hot.k`): nothing a
  handler notices. The wrapped listeners and timers cost 0.3–0.7 µs per call.
- **Interaction latency is the expensive part:** `@qatjs/devtools` adds 0.06 ms per event on the
  shop (+70 %) and 0.18 ms on the heavy page (about three times the handler's own work). The agent
  adds little on top. **The hot spot is `selector()` in `@qatjs/devtools`:** every user event's
  target gets a unique CSS selector when the event begins (`begin()`), and building it runs
  `document.querySelectorAll` once per ancestor until the selector is unique. On the heavy page
  that is 48 % of the loop's JavaScript (`benchmarks/devtools/results/phase-8-profile.txt`). It is
  dev-only and reported here, not changed: computing the selector only when the event's first write
  is logged (most events on the heavy page write nothing the log keeps), or caching it per element,
  would remove most of it.
- **Memory:** `@qatjs/devtools` adds 2 MB on the heavy page (its registry of every state, handler
  and bound node), the agent 1.3 MB more, the open panel 3.6 MB more. On the shop, under 1.3 MB in
  all.
- **Without `@qatjs/devtools`**, the dev client still queues every registration for it
  (`globalThis.__qat_dev_reg`), and nothing ever reads the queue: 1,420 entries after the heavy
  page's 200 rounds, growing with every component instance created. It is dev-only and small, but
  it is a leak.

```sh
node benchmarks/devtools/run.mjs --runs 7 --label phase-8   # → benchmarks/devtools/results/phase-8.json
node benchmarks/devtools/profile.mjs package                # where the per-event time goes
```

## On Windows

Windows runs in CI as a check job (build, typecheck, lint, test, size), a smoke job (`qatjs dev`, one
transform, HMR, `qatjs compress` of the shop, the language server suite) and the VS Code extension
build. Paths are handled for it everywhere: every text file is LF, inside-root checks use
`path.relative`, scripts use `fileURLToPath`, and the path helpers are tested with `path.win32`.

Not yet verified on a real Windows runner (open until one exists): the full unit suite, the
`fs.watch` timing that HMR depends on, VS Code's language-server URIs, long pnpm paths and imports
that differ only in case. The devtools, `qatjs replay` and `qatjs repro` are among what the full suite
covers, so on Windows they are expected, not proven, to work.

## `qatjs check --json` for tools

The bug-to-test tools above are for people; agents and CI read diagnostics as JSON:

```sh
qatjs check --json     # { "$schema": "https://qat.dev/schema/check/v1.json", "version": 1, "diagnostics": [...] }
qatjs check --json=0   # the bare diagnostics array of 0.9.0-rc.1 and before, with a deprecation notice
```

The envelope is how every JSON output of Qat carries its schema and version: `$schema` plus
`version: 1`, no separate `schema` field. Each diagnostic is
`{ file, line, col, code, severity, message, fix? }`. `--json=0` is deprecated: it prints the v0
array through 0.9.x and is removed in 0.10.0, the first entry of the upgrade ledger
(`@qatjs/toolchain/upgrade-ledger.json`). `readManifest(json, 'check')` from `@qatjs/schemas` reads
both shapes.
