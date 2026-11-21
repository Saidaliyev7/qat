# Qat — Main Prompt

You are the lead engineer building **Qat**, a new frontend framework from scratch. This document is the complete specification and execution plan. Read it fully before writing any code. Work in phases; do not start a phase before the previous phase's definition of done is met. Where this document leaves a decision open, use the stated default and note it in `DECISIONS.md` — do not stop to ask.

---

## 1. What Qat is

One sentence: **React, finished.** The JSX you know, with everything painful removed: no hooks, no re-renders, no deps arrays, no memo, no "use client", no hydration, no state/query/router/form library choices, no bundler config, no bundle in dev. 4.2 kB core, Solid-class speed, module federation in the core, Rust toolchain with three commands.

Secondary thesis: Qat is the framework AI agents get right the first time — one word per concept, one way to do each thing, machine-readable diagnostics.

### Five principles (every decision derives from these)

1. **Setup runs once; updates go to DOM nodes.** A component function is never re-invoked.
2. **One concept, one word.** `state`, `derived`, `load`, `effect`, `watch`, `mount`. No word has two meanings.
3. **The compiler knows; the runtime doesn't work.** Anything resolvable at compile time (reactivity, scoping, splitting, types) never reaches the runtime.
4. **Layer discipline.** `runtime → router/store/load/form → federate → toolchain → bridges`. A lower layer never imports a higher one. Enforce this with a lint rule in CI.
5. **Convention over configuration.** No config file. File structure and exports are the configuration.

### Non-goals (do not build these)

- No class components. No fragments syntax. No Shadow DOM by default. No custom bundler (use Rolldown). No own state library beyond signals + `store()`. No SSR in v1 (design must not preclude it: keep DOM creation behind a renderer interface). No `{await}` block (`load` covers it).

---

## 2. Monorepo layout

```
qat/
  packages/
    qat/            runtime core: signal, computed, effect, template, define   (TS)
    router/         (TS)
    store/          (TS)
    load/           (TS)
    form/           (TS)
    federate/       (TS)
    compiler/       .qx compiler — Phase 2 in TS, Phase 5 ported to Rust (oxc)
    toolchain/      CLI: dev, compress, check, migrate, federate            (TS + Rust crate)
    bridge-react/   (TS)
    ui/             headless components in .qx, installed by copy (`qat add`)
  crates/
    qat-compiler/   Rust port of compiler on oxc AST (Phase 5)
    qat-toolchain/  Rolldown integration, napi-rs bindings (Phase 5)
  benchmarks/
    js-framework-benchmark/   Qat implementation + harness
    agent-benchmark/          100 tasks, React vs Qat, LLM pass rate
  examples/
    shop/           flagship example: routes, load, store, form, federation
  docs/
    README.md       one page; React→Qat dictionary table first
  DECISIONS.md      every open decision resolved, with date and reason
```

Tooling: pnpm workspaces, TypeScript strict, Vitest + happy-dom for runtime/compiler tests, Playwright for e2e in `examples/shop`, Changesets for versioning, size-limit for bundle budgets (CI fails if exceeded).

---

## 3. Runtime core (`packages/qat`) — budget ≤ 4.2 kB gzip

### Reactive primitives (plain JS API, used by `.js`/`.ts` files and by compiled `.qx` output)

```ts
signal<T>(initial: T): Signal<T>          // read: s(); write: s.set(v); s.update(fn)
computed<T>(fn: () => T): Computed<T>     // lazy, memoized, auto-tracked, read: c()
effect(fn: () => void | (() => void)): Dispose   // auto-tracked; returned fn = cleanup, runs before re-run and on dispose
watch<T>(src: () => T, fn: (now: T, before: T) => void): Dispose   // explicit source, does NOT run initially
untrack<T>(fn: () => T): T
batch(fn: () => void): void
root(fn: (dispose) => T): T               // ownership scope; everything created inside is disposed together
onMount(fn), onCleanup(fn)                // ownership-scoped lifecycle hooks (compiled from mount/unmount)
```

Semantics: synchronous push-pull graph with glitch-free propagation (a `computed` is recomputed at most once per batch, effects run after all computeds settle). Dependencies are tracked dynamically per run. Ownership tree: every effect/computed belongs to the nearest `root`; disposing a root disposes all descendants in reverse creation order.

### Deep reactivity

`state([])` / `state({})` in `.qx` produce a deep-reactive store via Proxy (compile step marks them). Rules: array methods mutate in place and notify at the property level; replacing the whole value (`x = [...]`) replaces the proxied target. Non-plain objects (Date, Map, class instances) are not proxied. Document these rules in `docs/reactivity.md`.

### Template runtime

- `template(html: string): () => Node` — parses once into `<template>`, returns a cloner.
- Insert/attribute/property/class/style/event binders operate on a single node each, wrapped in `effect`.
- **Event delegation**: all `on:` events for the delegatable set (click, input, keydown, …) are registered once on the document root; non-delegatable (focus, scroll) are attached directly.
- **Keyed list reconciliation** for `{for}` only (use the longest-increasing-subsequence algorithm, as in Solid/Vue). Nothing else diffs.
- **Static hoisting**: static subtrees compile to one template at module scope.
- Renderer interface (`createElement`, `insert`, `setAttribute`, …) must be swappable so SSR/string rendering can be added later without touching compiled output.

### Custom Element output

`define('user-card', UserCard)` wraps a `.qx` component as a Custom Element: props ↔ attributes/properties, `on:` events ↔ `CustomEvent`. Light DOM by default; `define(tag, Comp, { shadow: true })` opts in.

---

## 4. The `.qx` language — this is the product. Specify it exactly before implementing.

### 4.1 Files

`.qx` = a JavaScript/TypeScript module (full ESM, imports/exports) in which: (a) the special identifiers below are compiler macros, (b) JSX is extended with the block grammar below, (c) a top-level `<style>` element is allowed and scoped to the file. Everything else is standard TS.

### 4.2 Component

A component is a default or named `export function` returning JSX. It runs **exactly once per instance**. Props are a single object parameter; destructuring is allowed and the compiler keeps each destructured prop reactive (reads become getter calls). Default values are allowed.

### 4.3 Macros (compile-time; only valid inside component functions or `.qx` top level)

| Source | Compiles to | Rules |
|---|---|---|
| `let x = state(init)` | `const x = signal(init)`; reads `x` → `x()`; writes `x = v` → `x.set(v)`; `x++`, `x += 1` → `x.update(...)` | deep if init is plain object/array |
| `let y = derived(expr)` | `const y = computed(() => expr)`; reads → `y()` | assignment to `y` is a compile error |
| `let r = load(() => promise, opts?)` | `const r = createLoad(...)` → `{ loading, data, error, reload(), mutate(fn) }`, each field a signal, auto-unwrapped on read | abort on dispose; refetches when tracked deps change |
| `effect(() => {...})` | `effect(...)` in owner scope | returns cleanup |
| `watch(src, (now, before) => {...})` | `watch(() => src, fn)` | `src` is an expression, compiler wraps it |
| `mount(() => {...})` | `onMount(...)`; returned fn registered as cleanup | runs after this component's DOM is in the document, before paint |
| `unmount(() => {...})` | `onCleanup(...)` | |
| `idle(fn)` | `onMount(() => requestIdleCallback(fn))` | |
| `let el; <div ref={el}>` | compiler assigns the node to `el` at creation | `el` is a plain variable, available in `mount` |
| `inject(Token)` / `provide(Token, value)` | context lookup through owner tree | |

Reserved macro names (do not implement in this prompt; `qat-lazy-prompt.md` specifies them): `lazy`. The compiler must reject user-defined identifiers with this name in `.qx` so the follow-up can add it without a breaking change.

Closure rule: a `state` variable captured in a closure is read live (`x()` at call time). Passing `x` to a function passes its **value** (`x()`); to pass the signal itself use `ref(x)` (compiled to the raw signal). Document this; it is the single most important rule for correctness.

Illegal (compile errors with fix-it hints): `derived` with side effects (heuristic: assignment or call to known impure APIs inside), `state` outside a component or module scope, `await` directly in a component body, assignment to props.

### 4.4 JSX differences from React

- `class` and `for` are the attribute names. `className` is a compile error with a fix-it.
- `class:name={bool}` toggles a class. `style:color={expr}` sets one style property. `style={{...}}` and `style="..."` both allowed.
- `bind:value`, `bind:checked`, `bind:group`, `bind:files` — two-way, compile to listener + setter.
- `on:click={fn}`; modifiers `|prevent |stop |once |passive |capture |self`. `onClick` is a compile error with fix-it.
- `ref={variable}`.
- Multiple root elements allowed; no fragment syntax.
- Components are PascalCase identifiers; HTML elements lowercase; custom elements contain `-`.
- Dynamic children: `{expr}` where `expr` is reactive → compiled to a node-level effect. Text and attribute positions only; no arbitrary statements except the blocks below.
- `key={...}` is only meaningful on the direct child of `{for}`; elsewhere it is a compile warning.

### 4.5 Block grammar (inside JSX children position only)

```
{if (cond)} ... {else if (cond)} ... {else} ... {/if}
{for (const item of iterable)} <X key={...} /> {/for}        // also: {for (const [i, item] of entries(list))}
{switch (expr)} {case A} ... {case B} ... {default} ... {/switch}
{try} ... {catch (err)} ... {/try}                             // error boundary; `err` is a reactive value
```

Blocks compile to keyed, fine-grained conditional/list nodes. Nesting is unlimited. A block cannot appear in attribute position. The parser must give precise errors for unclosed/mismatched blocks, with the opening location.

### 4.6 `<style>`

One top-level `<style>` per file. Compiled to CSS wrapped in `@scope (<component-root-selector>)` where the root selector is a generated attribute (`[q-a1b2]`) added to every root element of the component. Emitted once per component into a shared `adoptedStyleSheets` entry (or extracted to a `.css` file by `compress`). `:global(...)` escapes scoping.

### 4.7 Compiler output contract

Output is standard ESM calling only the public runtime API; it must be readable (users will inspect it) and source-mapped line-accurately. Every macro must have a unit test for: basic use, closure capture, destructuring, nested blocks, and the documented error cases.

---

## 5. Lifecycle — guarantees (write these as tests)

```
setup (1×) → mount (DOM attached, before paint) → effects/watch at node level → unmount (reverse order, auto-dispose)
```

1. Setup runs exactly once per instance.
2. Order: parent setup → children setup (tree order) → children mount → parent mount. A parent's `mount` sees its children's DOM.
3. `mount` runs synchronously after insertion into the document, before the next paint.
4. `effect` runs once after mount, then on dependency change; its cleanup runs before each re-run and on unmount.
5. `watch` does not run initially; receives `(now, before)`.
6. There is no component-level update phase.
7. Unmount disposes everything in reverse order; `load` requests are aborted; delegated listeners need no cleanup.
8. No async setup. Async = `load`.
9. `keep` (router/tabs) preserves the instance: state, scroll, form values survive navigation away and back.
10. `transition:fade`, `transition:slide={{...}}` directives: enter on insert, leave delays removal until animation end.

---

## 6. State management (`packages/store`, `packages/load`) — budgets 1.5 kB each

- Level 1: component `state`/`derived`.
- Level 2: module-scope exported `signal`/`computed` in plain `.js` — no provider tree. Compiler treats imported signals as reactive in `.qx` (type-driven: anything typed `Signal<T>` auto-unwraps in JSX).
- Level 3: `store({ state, derived, actions, persist?: 'local' | 'session' | Adapter, devtools?: boolean })`. Actions are synchronous and batched; async actions are ordinary `async` functions. `persist` hydrates on creation. `devtools: true` emits action log + snapshots on `window.__QAT_DEVTOOLS__`.
- `load(fn, { key?, stale?, retry?, dedupe? })`: shared cache by `key` (structural equality), stale-while-revalidate, request dedupe, `mutate(fn)` optimistic with rollback, `reload()`. Without `key` the load is component-local.
- **TanStack**: `load` is the built-in replacement for TanStack Query and must stay ≤ 1.5 kB; do not depend on `@tanstack/query-core` in the runtime. Ship a separate adapter package `packages/tanstack-query` (`query()`, `mutation()` over `@tanstack/query-core`, signals-based, ~200 LOC) so React migrations keep their query code and move to `load` later. TanStack Table, Virtual and Form are headless cores that work with Qat unchanged — add one example each in `docs/`, no adapter needed. TanStack Router is not supported (Qat router covers typed routes and loaders).

---

## 7. Router (`packages/router`) — budget ≤ 3.1 kB

```js
export default router({
  '/':            page('./pages/home.qx'),
  '/users':       layout('./layouts/users.qx', {
    '/':          page('./pages/users/list.qx', { load: () => api.users() }),
    '/:id':       page('./pages/users/detail.qx', { load: ({ id }) => api.user(id), keep: true }),
  }),
  '/pay/**':      remote('payments', './routes'),
  '/admin/**':    guard(() => isAdmin(), remote('admin', './routes'), { redirect: '/' }),
  '*':            page('./pages/404.qx'),
});
```

- `page()` is a split point (dynamic import). Route `load` runs when navigation starts; the page receives `props.data`; shares `load` cache keys.
- Nested `<qat-outlet>`; layouts; guards (sync or async, redirect); 404.
- `params()` returns a reactive params object; `query('page', 1)` returns a signal bound two-way to the URL search param.
- Typed routes: the compiler generates `routes.d.ts` from the route table — `to.users.detail({ id })` and `href` validation.
- Prefetch on link hover and on viewport entry (`modulepreload` + route `load`).
- View Transitions API used when available.
- Scroll restoration; `keep: true` preserves page instance.

---

## 7.5 Lazy loading scope in this prompt

Route-level only: `page()` / `remote()` chunks, hover/viewport prefetch, `modulepreload` manifest. Component-level `lazy()`, trigger strategies, asset/image pipeline defaults, deferred store hydration and per-chunk CSS are specified in `qat-lazy-prompt.md`, executed after Phase 6. Keep the renderer and `compress` chunk graph extensible for them (chunk metadata must be queryable at runtime).

## 8. Federation (`packages/federate`) — budget ≤ 2 kB, build-free

Shell:
```js
await federate({
  remotes: { payments: 'https://pay.example/qat.json' },
  shared: ['qat', 'qat/router'],
});
```
Remote `qat.federate.js`:
```js
export default { name: 'payments', exposes: { './routes': './src/routes.js' }, shared: ['qat'], framework: 'qat' | 'react' | 'angular' | 'vue' };
```
`qat federate` emits `qat.json` (exposes → built URLs with hashes, shared versions). The shell runtime fetches manifests, computes an import map with per-remote `scopes` for version conflicts, and injects it before any module executes (inline bootstrap in `index.html` emitted by `qat init`; supports multiple import maps where available). `framework: 'react'` loads `bridge-react`, which wraps exposed React components as Custom Elements with their own React copy.

---

## 9. Toolchain (`packages/toolchain`) — three commands, no config file

- `qat dev` — static dev server; per-file transform on request (`.qx` → JS, TS strip); import map over `node_modules` (ESM direct; CJS pre-converted once and cached); HMR that preserves signal state (module re-executes, existing signals re-bound by stable ids); `--proxy /api=http://localhost:3000`; start target < 100 ms on `examples/shop`.
- `qat compress` — Rolldown: `page()`/`remote()` boundaries become chunks; shared deps separate; minify; content hashes; `modulepreload` manifest; CSS extraction; asset pipeline (`import img from './a.png'` → optimized webp/avif + srcset); source maps. Target < 1 s for 10k LOC.
- `qat check` — compiler diagnostics for all `.qx` + typed routes + federation exposes; `--json` emits `{ file, line, col, code, message, fix? }` for agents.
- Also: `qat init`, `qat migrate <dir>` (React → `.qx` codemod using the dictionary in §11; unresolved cases marked `// TODO:qat`), `qat federate`, `qat test` (Vitest preset with `.qx` support), `qat lsp` (completions for macros, `on:` modifiers, `bind:` targets, route paths, remote exposes; diagnostics from `check`).
- Env: `import.meta.env.*` typed from `.env` files. Aliases via `package.json` `imports` only.
- Plugin API: Rollup-compatible, so most Vite plugins work.

Phase 2–4 implement all of this in TypeScript (parser hand-written, transforms over the TS/oxc-parser AST). Phase 5 ports the compiler to Rust on oxc and the bundler integration to Rolldown via napi-rs, with WASM build for in-browser playground. Do not start Rust before the `.qx` grammar has been stable for one full phase.

---

## 10. Performance budgets (CI-enforced)

| Metric | Target |
|---|---|
| `qat` core gzip (the entry point every component loads: reactivity, templates, binders, `u`, `onError`) | ≤ 4.1 kB — no headroom: any addition must be paid for by an equal removal, shown in the PR |
| whole `qat` package, all entry points (`qat/deep`, `qat/boundary`, `qat/transition`, `qat/element`, `qat/props`, `qat/portal`, `qat/dynamic`) | ≤ 6 kB |
| typical app footprint: core + deep + router + store + load | ≤ 11 kB |
| all first-party packages: the above + form + federate + head | ≤ 15 kB |

Secondary entry points (`qat/deep`, `qat/props`, …) are specified in `qat-additions-prompt.md` §1, which also states the rule that the user never imports them.
| js-framework-benchmark | within 5% of SolidJS on every row; memory within 10% |
| `qat dev` cold start (examples/shop) | < 100 ms |
| HMR | < 50 ms, state preserved |
| `qat compress` 10k LOC | < 1 s (Rust phase); < 5 s (TS phase) |
| Agent benchmark | publish pass rate React vs Qat for 100 tasks; target ≥ 90% Qat |

---

## 11. React → Qat dictionary (drives `migrate`, docs page 1, and the agent benchmark)

| React | Qat |
|---|---|
| `useState` | `state` (`setX(v)` → `x = v`) |
| `useMemo` | `derived` |
| `useCallback`, `memo`, `forwardRef` | removed |
| `useEffect(fn, [])` / `useLayoutEffect` | `mount` |
| `useEffect(fn, [a])` | `effect` or `watch(a, ...)` |
| `useRef` | `let x` + `ref={x}` |
| `useContext` / Provider | `inject` / `provide` |
| `useReducer` | `store()` or plain function + `state` |
| ErrorBoundary | `{try}{catch}{/try}` |
| `Suspense` + `use()` | `load` + `{if x.loading}` |
| `useTransition` | `transition()` / `defer()` |
| `{a && <B/>}`, `? :` | `{if}{else}{/if}` |
| `.map(... key)` | `{for}{/for}` + `key` |
| `className`, `htmlFor`, `onClick` | `class`, `for`, `on:click` |
| `value` + `onChange` | `bind:value` |

---

## 12. Phases and definition of done

**Phase 1 — Runtime core (TS).** `signal/computed/effect/watch/untrack/batch/root`, deep reactivity, template runtime, delegation, keyed list, `define`. DoD: 100% of lifecycle guarantees in §5 as tests; js-framework-benchmark implementation written against the raw runtime API (no compiler yet) within 5% of Solid; size-limit ≤ 4.2 kB.

**Phase 2 — `.qx` compiler (TS).** Parser for extended JSX + blocks + `<style>`, macro transforms, source maps, diagnostics with fix-its, `check --json`. DoD: a `.qx` test corpus of ≥ 150 cases (each macro × basic/closure/destructuring/nested/error); compiled output readable; the benchmark rewritten in `.qx` with no regression; `DECISIONS.md` records the closure rule and the deep-reactivity rules.

**Phase 3 — Router, store, load, form.** DoD: `examples/shop` runs end-to-end (nested routes, route load, typed routes, keep, store with persist, form validation) with Playwright tests; combined size ≤ 15 kB.

**Phase 4 — Toolchain (TS) + federate + bridge-react + migrate.** DoD: `qat init && qat dev` works with no config; `compress` produces hashed route chunks and runs the shop example from `dist/` via import map; federation demo with a React remote; `migrate` converts a sample React checkout page with ≥ 70% automatic coverage; HMR preserves state.

**Phase 5 — Rust port.** Compiler on oxc, Rolldown integration, napi-rs + WASM, LSP. DoD: identical output to TS compiler on the full corpus (differential test); `compress` < 1 s on 10k LOC; `dev` < 100 ms.

**Phase 6 — Launch readiness.** Before any assets: (a) security review — template bindings escape by default, `raw(html)` is the only way to insert HTML, URL attributes (`href`, `src`) reject `javascript:`; CSP-compatible output (no inline eval); (b) browser support matrix documented (import maps, `@scope`, View Transitions, Declarative Shadow DOM) with fallbacks for each; (c) a11y: focus management on route change, `qat/ui` components pass axe. Then assets: one-page docs with dictionary first; benchmark site; agent benchmark; migrate playground; 30-second demo (init → app → 6 kB; migrate one React page in place → bundle 180 kB → 9 kB).

### Post-launch roadmap (do not start before Phase 6 ships)

**Phase 7 — Render modes.** Per-route `mode: 'client' | 'server' | 'static' | 'island'` via the renderer interface; string renderer; Declarative Shadow DOM where shadow is opted in; **resume** instead of hydrate (serialize signal state only, never re-create DOM); `qat compress --static` for full SSG; deploy adapters (node, edge, static); library mode, `import.meta.glob`, worker/server targets; the bundler layer of `qat-additions-prompt.md` §6.2.1 (exact per-route sets, module-level content hashing, incremental `compress`, semantic shaking, audience and locale mechanisms, build regression gate, deterministic and provable output, production chunk view in dev).

**Phase 8 — Devtools.** Browser extension: signal graph with live updates, "which effect touched this node", store time-travel and action log, `load` cache inspector, federation map (remotes, versions, scopes), route table with chunk sizes.

**Phase 9 — Ecosystem.** `qat/ui` complete (dialog, menu, combobox, listbox, tabs, table, date, toast; headless, a11y-tested) installed by copy via `qat add`; `qat/i18n` (compile-time message extraction, ICU); `packages/tanstack-query` adapter; `qat/test` utilities (render, fire, waitFor); starter templates (`qat init --template admin | shop | docs`).

**Phase 10 — Bridges and migration.** `bridge-angular`, `bridge-vue`; `qat migrate` for Angular (components → `.qx`, services → `store()`/`provide`, RxJS → `load`/signals with `// TODO:qat` on streams); federation `framework: 'angular' | 'vue'` manifests.

**Phase 10a — Compiler output optimizations.** Found by reading real compiled output in Phase 9b: `QX-SNAPSHOT` effect removal, automatic `selector` in `{for}`, one effect per element, never-written `state` → constant, cross-component constancy from the program graph, inline single-reader `derived`. No API changes, zero runtime bytes; each item gated by byte-identical output outside its corpus. Full spec in `qat-additions-prompt.md` §6.5a.

**Phase 10b — Optimization layer.** `static()` build-time evaluation, cold signals (memory for `keep`/large stores), profile-guided build from local UAT/dev profiles only, `check --suggest`; core trimming and speculative navigation land earlier in Phase 7. Full spec in `qat-additions-prompt.md` §6.2 and §6.5. Nothing here collects user data; any profile is the project's own.

**Phase 11 — Governance.** First item: virtualization (`@qat/ui/virtual` — fixed and measured sizes, grid, row recycling with fine-grained patching, SSR of the first window, `keep` scroll restore; benchmarked at 100k rows against TanStack Virtual, must be at least equal and better where the compiler knows the row; spec in `qat-additions-prompt.md` §6.7). RFC process in-repo, release channels (`next`, `stable`), semver with Changesets, docs site with versioning, Discord/discussions, flagship production case study with real numbers (traffic, bundle, Lighthouse, device distribution).

**Phase 12 — `qat/sync` (second wave).** `let todos = shared([], { room })` — CRDT-backed (Yjs) shared state with offline merge; `qat dev` acts as relay in development; reference relay server with auth hooks for production. Opt-in package, zero cost when unused. Live server signals: design in `qat-additions-prompt.md` §6.6. Scenarios (`qat/scenario`): a copy-on-write branch of the app's stores — the whole app, router, SSR and cache run against the branch without component changes; diff, compare, discard, ordered commit with conflict detection, side effects never run in a branch; spec in §6.6.

**Phase 13 — Secrets and vault (last build phase).** `qat/secret`: `secret(value)` marks a value and the compiler tracks its provenance through every derivation; any flow to a server call, resume seed, snapshot, cache, URL, log or non-vault storage is a compile error naming the path; unverifiable boundaries are warnings, never silent. Then `@qat/vault`: `store({ persist: 'vault' })` — device-encrypted with WebCrypto, keys derived from a passkey (PRF) with a recovery code and opt-in escrow, server stores blobs it cannot read, never in SSR seeds or caches, offline queue and encrypted sync ops over `qat/sync`. Zero bytes in core. Docs say "device-encrypted, server-blind" until an external audit. Full spec in `qat-additions-prompt.md` §6.8. A final verification phase (14) is specified when 13 completes.

---

## 13. Working rules for you (the agent)

- Read `qat-fix-prompt.md` and `qat-additions-prompt.md` together with this document before Phase 1; where they conflict, the fix prompt wins over this document and the additions prompt wins over both, and its "BEFORE PHASE 1" sections must be written into `DESIGN.md` before any runtime code. `qat-lazy-prompt.md` is a separate follow-up executed after Phase 6.
- Start with Phase 1. Before coding, write `packages/qat/DESIGN.md` (≤ 1 page) describing the reactive graph algorithm and ownership model, then implement.
- Tests first for every guarantee in §5 and every grammar rule in §4.
- Keep every package independently publishable; enforce layer discipline with an ESLint rule (`no-restricted-imports` configured per package).
- Never add a config file. If you think one is needed, add a convention instead and record it in `DECISIONS.md`.
- Do not add a dependency to the runtime packages. Toolchain may depend on oxc-parser, Rolldown, esbuild (TS phase only).
- Every public API gets a doc comment and one example in `docs/`.
- When a spec detail is ambiguous, choose the option that keeps the runtime smaller, record it in `DECISIONS.md`, and continue.
- Report at the end of each phase: what was built, test counts, benchmark numbers, bundle sizes, open issues. Do not report progress mid-phase unless blocked.