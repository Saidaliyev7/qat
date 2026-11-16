# Decisions · Phase 3 — router, load, store, form, head

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: and their budgets. Oldest first; every
entry is as it was written.

## 2026-10-19 · Phase 3 budget (source: project owner, answering a stop-for-decision)


- **D44 — `@qat/router` ≤ 2.6 kB gzip** (was 2 kB, fix prompt "Update size-limit budgets"). With
  every item §7 and A10/A11 require it measured 2,582 B; golfing recovered ~15 B. Cost per item
  (measured by removal): core navigation (matching, parallel chain loads with `parent()`, abort of
  superseded navigations, `redirect`/`notFound`, `pending`/`pending.to`, `onNavigate`, layouts and
  `<qat-outlet>`, commit in `transition()`) ≈ 1,770 B; `keep` LRU 164; link interception 147;
  prefetch (hover + viewport) 129; route `catch` 114; `query()` 106; scroll restoration 48;
  `defer` 35; `params()` 32; view transitions 29; `guard` 24. Options offered: raise to 2.6 kB
  (chosen), split into opt-in entries, or drop features. The typical app footprint stays ≈ 9.1 kB
  (≤ 11 kB) and all first-party packages ≈ 12.8 kB (≤ 15 kB).

## 2026-10-19 · Phase 3 (sources: main spec §6/§7, fix prompt A8/A10/A11/B8, additions §4/§5.1–5.2, owner message of 2026-10-19)


- **Additions §4.1 — `store()` is a convention over signals.** Fields are signals (deep-capable:
  objects written later are proxied), `derived` entries computeds — the one place `derived` is a
  function of an argument, it receives the state — and actions functions run in `batch`, receiving
  the state as a view with getters and setters. The store object is itself a tagged signal whose
  value is that view, so `.qx` reads it through `u()` like any imported signal (`cart.total` is the
  value, `cart.count = 5` writes, `cart.add(x)` calls) at zero core bytes; in `.ts`, `cart.total()`,
  and `const { items } = cart` yields the signal. `persist` keys are `qat:<name>`; `devtools` logs
  to `window.__QAT_DEVTOOLS__`. The docs' state page opens with the store-vs-signal rule.
- **Additions §4.2 — per-root.** `store.scoped(def)` creates an instance owned by the calling
  component (its effects go with it); `provide(Token, store.scoped(def))` gives one per tree and
  `inject(Token)` reads it (≤ 100 B over the global form: it is the same function). The `load`
  cache is looked up with one `inject(LoadCache)`, global by default; `provide(LoadCache,
  createCache())` already works. Phase 7 rule, recorded now: in server/static render mode, a global
  `store()` or module-scope `signal` that a route reads is a `qat check` error pointing at
  `store.scoped`/`provide`.
- **Additions §4.3 — non-goals:** no store middleware, no undo/redo, no transactions beyond
  `load`'s `mutate`.
- **Additions §5.1 — class and token checks.** `QX-CLASS-UNKNOWN` (error, nearest-name fix-it) and
  `QX-TOKEN-UNKNOWN` (warning) need the project's styles, so they run in `qat check` (and the
  editor) when the project has an `index.html`: its linked stylesheets and the plain `.css`
  imports of its entry module (following `@import`) are the global stylesheets. Tailwind is
  detected from the project's dependencies or an `@import "tailwindcss"`; its utilities are
  resolved with Tailwind's own compiler over the class candidates in the sources, and its theme
  variables are tokens. `QX-CSS-UNUSED` (warning) runs on every compile: a rule whose last compound
  (what scoping targets) needs a class or tag no element of the file has; `:global()` and
  `/* keep */` are exempt, and a dynamic `class={…}` not made of string literals turns the class
  part off. The editor completes classes and tokens and shows a class's rules on hover.
- **Additions §5.2 — variants.** `class:size={value}`: a non-empty string sets `size-<value>`
  (replacing the previous), `true` the bare class, `null`/`undefined`/`false`/`''` none; constants
  fold at compile time. `QX-VARIANT-UNSTYLED` reads the union from a `state<…>` type argument, a
  typed prop or a variable annotation (`.tsx` call expressions like `size()` are not resolved yet).
- **D45 — Variants in the core, paid for (D3).** `toggleClass` gained variant support (+31 B) and the
  core would have crossed 4.1 kB, so it was paid for: the runtime "async setup" message shortened
  (the compiler's `QX-ASYNC-SETUP` keeps the full fix), the signal tag `Symbol.for('qat')`, and
  `contextmenu`/`beforeinput` left the delegated set (they attach directly). Core 4,097 B.
- **D46 — Package names.** Router, store, load, form and head are the `@qat/router`, `@qat/store`,
  `@qat/load`, `@qat/form`, `@qat/head` packages (layer 1); the prompts' `qat/router`-style names
  mean these. The whole-`qat` budget (D29) covers the runtime's own entries; scheduling is the
  `qat/schedule` entry (`defer`/`transition` are compiler globals, `chunked` a built-in global,
  auto-imported; `.tsx` imports them from `qat` as compile targets).
- **D47 — Scheduling (B8).** `defer`/`transition` collect writes by swapping the core's writer
  (+2 B core); `defer` applies them in ≤ 8 ms slices (a slice's effects run at its end),
  `transition` in one batch with `transition.pending` true meanwhile. A deep proxy's in-place
  mutation changes the object at once; only its notifications wait. `chunked(list, n)` grows per
  array identity. Router navigations commit inside `transition()`.
- **D48 — Router.** The table lives in `routes.js` (convention); `compileRoutes` turns string page,
  layout and `catch` specifiers into split points, names `to.*` helpers after the page files (first
  route wins on a shared file) and writes `routes.d.ts`, whose `QatRoutes.href` narrows `<a href>`.
  Layout instances persist across child navigations and fill their outlet inside their own owner
  (pages inject what layouts provide); a page instance is per URL unless kept (`keep` key default:
  path + query). Guards run before the loads; loads of the chain start together; hover prefetches
  modules and loads, and the navigation that adopts them takes over their abort; a link entering
  the viewport preloads modules only (a list of links must not fetch every page's data). `defer`
  data is `{ loading: true }`, then `{ value }` or `{ error }`; `pending` is derived from
  `pending.to`.
- **D49 — `load`.** A key's entry holds the signals, so all its loads share data, `mutate` and one
  deduplicated request (aborted when the last subscriber goes); fresh data within `stale` is
  reused and older data shown while it revalidates; keys compare structurally (sorted JSON).
- **D50 — `<Head>`.** The mounted heads in mount order (the page's own keyed elements first); for
  each key the last element whose `<Head>` anchor is in the document wins, refreshed in a
  microtask after each mount/unmount — so a hidden `keep` page's head drops out (found by the shop
  e2e: the product's description leaked into the cart). 393 B.
- **D51 — `form`.** Native constraint validation through a `ref` per field (schema → attributes,
  two-way value sync, `validity` → message; custom rules via `setCustomValidity`); errors show after
  blur or a submit attempt.
- **D52 — Chunked frames (B8 benchmark).** `frames.js` traces creating 10k rows: with
  `chunked(rows, 500)` the longest task's script is ~6 ms (plain `{for}`: ~31 ms); whole frames are
  bound by the benchmark page's table CSS (style/layout of the growing table, `:nth-of-type`
  striping restyles every row): ~72 ms, ~22 ms with block rows and no striping. The CI assertion is
  the script part (< 16 ms per task); whole-frame < 16 ms on a 10k-row table is open (page CSS).
- **D53 — `<VirtualList>`** is a `.qx` component in `@qat/ui` (fixed row height, overscan).
- **D54 — Compiler.** `<title>`/`<textarea>` children compile to one `textContent` binding (their
  content is RCDATA: `<!>` markers would be text). `x.set(…)`/`x.update(…)` on an imported or local
  signal are calls on the signal, never unwrapped by `u()`.
- **Note:** the repository's main spec (CLAUDE.md §6) has no "TanStack note"; nothing to apply.
- **D55 — Binders cost one closure again (D35 follow-up).** The Phase 3 benchmark pass found run
  memory up 86 KB (`.qx` app 1.103× Solid, over the 1.10 budget): D35's plain-value support had
  given every getter binder two closures (a per-call setter and the effect wrapper). Each binder's
  closure now reads its value itself (`v = val(fn)`) and is the render effect's function: one
  closure, as before D35 (run memory 3.136 MB = Phase 2b's). Core 4,098 B, paid for by the runtime
  "async" message (the compiler's `QX-ASYNC-SETUP` carries the explanation and fix).

## 2026-10-19 · Owner review of Phase 3 (source: project owner)


- **D44–D55 approved.**
- **D56 — Paying for bytes with semantics.** Changing runtime semantics to pay for bytes (the
  delegation set, defaults, error text users may match on) is allowed only when the change is
  listed in the phase report as a semantic change and covered by a test. D45 qualifies: tests pin
  `contextmenu`/`beforeinput` attaching directly (and firing) and the runtime's `'async'` message.
- **D57 — Core changes are net ≤ 0 B.** The core is at 4,098 B of 4,100; from now on every core
  change must be net ≤ 0 B, with the delta reported per change.
- **D52 revised — the chunked frame test asserts script time.** The whole-frame target was wrong:
  laying out a 10k-row striped table costs 70–100 ms per frame whatever the script does. CI asserts
  < 8 ms of script per task with `chunked(rows, 500)`; the layout-side remedy
  (`content-visibility: auto`, no `:nth-*` striping, `<VirtualList>`) is documented in
  `docs/reactivity.md` (Large lists). Issue closed.
- **`<VirtualList>` exists** in `@qat/ui` (`packages/ui/components/virtual-list.qx`, Phase 3, D53).
- **D46 naming approved:** runtime entries are `qat/*` (imported by the compiler), packages are
  `@qat/*` (imported by you) — stated once in `docs/README.md` (Packages and entry points); docs
  examples and the `qat init` templates (Phase 4) follow it.
- **D48 viewport prefetch** (modules only; data on hover) approved.
- **Spec gap.** The owner replaced the main prompt with `qat-main-prompt.md`; that file is not in
  the repository (only the old `CLAUDE.md` copy is). Phase 4 proceeds from the owner's message,
  which restates its scope and targets, and the old copy's §8/§9/§12; the new §6 (TanStack note —
  nothing to build until Phase 9), §7.5, §10, §12 Phase 6 and the Phase 7–12 roadmap are to be
  re-read once the file is added.
- **Open, unchanged:** `QX-VARIANT-UNSTYLED` does not read `.tsx` call types; the select row is
  reported with min / median / max only.

## 2026-10-19 · Phase 3b carry-over budget (source: project owner, answering a stop-for-decision)


- **D58 — Core ≤ 4.15 kB** (was 4.1 kB with D57's net ≤ 0 B per change). Routing rejected promises
  from async event handlers and async store actions to `onError` cost the core +40 B (delegated
  dispatch +11, directly attached listeners +26, the public `report` for `@qat/store` +3), and no
  removal covered it. Options offered: raise the core to 4.15 kB (chosen); compiler-only routing
  (handlers passed to `on()` from plain `.ts` and imported async functions uncovered); move
  `selector` out of the core (reverses additions §1.3). `watch(src, fn, { debounce, throttle })`
  costs the core nothing: with options the compiler imports `watch` from `qat/schedule` (a wrapper
  over the core's), and plain `.ts` imports it from there. D57's rule (core changes net ≤ 0 B,
  delta reported) applies from 4,140 B on.
- **D59 — `pending()` ≤ 70 B** (target was 60 B; owner, answering a stop-for-decision). Measured
  68 B with what the semantics need: a load counts for the nearest `pending()` through an effect
  whose cleanup gives the count back (so a load disposed mid-flight stops counting), and a nested
  `pending()` counts for the outer one like a load. Options offered: accept (chosen), drop the
  cleanup, or page-level only. `@qat/load` with every carry-over option: 1,151 B of 1.5 kB
  (`retry: { count, delay }`, `refetch` paused while hidden, `refetchOnFocus`: +125 B; `pending()`:
  +68 B).
