# Decisions

Every open point in the spec, resolved. Newest last. Format: decision — reason.

## 2026-10-19 · Phase 1 (runtime core)

1. **"No config file" applies to Qat apps, not to this monorepo.** The framework's own repo uses
   standard tooling files (`pnpm-workspace.yaml`, `tsconfig*.json`, `eslint.config.js`,
   `.changeset/`). Users of Qat never write a config file. — The rule is a product promise; the repo
   needs CI tooling to keep it.

2. **Package names: `qat` for the runtime, `@qat/<name>` for everything else** (`@qat/router`,
   `@qat/store`, `@qat/load`, `@qat/form`, `@qat/federate`, `@qat/compiler`, `@qat/toolchain`,
   `@qat/bridge-react`, `@qat/ui`). The spec's `shared: ['qat', 'qat/router']` is read as
   `['qat', '@qat/router']`. — Each package must be independently publishable, so the router cannot
   be a subpath of `qat` without the runtime depending on a higher layer.

3. *(Budgets superseded by D3 below; entry `qat/try` renamed `qat/boundary`.)* **The 4 kB budget measures the `qat` entry point. Runtime code that only specific syntax reaches
   lives in subpath entries of the same package, imported by compiled output on demand:**
   `qat/deep` (`state({…})`, `state([…])`), `qat/try` → now `qat/boundary` (`{try}`), `qat/transition`
   (`transition:`), `qat/element` (`define`). Size-limit tracks both the core entry (≤ 4 kB) and the
   whole package (≤ 5.2 kB) so nothing is hidden. — Principle 3: an app pays only for the syntax it
   uses. Users import `define` explicitly; everything else is emitted by the compiler.

4. **Event modifiers are compiled, not interpreted.** `|prevent |stop |self |once` become a wrapper
   function in compiled output; `|capture |passive` become the `options` argument of `on()`, which
   attaches such listeners directly instead of delegating. — Principle 3; saves runtime bytes and a
   per-event string check.

5. **`style={{ … }}` with an object literal compiles to one `style(el, prop, fn)` per key**;
   `style="…"` and non-literal objects compile to `attr(el, 'style', …)` with a string. There is no
   runtime style-object differ. — The compiler knows the keys; principle 3.

6. **`root()` is detached from its parent scope** (like Solid's `createRoot`): it is disposed only by
   its own `dispose`, but still inherits context and error boundaries through the owner chain.
   Internally, blocks use attached owners. — Escaping the parent's lifetime is the point of a root;
   it also removes splice bookkeeping from the core.

7. **Effects created during component setup first run after mount; elsewhere they run immediately.**
   Node binders (`text`, `attr`, …) are internal render effects that always run immediately, so DOM
   is complete before insertion. — §5.3/§5.4.

8. **Disposal order: children before parents; within one owner, reverse registration order.** Mount
   cleanups count as registered when the mount hook ran. — "Reverse order" (§5.7) made precise.

9. **Each component instance gets its own owner.** — `provide()` in a component must not leak to
   its siblings; also gives `runTop` the right ancestors.

10. *(Superseded by B4.)* **Deep reactivity.** `let x = state({…}|[…])` compiles to `const x = signal(deep(init))`; a
    write `x = v` compiles to `x.set(deep(v))` (a new proxy over the new target). Only plain objects
    (prototype `Object.prototype` or `null`) and arrays are proxied; Date, Map, Set, class
    instances, DOM nodes and frozen objects pass through. Nested values are proxied lazily on read
    with stable identity. Array mutators run batched and untracked. Assigning a proxy stores its raw
    target. Full rules: `docs/reactivity.md`. — Spec §3 leaves the representation open; this keeps
    `state` one signal plus an optional proxy.

11. **The closure rule** (spec §4.3, recorded early because docs/reactivity.md needs it): a `state`
    variable read inside a closure is read live at call time; passing it to a function passes its
    value; `ref(x)` passes the signal itself.

12. **`list(each, map, key?)` item shape.** Without `key`, rows are keyed by item identity and `map`
    receives the item itself. With `key`, `map` receives an accessor whose value updates when a new
    item arrives under the same key. The index accessor is created only if `map` declares a second
    parameter. Duplicate keys: the first occurrence keeps its row; later ones are new rows. — Smallest
    memory for the common case; the compiler knows which form it emits.

13. **Renderer interface** (`packages/qat/src/renderer.ts`): `template, text, fragment, insert,
    remove, setText, setAttribute, setProperty, setClass, setStyle, listen, delegate`. Nodes must be
    DOM-shaped (`firstChild/nextSibling/parentNode`), which compiled code walks directly.
    `createElement` (named in the spec as an example) is omitted because nothing in the runtime or
    compiled output creates elements one by one — templates are cloned. SVG templates have one root.

14. **Event delegation.** One `document` listener per event type; it walks `composedPath()` (so it
    works through open shadow roots), calls `$$type` handlers with `currentTarget` patched, stops on
    `stopPropagation()`, and skips disabled elements. Delegated set: the Solid set (`click, input,
    keydown, keyup, pointer*/mouse*/touch*, focusin/out, beforeinput, dblclick, contextmenu`).

15. **Custom elements (`define`).** Props are listed by `opts.props` or `Comp.props` (the compiler
    will set `Comp.props` from the component's destructured parameter). Attributes are the
    kebab-case of prop names. Reading a prop named `onX` returns a function that dispatches a
    bubbling, composed `CustomEvent('x', { detail })`. *(Phase 2 replaces this with `emits`/`emit`,
    A2: non-bubbling by default.)* In light DOM the element's initial children
    become `props.children`. Disconnect waits one microtask, so moving an element does not remount
    it. Properties set before upgrade are re-applied.

16. **Transitions** use the Web Animations API; without it, insertion/removal are immediate. Enter
    runs on mount (including the first render); leave runs only for the top-level nodes of a removed
    branch or list row, and the node is removed when the animation finishes or is cancelled.

17. **`keep`** is `branch(select, branches, { keep: true })`: a switched-away branch keeps its owner
    (state, effects keep running), its DOM (parked in a fragment: form values survive) and the
    `scrollTop` of its top-level nodes. The router's `keep: true` will build on it.

18. *(Superseded in Phase 2 by A9: `{catch (err, retry)}`.)* **`{try}` has no reset.** The catch branch receives `err` as a signal accessor; later errors
    update it. — The spec defines only `catch (err)`.

19. **Async setup is a runtime error** (`async setup: use load()`) in addition to the compile error.
    — §5.8 must hold for hand-written components too.

20. **`selector(src)` is part of the core** although the spec does not list it: `is(key)` notifies
    only the old and new key's observers, making "select one of N" O(1). — Needed to match Solid's
    `createSelector` in the benchmark; the compiler will use it for `{for}` rows comparing against a
    single state value.

21. **Equality:** signals, computeds and `watch` use `Object.is`; DOM binders compare with `!==`.

22. **Errors in effects during a flush** do not stop the remaining effects; the first error is
    rethrown at the end. Errors inside a `{try}` block go to its handler instead.

23. **TypeScript 6 is pinned** for the repo: typescript-eslint does not support TS 7 (the Go port)
    yet, and the Phase 2 compiler will need the TS JS API for type-driven signal unwrapping.

24. **Benchmark methodology** (`benchmarks/js-framework-benchmark`): same operations, warmups and
    CPU throttling factors as krausest/js-framework-benchmark (keyed); each sample is a fresh page in
    headless Chrome; time is script + style + layout of the click, measured in page with a forced
    synchronous layout (paint excluded — identical DOM for both); cross-origin isolated for 5 µs
    timers; memory is JS heap after forced GC via CDP. A bootstrap stand-in stylesheet is used for
    both frameworks. The Qat implementation sets row text with `prop(el, 'textContent', …)`, the
    raw-API equivalent of the `textContent={…}` attribute the Solid implementation uses.

## 2026-10-19 · Fix prompt, Part B (source: "Qat — Fix Prompt: Component Protocol, Type System, and Design Fixes")

Where the fix prompt and the main spec conflict, the fix prompt wins.

- **B1 — Reactive unwrapping is static for locals, runtime-tagged for everything else.** The
  compiler never needs type information. Identifiers declared with `state`/`derived`/`load` in the
  current file compile to `x()`; any other identifier in a reactive position compiles to `u(x)`
  (`typeof x === 'function' && x[SIG] ? x() : x`). `signal()` and `computed()` accessors carry
  `SIG = Symbol.for('qat.sig')` (value: the graph node; `Symbol.for` so duplicate runtime copies
  agree). Macros are allowed in `.qx.ts`/`.qx.js` modules; plain `.ts`/`.js` use `signal()`. The
  spec's "type-driven" unwrapping of imported signals (§6) is deleted. *Implemented in Phase 1.*
- **B2/B3 — Shadow TypeScript** (`packages/compiler/qx2tsx`, Phase 2b): every `.qx` gets an
  in-memory `.tsx` with a source map for `check`, `lsp` and `.d.ts`; blocks become real statements
  so narrowing works.
- **B4 — Deep reactivity** (supersedes decision 10). `state(v)` is deep when `v` is a plain object,
  array, `Map` or `Set` (exact prototypes, not subclasses; never frozen objects); otherwise a plain
  signal. Proxies are cached per raw object; `raw(p)` returns the raw object (replaces the earlier
  name `unwrap`); tracking is per path segment; `push` notifies `length` and the new index;
  `Object.is`-equal writes notify nothing; writes through `raw()` are untracked; `JSON.stringify`
  works on proxies, `structuredClone`/`postMessage`/mutating libraries need `raw()`. Map: `get`/`has`
  track one key; `set`/`delete`/`clear` notify that key and the key set; iteration, `forEach` and
  `size` track the key set, and any value change re-runs Map iteration. Set: `has` tracks one value;
  `add`/`delete`/`clear` notify it and the key set. Values read out of collections are deep.
  `shallow(v)` is a compile-time macro for `signal(v)` (no proxy, notifies on replacement only) —
  the runtime needs no `shallow` function, since `signal()` already is that. Lint
  `QX-PROXY-ESCAPE` is a Phase 2 compiler lint. *Implemented in Phase 1.*
- **B5 — Reserved identifiers** in `.qx`/`.qx.ts` (Phase 2): `state derived load effect watch mount
  unmount idle visible resize lazy emits emit expose provide inject raw shallow ref untrack batch
  defer transition` cannot be imported, declared or shadowed; violations are compile errors with a
  fix-it.
- **B6 — CSS scoping** (Phase 2): attribute selectors by default (`[q-xxxx]` on every compound
  selector and every element the component emits; child component roots do not inherit it);
  `<style scope="native">` opts into `@scope`; `:global()`, `:deep()`, renamed `@keyframes`. This
  supersedes spec §4.6's `@scope` default.
- **B7 — Federation singleton** (design now, Phase 4): `qat` and every `qat/*`/`@qat/*` package are
  forced singletons; same major → the highest version is loaded once; different majors →
  `QatFederationError` naming each remote and version; import-map `scopes` only for non-singletons;
  non-Qat remotes share only the bridge contract.
- **B8 — Scheduling** (Phase 3): `batch` stays synchronous; `defer(fn)` flushes its writes in
  background chunks of ≤ 8 ms; `transition(fn)` builds the new DOM detached and commits once, with
  `transition.pending`; `chunked(list, n)` for `{for}`.
- **B9 — Closure-rule lint** `QX-REACTIVE-ARG` (Phase 2), suppressible per line or in
  `package.json#qat.lint`.
- **B10/B11 — HMR** (Phase 4) is best-effort and name-keyed (`file + component + declaration`),
  built into `qat dev` with no user-facing `import.meta.hot`; update kinds per the fix prompt's table.

## 2026-10-19 · Owner decisions after the Phase 1 report (source: project owner)

- **D1 — Option 2: separate entry points, named by function.** `qat` (core + `u` + `onError`),
  `qat/deep` (deep state + `raw`), `qat/boundary` (`{try}`), `qat/transition`, `qat/element`
  (`define`), and from Phase 2 `qat/props` (`mergeProps`, `splitProps`), `qat/portal`, `qat/dynamic`.
- **D2 — Users never import secondary entry points in `.qx` files.** The compiler auto-imports from
  the right entry based on the syntax in the file: `state({…})`/`state([…])`/`state(new Map)` →
  `qat/deep`, `{try}` → `qat/boundary`, `transition:` → `qat/transition`, `define()` →
  `qat/element`, `{...spread}` → `qat/props`, `<Portal>` → `qat/portal`, `<Dynamic>` →
  `qat/dynamic`. Plain `.js`/`.ts` import explicitly. `qat compress` folds every entry point a chunk
  uses into that chunk. A Phase 2 compiler test proves each secondary entry is reachable only
  through syntax.
- **D3 — Budgets** (replace main §10 and the fix prompt's budget paragraph): `qat` core ≤ 4.1 kB
  with no further headroom — any addition must be paid for by an equal removal, and the PR shows the
  size diff; whole `qat` package (all entry points) ≤ 6 kB; typical app footprint (core + deep +
  router + store + load) ≤ 11 kB; all first-party packages (+ form + federate + head) ≤ 15 kB. The
  last two are added to size-limit when those packages exist (Phase 3/4).
- **D4 — Approved deviations.** `selector()` stays as runtime API (not a macro); it is needed when
  many rows compare against one selected value (see docs/runtime.md). `shallow` stays a
  compile-time macro for `signal(v)`; plain-JS docs write `signal()`.
- **D5 — Benchmark.** The in-repo harness is the CI gate, not the published number; its method is
  written in `benchmarks/js-framework-benchmark/METHOD.md`. The official js-framework-benchmark
  runner is the source of truth in Phase 6. Before Phase 2, at most one day of profiling on the thin
  rows (partial update, create 10k, append), findings recorded here.
- **D6 — Commits.** Conventional Commits; commit at least at the end of every phase and after every
  DECISIONS.md change; Phase 1 is tagged `phase-1`.
- **D7 — Environment prerequisite: Rust** (rustup, stable toolchain) is required from Phase 5 and
  is installed when Phase 5 starts, not before.
- **D8 — Spec sources.** The main spec is `CLAUDE.md`; the fix prompt is kept verbatim as
  `SPEC-FIX.md`. Where they conflict, the fix prompt wins; where either conflicts with an owner
  decision (D-entries), the owner decision wins.
- **D9 — `qat/deep/collections`.** Measured (gzip, incremental, all exports): `qat/deep` was +905 B
  over core, of which Map/Set support was +387 B — above the ~250 B threshold — so it is split:
  `qat/deep` (plain objects, arrays, `raw`) is **+559 B** over core and
  `qat/deep/collections` (Map/Set) is **+378 B** over `qat/deep`. `collections` is a side-effect
  module that installs the Map/Set handler into `deep()`; until it is loaded, Maps and Sets pass
  through as plain values. The compiler imports it when a `state` initializer is a Map/Set literal
  or `new Map`/`new Set` (D2's syntax rule); plain JS imports it explicitly. Once loaded it applies
  app-wide. `package.json#sideEffects` lists it and the internal chunks.
- **D10 — Thin-row profiling (D5 time box; done).** Rows: partial update, create 10k, append.
  Findings:
  1. Framework JS is a small share of these rows (≈ 0.6 ms of a 10 ms partial update at 4×
     throttling, for both frameworks); the gap was in Chrome style/layout.
  2. **Empty text nodes used as range markers inside `<tbody>` cost style/layout on every update.**
     A/B, 15 runs: partial update 1.077× with text markers vs 0.996× with comment markers. Fix:
     range and multi-node-row markers are comments (`Renderer.comment()` is back in the renderer
     interface).
  3. Qat's create paths spent more time in GC (7.7 ms vs 4.7 ms on create 10k). One cause: owner and
     observer arrays that grow from one to two entries are reallocated by V8 to 17 slots. Fix: arrays
     shorter than 4 are copied on append instead of pushed.
  Result (21 runs): partial update 0.976×, create 10k 1.014×, append 0.993×, create 1k 1.023×, run
  memory 1.074×. Cost: core 4.05 → 4.07 kB. Remaining memory gap: per-row closures (signal
  `set`/`update`, two event handlers, the `selector` cleanup); a shared-prototype signal was tried in
  Phase 1 and rejected (it slowed partial update to 1.068×).

## 2026-10-19 · Phase 2 runtime additions (source: project owner, after a size report)

- **D11 — `keep` leaves the core; package budget 6.1 kB.** The Phase 2 runtime additions
  (`insert(parent, value, marker?)`, `onError`, mount/event error routing; `qat/props`,
  `qat/portal`, `qat/dynamic`, `qat/style`; the custom-element protocol A1/A2/A7; `retry`) put the
  core at 4.23 kB and the package at 6.26 kB. Resolution: `branch(…, { keep })` became
  `keepBranch()` in `qat/keep` (core back to 4.06 kB), which moves into `@qat/router` in Phase 3
  (A11 keep belongs to the router; tabs in `@qat/ui` can import the router) and is excluded from
  the `qat` package budget meanwhile. After every safe trim the package was 6.04 kB; the owner set
  the **package budget to 6.1 kB** with the D3 rule (no headroom: additions are paid for by equal
  removals, and the PR shows the size diff). Measured increments over core (gzip): element +648 B,
  deep +562 B, collections +333 B over deep, props +227 B (A6 target ≤ 200 B — open), transition
  +220 B, keep +201 B, boundary +162 B, dynamic +85 B, portal +84 B, style +78 B.

