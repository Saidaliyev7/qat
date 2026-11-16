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

## 2026-10-19 · Phase 2 compiler (sources: main spec §4, fix prompt B1/B4/B5/B6/B9, A1–A7/A9)

- **D12 — Compiler architecture.** A hand-written structure scanner finds the `.qx`-only syntax
  (block tags, `|modifiers`, top-level `<style>`, adjacent roots) and replaces it with same-length
  placeholders, so the result is TSX with identical offsets; oxc-parser parses it; block heads are
  parsed separately at their original offsets and the JSX children are restructured into `Qx*` block
  nodes; a scope analysis resolves every reference; transforms register *replacements* on nodes and an
  edit-based printer prints the original text with replacements substituted, so untouched code is
  copied byte for byte and the source map falls out of the printed pieces. The common TypeScript
  syntax is erased by the printer; anything left (class member modifiers, …) is erased by Node's
  position-preserving `stripTypeScriptTypes` as a safety net. `enum`, `namespace` and constructor
  parameter properties are `QX-TS-UNSUPPORTED` (non-erasable; use a `.ts` module). The only
  dependency is oxc-parser.
- **D13 — *(Revised by owner, see D13 revised below.)* Deep or shallow is decided by the initializer (B4).** `state(v)` with a primitive literal,
  `null`, `undefined` or a template literal compiles to a plain `signal(v)` and plain writes;
  anything else compiles to `signal(deep(v))` and writes `x.set(deep(v))` (deep() is value-based,
  so a non-literal initializer that turns out primitive stays primitive). `new Map`/`new Set` as the
  initializer or in a write also imports `qat/deep/collections`.
- **D14 — `QX-REACTIVE-ARG` scope (B9).** The lint fires only for calls evaluated directly by
  setup code (component body or module top level), outside reactive positions and closures:
  `{format(n)}` re-runs anyway and `() => save(n)` reads at call time, so both are correct and not
  reported. Lint levels come from `package.json#qat.lint`, keyed by the code without `QX-` in lower
  case (`"reactive-arg": "off" | "warn" | "error"`).
- **D15 — Component events (A2/A3).** `on:name={fn}` on a component is the prop `'on:name'`;
  `let emit = emits<T>()` compiles to an inline
  `(type, args, options) => props['on:' + type]?.apply(options, args)`; `emit('x', a, b)` packs its
  payload (`emit('x', [a, b])`) using the `emits` type literal (tuple members are positional; other
  events take one payload plus an optional options object). Options travel as `this` to the listener;
  custom elements use them for `bubbles`. `bind:x` = getter `x` + `'on:update:x'` setter.
- **D16 — Children (A1).** `children: () => content`; `slot="name"` children go to
  `slots: { name: () => content }` with the attribute removed; a single arrow-function child is the
  render prop itself. Dev builds wrap the getter so a second evaluation throws. Since a function in
  content position is reactive content, `{children}` and `{slots.x}` insert them directly.
- **D17 — `render(fn, root, { onError })`, not `mount(App, root, …)`.** A9 names the app-mounting
  function `mount`, but `mount` is the lifecycle macro (principle 2: one word, one meaning), so the
  option lives on the existing `render`.
- **D18 — Error routing (A9).** An error goes to the nearest `{try}`; else to the `onError` of the
  `render()` root; else to the global `onError` handler, then `console.error` — it is not rethrown.
  Errors in mount hooks, effects, watches and `derived` (including a `derived` that throws while its
  reader is only being checked) reach boundaries; errors in delegated event handlers go to the
  global handler (boundaries never see them); listeners attached directly (`focus`, `capture`, …)
  are not wrapped.
- **D19 — Static values.** An expression with no calls and no member reads whose identifiers are
  all certainly non-reactive (functions, classes, consts initialized with literals/functions/
  objects, `qat` imports, non-keyed `{for}` items) is passed to components as a plain value, not a
  getter, and is never wrapped in `u()`. Everything else that is not declared by a macro in the file
  is read through `u()` in reactive positions (B1).
- **D20 — Generated names.** Runtime imports the user's code shadows are aliased
  (`import { on as _on$1 }`); a runtime name the user already imports from the same entry is reused;
  generated locals are `_name$N`; unused imports are dropped.
- **D21 — `define()` is a compiler global in `.qx` (D2).** It auto-imports from `qat/element`.
  Importing any secondary entry point explicitly in a `.qx` file is `QX-ENTRY-IMPORT` (with a
  fix-it removing the import).
- **D22 — CSS (B6).** Vue's strategy: the attribute goes on the last compound selector of each
  complex selector, after its last non-pseudo part; `:global(x)` unscopes only its own part (a last
  compound outside it is still scoped); `:deep(x)` scopes the compound before it; keyframes are
  renamed `name-hash` and `animation`/`animation-name` references follow; `@media`/`@supports`/
  `@container`/`@layer` recurse. CSS nesting is scoped too (see B6 complete, below). The hash is
  FNV-1a of the file path.
- **D23 — `insert(parent, value, marker?)`.** Solid's signature: with a marker, content goes before
  it; without, a reactive value is the element's whole content (one text node for text, no markers),
  so `<p>{x}</p>` costs no extra nodes. JSX text and attribute strings decode HTML entities (numeric
  and the common named ones) and follow React's whitespace rules.
- **D24 — Keyed `{for}` items.** With `key={…}` on the single direct child, the item is an accessor
  (`item()`); a destructured keyed item reads each field through it; the key function sees the plain
  item. Without a key, items are identity-keyed plain values and may be destructured directly.
- **D25 — Several roots.** `return <a/> <b/>` (whitespace between roots) compiles to an array; roots
  written with no whitespace between them are `QX-ADJACENT-ROOTS`.
- **D26 — `qat check` arrives with the compiler.** `@qat/toolchain` gets the `qat` binary now with
  only `check [dir] [--json]` (cross-file component protocol checks use each file's compile
  metadata); the remaining commands land in Phase 4. TypeScript's lib is ES2023 (`findLast`).
- **D27 — Constant bindings cost no memory; `text()` removed to pay for it (D3).** A render effect
  that read nothing on its first run can never re-run, so it is released from its owner right away
  (`textContent={id}` with a plain `id` no longer keeps a computation per row: the `.qx` benchmark's
  run memory was 1.133× Solid before, see `results/`). Core +30 B for this, paid for by removing
  the `text(node, fn)` binder (−30 B): the compiler never emits it, and `insert(el, fn)` (whole
  content, one text node) or `prop(textNode, 'data', fn)` do the same. Core stays 4.07 kB.
- **D28 — Benchmark parity for `.qx` (Phase 2 DoD).** Three fixes found by heap snapshots of the
  `.qx` build against the raw-API build: (1) binder thunks that only call a function are passed as
  that function (`() => n()` → `n` for a state/derived/keyed item, `() => f()` → `f` for a binding
  that is never reassigned): one closure less per binding; (2) content that is provably constant
  (`{id}`, `textContent={id}` on an empty element) is inserted once with no effect; (3) numbers
  reach the renderer's `text()` unconverted, so the DOM bindings convert them instead of JS
  (`'' + v` filled V8's number-to-string cache: +65 KB in the run-memory row). Result: the `.qx`
  benchmark uses the same memory as the raw-API version (3.13 MB vs 3.14 MB).

## 2026-10-19 · Owner review of Phase 2 (source: project owner)

- **D13 revised — deep-ness is decided per assigned value.** `state(obj)` with a plain object, array,
  Map or Set initializer is deep (unchanged). `state(null)`, `state(undefined)` and `state()` are
  *deep-capable*: a plain signal whose writes go through `deep()`, so any plain object/array/Map/Set
  assigned later is proxied and primitives pass through; files using this form import `qat/deep`
  (and `qat/deep/collections` when a Map/Set is written). `state(primitive)` is a plain signal
  (unchanged); `shallow(…)` is the explicit opt-out. Non-literal initializers stay value-based
  (`signal(deep(init))`, writes through `deep()`).
- **D14, D17, D18 approved** as recorded. The API is `render(App, root, { onError })`; the fix
  prompt's `mount(App, root, …)` was a naming collision.
- **B6 complete.** Attribute scoping now covers CSS nesting: nested selectors without `&` are scoped
  as implicit descendants, `&`-compounds refer to the scoped parent and are left alone, nested
  at-rules recurse (D22 updated). `u()` is never applied to identifiers bound inside the same
  reactive expression (callback parameters, destructuring, locals, loop bindings).
- **D29 — Budgets, frozen.** Whole `qat` package ≤ 6.5 kB gzip *including* `qat/keep` and
  `qat/deep/collections` (supersedes the 6.1 kB figure of D11, which was never an approved budget);
  core ≤ 4.1 kB with the D3 rule; `qat/props` accepted at 226 B. From now on a budget changes only by
  a decision recorded here with the owner's approval. Typical app ≤ 11 kB and all first-party
  packages ≤ 15 kB (D3) stand.


## 2026-10-19 · Phase 2b type system and editor support (sources: fix prompt B2/B3, owner review item 6)

- **D30 — Volar, not a custom position mapper (evaluated as asked).** `@volar/language-core` 2.4
  gives exactly the pieces B2 needs: a `LanguagePlugin` turns a `.qx` file into virtual code with
  offset mappings, `@volar/typescript`'s `proxyCreateProgram` runs the real `ts.createProgram` over
  it (for `qat check` and `.d.ts`), `@volar/language-server` + `volar-service-typescript` give the
  LSP on the TS language service, and its `createLanguageServicePlugin` gives a tsserver plugin from
  the same language plugin. One mapping table serves all four; diagnostics, completion, rename and
  navigation are mapped back by Volar. A custom mapper would duplicate that and still need the LSP.
  Cost: tooling-only dependencies (`@volar/*` 2.4.28, pinned), nothing in the runtime.
- **D31 — Shadow TSX design (qx2tsx, in `@qat/compiler`).** The shadow is the source copied verbatim
  and mapped 1:1, with macros as typed globals (`types/qx-env.d.ts`, referenced by each shadow), so
  TS errors land on the user's own text. Blocks become statement IIFEs (`{if}` → `if`, `{for}` →
  `for`, `{switch}`, `{try}/{catch (err, retry)}`) so narrowing is TypeScript's own (B3). Identifiers
  the compiler reads through `u()` are wrapped in a typed `__qx_u` (B1). A component's returns are
  wrapped as `__qx_ret(content, exposeHandle, emit)` so its type carries the handle and events;
  `<style>` and `|modifiers` are dropped. Adjacent roots become an array (also when only a line
  break separates them).
- **D32 — JSX typings (`qat/jsx-runtime`, shared by `.qx` shadows and `.tsx`).**
  `LibraryManagedAttributes` derives a component's `on:x` props (from `emits<…>()`), `bind:x` props
  (from `update:x` events; the bound prop becomes optional) and `ref` (only with `expose()`; typed
  as the handle; `Expose<typeof C>` names it). Elements take their writable DOM properties plus an
  explicit list of HTML/SVG attribute names; there is deliberately **no** `[attr: string]`
  catch-all: it disables contextual typing of `on:` handlers (verified) and hides attribute typos.
  Names with `-` (`data-*`, `aria-*`, `stroke-width`) are always accepted by TypeScript; custom
  elements (`x-y`) accept anything.
- **D33 — Defaults without a tsconfig.** `qat check` uses the project's `tsconfig.json` when there
  is one (with `.qx` as an extra extension). Without one: `strict` with `noImplicitAny: false`,
  `jsx: preserve`, `jsxImportSource: qat`, bundler resolution, ES2022 target, ES2023 + DOM libs,
  `allowJs`, `skipLibCheck`. A TS error inside the span of a compiler error is reported once (the
  compiler's). Cross-file protocol errors are reported on the attribute (`on:x`, `bind:x`, `ref`).
- **D34 — Packages and layers.** `@qat/language` (Volar plugin, `checkAll`, `emitDeclarations`,
  the LSP server), `@qat/typescript-plugin` (CommonJS tsserver plugin, so `.ts`/`.tsx` files see
  `.qx` imports in an editor's built-in TypeScript) and `qat-vscode` (client, `.qx` grammar,
  `typescriptServerPlugins`) join layer 3 with the compiler and toolchain. The CLI gains
  `qat check` with TypeScript (`--no-types` keeps the compiler-only check), `qat dts [--out]`
  (`<name>.qx.d.ts`, which plain `tsc` resolves for `import './x.qx'`) and `qat lsp`.
- **D35 — Static attributes (owner item 4, time-boxed).** Compile-time constants fold into the
  template with no binder: literals, `const` bindings initialized with one (`const SIZE = 3`), and
  arithmetic/comparison/unary/conditional/template combinations of those, in attributes, text
  children, `class:x` (→ `classList.add` once) and `style:x` (→ `style.setProperty` once). Zero
  runtime bytes. **Open issue:** values that are static but not known at compile time (a non-keyed
  `{for}` item, a function or class binding) still go through `attr(el, n, () => v)`, whose effect
  D27 releases right after its first run (an allocation, no retained memory). The fix is binders
  that accept a plain value (measured +24 B core: 4.066 → 4.090 kB); under D3 that needs an equal
  removal, so it waits for the owner's call rather than a budget trade.
- **D36 — `state<T>(…)` with a primitive-only `T` is a plain signal (refines D13 revised).** A type
  argument made only of primitive and literal types (`state<number | null>(null)`,
  `state<'a' | 'b'>()`) needs no proxy, so writes skip `deep()` and the file does not import
  `qat/deep`. Found by the Phase 2b benchmark pass: the `.qx` app's `let selected = state(null)` had
  become deep-capable under D13 revised (select row 1.17–1.47× Solid, bundle +1.4 kB); typed as
  `state<number | null>(null)` its output is Phase 2's again (select 0.81×). Also: string DOM
  properties accept numbers in the JSX types (`textContent={id}`); the DOM converts them (D28).
  `qat check` on the benchmark app found 6 real type errors (`shallow([])` is `never[]` under
  strict, untyped props); the app is now typed and checks clean.

## 2026-10-19 · Owner review of Phase 2b (source: project owner)

- **D36 approved.** A primitive-only type argument compiles to a plain signal; object types and
  untyped `state(null)` stay deep-capable. The three cases, the benchmark finding behind them, and
  `shallow<Item[]>([])` as the idiom for empty arrays under `strict` are on `docs/reactivity.md`.
- **D3 clarified; D35 completed.** The core's 4.1 kB is a hard limit; "paid for by an equal
  removal" applies only to an addition that would cross it. Binders (`attr`, `prop`, `toggleClass`,
  `style`) now take a plain value as well as a getter: a value that cannot change but is not a
  compile-time constant (an unkeyed `{for}` item, a `const` of unknown value) is written once and
  creates no effect. Values that are or may be functions, and custom-element props of unknown type,
  stay getters (a binder treats a function as one). Core 4,066 → 4,090 B.
- **Row 03 closed as noise** (30-run spreads of all three builds overlap; table in
  `benchmarks/js-framework-benchmark/README.md`). **Row 04 stays open** as "sub-millisecond, noisy";
  the harness always prints its spread and reports quote min / median / max.
- **The benchmark app stays typed;** the bench CI job runs `qat check` on it.
- **Additions prompt** (`qat-additions-prompt.md`) is in the repo and wins over the main and fix
  prompts where they conflict. §3 is implemented in Phase 2b; §4, §5.1–5.2 in Phase 3; §2, §5.3 in
  Phase 4. Its §1.4 budgets (6 kB package) are superseded by D29 (6.5 kB, owner, 2026-10-19).

## 2026-10-19 · Phase 2b: the standard `.tsx` surface (source: additions prompt §3, owner review)

- **D37 — Compile targets have no runtime code.** In `.tsx`, `state`, `shallow`, `derived`, `load`,
  `effect`, `watch`, `mount`, `unmount`, `idle`, `provide`, `inject`, `raw`, `untrack`, `batch`,
  `emits`, `expose`, `define`, `Portal`, `Dynamic`, `If`, `For`, `Switch`, `Case`, `Default`, `Try`
  and `withModifiers` imported from `qat` are compile targets: the compiler lowers each to exactly
  what the `.qx` macro or block produces and drops the import specifier. They are declared in
  `qat`'s types (`types/index.d.ts`) and absent from its runtime, so uncompiled code importing one
  fails at link time (stronger than §3.1's "throws in dev", at zero bytes). The compiler decides by
  extension: `.tsx`/`.jsx` are never scanned for `.qx` syntax, and macro names are ordinary
  identifiers there. In `.qx`, the control-flow components still compile but warn
  (`QX-CONTROL-COMPONENT`).
- **D38 — Modifiers in `.tsx` are `withModifiers(fn, ['prevent', …])`.** `on:click|prevent` is not
  valid JSX, so `tsc` and Prettier cannot read it; the shape is Vue's `withModifiers`. With a
  literal list it compiles to the same code as the `.qx` modifiers.
- **D39 — `x.set(fn)` with a function literal is an updater.** It compiles to `x.update(fn)`; any
  other argument is stored as the value, so a signal can still hold a function. The runtime's `set`
  is unchanged. `state()` returns `State<T>` (= `Signal<T>` plus the updater overload).
- **D40 — `<For>`.** `<For each={…} key={(item) => …}>{(item, index) => …}</For>`: with `key` the
  item is an accessor (`item()`, rows matched by key, as `.qx` keyed items); without `key` it is
  the value (destructuring allowed). The index is an accessor. `<If fallback={<If …>}>` is an
  else-if chain. Control-flow components live in JSX children, like blocks: as a component's root
  they are `QX-CONTROL-ROOT`.
- **D41 — Props are the same on both surfaces.** Destructured props in `.tsx` compile exactly as in
  `.qx` (`props.x` reads, so they stay reactive). A `.tsx` component declares what `.qx` infers:
  events with `Events<E>` (`on:x` and `bind:x` props) and the handle with `ref?: Ref<H>`; `bind:`
  takes the signal itself.
- **D42 — Parity.** "Byte-identical after formatting" means equal after esbuild reprints both
  outputs. Two compiler changes made outputs agree, both to the benefit of `.qx` too: the scope
  attribute is hashed from the path without its extension (`card.qx` and `card.tsx` agree), and a
  write whose value is always primitive (`n.set(n() + 1)`, `n = a + b`) skips `deep()`. `u()` stays a
  `.qx`-only feature (§3.1: in `.tsx` a reactive read is always a call), so pairs whose `.qx` half
  would read a value of unknown reactivity in a reactive position are not byte-identical by design.
  The built-in globals (`Portal`, `Dynamic`, `define`) are no longer aliased in `.qx` output.
- **D43 — Editor and migrate.** The `.qx` TextMate grammar covers blocks, macros, directive
  attributes, modifiers and `<style>` (verified in VS Code by captured token scopes). `qat migrate`
  exists as a hook (`--to tsx` default, `--to qx`); the command is Phase 4. Packaging the extension
  as a `.vsix` is Phase 6 (open).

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

## 2026-10-19 · Phase 4 federation budget (source: project owner, answering a stop-for-decision)

- **D60 — `@qat/router` ≤ 2.7 kB** (was 2.6 kB, D44; 2,598 B before this change). `remote()` in
  the route table needs the router to load a table lazily. Options offered, measured: generic
  lazy child tables in the router, `layout(c, () => import('./admin/routes.js'))` under a
  `'/admin/**'` key, with `remote()` in `@qat/federate` built on it (2,668 B, +70 B — chosen);
  `remote()` exported by the router itself (2,701 B, +103 B); keep 2.6 kB by having `federate()`
  fetch every remote's routes module at boot (0 B; boot then waits on every remote). The lazy table
  loads after the route's guards run (a rejected visitor fetches nothing), replaces the route in
  place under its prefix, and renders below the layout's outlet.

## 2026-10-19 · Phase 4 federation (sources: main spec §8, fix prompt B7, the owner's Phase 4 message)

- **D61 — `qat.federate.js` is the convention** (the one file federation adds; no config file
  otherwise): `{ name, exposes, remotes, shared, framework, overrides }`, or a function of
  `{ env, mode }` returning that (so a shell can read `PUBLIC_QAT_OVERRIDE_TOKEN`). `name` is a
  lowercase identifier: it becomes the import prefix (`payments/routes`).
- **D62 — What is shared.** `qat` and every `@qat/*` dependency (a bridge included, since
  `federate()` imports it by name) are always shared and singletons; `shared: [...]` adds others.
  `@qat/federate` itself is not shared: its boot is inlined, `remote()`/`expose()` are bundled.
  A federated build keeps shared packages out of the app's chunks and builds each entry point of
  each once into `assets/shared/` (other shared specifiers stay imports), so `qat/deep` and `qat`
  of one party are always one build.
- **D63 — `qat.json`**: `{ name, framework, exposes: { './x': file | { file, props, events } },
  shared: { pkg: { version, imports: { specifier: file } } } }`, files relative to the manifest.
  Exposes are mapped as `<name>/<path>`.
- **D64 — The boot.** `@qat/federate/boot` imports nothing; `qat dev` and `qat compress` inline it
  (an IIFE) in index.html in place of the entry's module script, then import the entries in
  document order. No modulepreload in a federated shell (its modules wait for the map). A
  `QatFederationError` is printed on the page and nothing starts. A remote whose manifest fails is
  reported and left out; its routes fail through the router's `catch`.
- **D65 — Version rules** (B7 made concrete): the compatibility key is the major, or `0.minor`
  below 1.0. Singletons: one key across all parties or the error; the highest version of it for
  everyone. Non-singletons: the shell's key for every party on it (else the highest key);
  other keys get `scopes` per remote directory. A shell copy already in an import map (`qat dev`)
  is not remapped (a later map cannot), but versions are still checked.
- **D66 — `remote(name, path)`** is `layout(outlet, () => expose(name, path))` on the router's lazy
  child tables (D60); a remote's `routes.js` exports a bare table (compileRoutes now compiles
  `export default { … }` tables too).
- **D67 — `@qat/bridge-react`.** Remote side: `adapter(Component, { createElement, createRoot })`
  (React passed in, so the bridge imports no React); `qat federate` generates it per expose for
  `framework: 'react'` and builds with React's JSX, nothing shared. Shell side (719 B): a Custom
  Element `<remote>-<expose>` per expose; declared `props` are properties and kebab-case
  attributes, declared `events` arrive as `on<Event>` props and leave as `CustomEvent(detail)`;
  React's root is kept across a move and unmounted on removal. Props must be declared in the
  manifest (a Custom Element cannot intercept unknown properties).
- **D68 — `@angular/elements` (evaluated, not built).** It already does the shell half of our
  contract: `createCustomElement(Cmp, { injector })` maps inputs to properties/attributes and
  outputs to `CustomEvent(detail)`, so a `bridge-angular` shell side is a few lines (or none — the
  remote can define its elements itself, with our tag naming). The cost is the build: Angular needs
  its AOT compiler (ngtsc), which Rolldown does not run. Estimate: **2 days** if Angular remotes are
  built by the Angular CLI (an entry that bootstraps `createApplication()` and defines the
  elements) and `qat federate` only writes `qat.json` from that output (`framework: 'angular'`) and
  the e2e; **4–5 days** if `qat federate` must compile Angular itself through a Vite plugin
  (`@analogjs/vite-plugin-angular`) on the adapter. Each Angular remote carries Angular itself,
  zoneless, ≈ 45–60 kB gzip.
- **D69 — Test harness.** The version tests rewrite the shell's document with Playwright's
  `page.route`; a fulfilled document has no IP address space, so Chrome's Local Network Access
  check blocks its fetches to localhost. `examples/federation/playwright.config.js` runs Chrome
  with `--disable-features=LocalNetworkAccessChecks`; nothing in the product depends on it.

## 2026-10-19 · Phase 4 addition: HMR across federation (source: project owner, "Scope addition to Phase 4 — HMR across federation")

- **D70 — Dev manifest.** A remote's `qat dev` serves `/qat.json` in dev form: exposes at its
  per-file URLs, `dev: true`, `hmr: "ws://host:port/__qat/hmr"` (the dev socket's path for every
  app is now `/__qat/hmr`), and `imports`: its own packages (its import map minus the shared
  ones), which `federate()` puts in `scopes` for that origin — so a remote's non-shared
  dependencies resolve on a shell page that has never heard of them. CORS on every response.
  Re-read on each request (a changed `qat.federate.js` is served at once).
- **D71 — One client per page, many sockets.** A remote's modules import `/@qat/hmr.js` from its
  own server; that instance hands `hot`/`overlay` to the first client on the page
  (`globalThis.__qat_hmr_client`), so there is one registry and one swap mechanism over the one
  runtime. The client connects to its own server and to each dev remote's `hmr`; messages carry
  `{ remote, kind, file, files, affected }` and resolve against the socket's origin. B10 keys of a
  remote's files are `<remote>:<path>#<name>`. In a production shell (`--shell`) the remote's own
  client is the first, so the remote still hot-swaps.
- **D72 — Update kinds across apps** follow additions §2.2 unchanged. A remote `routes.js` (a bare
  table) re-executes and the router's dev hook (`__table`, stripped from builds) replaces that
  table's routes in place, reusing each level whose path, depth and module are unchanged, then
  re-matches: the current page instance is kept. A full reload states its reason in the overlay
  after the reload (sessionStorage): `payments: qat.federate.js changed — exposes and shared
  packages are part of the import map, which cannot change in place`.
- **D73 — Remote URL overrides in dev.** `qat dev --remote payments=http://localhost:5174` (a base
  URL gets `/qat.json`) and `PUBLIC_QAT_REMOTE_PAYMENTS` in `.env.development`; `--remote` becomes
  that variable, and `federate()` reads it only when `import.meta.env.DEV` (stripped from builds).
- **D74 — `--shell` and `overrides`.** `qat dev <remote> --shell <url>` opens the shell with
  `?__qat_override=<token>&__qat_remote=<name>=<dev manifest>` (`--token`, else the remote's
  `PUBLIC_QAT_OVERRIDE_TOKEN`; `--no-open` prints it). `federate({ overrides: { token } })`
  accepts it only on a token match, keeps it in localStorage (`qat:override`) until
  `?__qat_override=off`, and only for remotes the shell already has; without `overrides` nothing
  is read. The token is a switch, not a secret (it is in the page): documented as a staging-build
  setting. The floating panel (remotes, dev/built, host, override/env) is in dev builds only
  (`import.meta.env.DEV`); `@qat/federate` with all of this: 1,798 B of 2 kB.
- **D75 — Other frameworks** keep their own tooling's HMR; the bridge re-passes props when an
  element is defined again (no cross-framework swap).

## 2026-10-19 · Phase 4 migrate (sources: main spec §11, additions §3 and §5.3, the owner's Phase 4 message)

- **D76 — `qat migrate` is a codemod on the oxc AST**, re-printing the source with rules applied
  (nested rewrites compose; untouched code keeps its text and comments). It rewrites in place:
  JSX files become `.tsx` (default) or `.qx` (`--to qx`), a file whose JSX is gone (`main.jsx`)
  becomes `.js`, relative imports get the new names with extensions (the browser needs them),
  index.html's entry is updated. `--dry` writes nothing; `--json` prints the report.
- **D77 — Coverage** is counted per React construct met (an import, a hook call, a setter call,
  an event or `className`, a conditional, a `.map`, a styled component and each of its
  interpolations, a route, a provider…): converted automatically or left as `// TODO:qat` with the
  original. examples/migrate/react-checkout (11 files: hooks, react-router, react-query, zustand,
  styled-components, context, a reducer, a custom hook, forwardRef): **117/121 (97%) to .tsx,
  100/104 (96%) to .qx**, every output compiling with no diagnostics. Left by hand: two `NavLink`
  active classes, `forwardRef` (a Qat parent's ref gets what the child `expose()`s), and a styled
  interpolation that reads the theme.
- **D78 — Conversions that are not one-to-one in §11**, chosen to keep behavior:
  `useReducer(r, init)` → `state(init)` + `dispatch = (a) => s.set(r(s(), a))`;
  `useMutation({ mutationFn, onSuccess, onError })` → an object with `mutate()` and a
  `<name>Pending` state; `useQuery` destructuring → reads of `load()` fields (`isLoading` →
  `loading`, `refetch` → `reload`) with `queryKey` as a key *function* (it re-keys when its state
  changes); `createContext(d)` → a token object `{ default: d }` and `inject(T) ?? T.default`;
  `<Ctx.Provider value={{…}}>` → `provide(Ctx, { get k() { return … } })` (live getters);
  `<Routes>` → a generated `routes.js` with that component as the root layout and its
  `<qat-outlet />` in place (an optional `:param?` is two routes); zustand `create` → `store()`
  (non-function fields are state, functions calling `set` are actions rewritten as writes, the
  others derived), selectors → the store's own signal/computed/action. User names that collide with
  Qat's (`state`, `ref`, …) are renamed (`stateValue`, `forwardedRef`).
- **D79 — Custom hooks follow the closure rule**: a project function named `use…` is converted to
  the runtime API (`signal`, `computed`, `effect`), its parameters become accessors (read as
  calls), it returns its signal, and every call site passes `() => value`. Without this a
  migrated `useDebounce(query, 200)` would capture the value once.
- **D80 — styled-components / emotion**: the template becomes a class rule (in `<style>` for .qx,
  in `<File>.css` imported `with { scope: 'component' }` for .tsx); each interpolation that is a
  function of props becomes a custom property bound per element with that element's props
  substituted, and props only the styles read are dropped from the element. The fix prompt's
  `style:--var` is written as `style={{ '--x': … }}`: a JSX attribute name cannot start with `--`,
  and the object form compiles to the same one binding per property (`setProperty`).
- **D81 — `--audit` verdicts**: the §11 dictionary first (react, react-router, react-query/swr,
  zustand/redux, styled/emotion, react-hook-form/formik, helmet, classnames/clsx, transition libs,
  prop-types, vite/plugin-react → replaced by); known React frameworks and renderers (next, gatsby,
  remix, react-native, expo, r3f) → no equivalent; otherwise the package's own metadata when
  installed (a `react` dependency or peer → keep via bridge-react), else its name
  (`@mui/*`, `react-*`, …) → keep via bridge-react; the rest → works as is.
- **D82 — `navigate(to, { replace })` from `@qat/router`** (the app's router, the last one
  created): what `useNavigate()` migrates to, and the way to navigate from code that does not hold
  the router. +18 B (router 2,687 B of 2.7 kB). No semantic change to existing APIs.
- **Compiler fix (D56 note):** a `.tsx` component returning an array (`return [<h1 />, <p />]`, as
  docs/tsx.md shows) was not recognized as a component; `returnsJSX` now accepts arrays. Test:
  `packages/compiler/test/tsx/run.test.ts`.

## 2026-10-19 · Phase 4 init (source: the owner's Phase 4 message; D46)

- **D83 — `qat init [dir] [--shell | --remote <name>]`** writes package.json (`qat`, `@qat/router`;
  `@qat/toolchain` as the dev dependency; scripts dev/compress/preview/check), index.html,
  src/main.js, src/routes.js, src/pages/home.qx and 404.qx, src/global.css, .gitignore — and no
  config file (no tsconfig either: `qat check` uses one only if the project has it). The
  federation "inline bootstrap from qat init" is realized as: `--shell` writes `qat.federate.js`
  and `qat dev` / `qat compress` inline the boot from it into index.html (D64), so the inlined
  code always matches the installed `@qat/federate` instead of being a copy frozen at init time.

## 2026-10-19 · Phase 4 toolchain (sources: main spec §9, additions §2 and §5.3, fix prompt B10/B11, the owner's Phase 4 message)

- **D84 — `qat dev`.** A node `http` server, no bundle: per-file transforms cached by mtime;
  node_modules through an import map injected before any module (`/@modules/<pkg>/…` for ESM;
  CommonJS pre-bundled once by esbuild with named-export wrappers into `node_modules/.qat/deps`,
  re-done when the lockfile or the package set changes); `?import` turns CSS, JSON and assets
  imported from JS into modules; `--proxy prefix=url` (repeatable); single-page fallback to
  index.html; CORS on every response. Cold start on examples/shop: 12–15 ms (target < 100 ms,
  asserted in `packages/toolchain/test/dev.test.ts`).
- **D85 — HMR mechanism.** The compiler's dev output (`hmr: true`) wraps each named component in
  `hot.c(url, name, impl, signature)` and each `state` in `hot.s(name, initializerKind, make)` /
  module state in `hot.m`; plain `.js` modules get `export const x = store(…)`/`signal(…)`
  instrumented as `hot.store`/`hot.signal` (keyed by file and export name). A swapped instance
  lives between two stable comment markers: the swap disposes its owner (effects, `watch`, loads,
  listeners — the normal unmount path), removes its DOM, and runs setup again in a new owner whose
  mount hooks run after insertion; the old wrapper identity stays, so parents, the router and
  `keep` caches hold the same function. A store keeps its signals; its actions and derived read
  the live definition (derived recompute on swap). The server decides the kind from the previous
  and new transform (only the `_hot$css` call differs → `style`), walks importers up to the first
  module that can absorb a change (a hot component module, `routes.js`, a module whose exports are
  all instrumented store/signal), and versions the chain (`?t=`) so re-executed boundaries import
  the new code. The router's dev hook (behind `import.meta.env.DEV` and the dev client's flag,
  stripped from builds) swaps a re-executed table into the live router, reusing each level whose
  path, depth and module are unchanged. Layouts re-rendered by a swap refill their outlet through
  a host hook (`Symbol.for('qat.hot')`). Focus (by id) and scroll are restored.
- **D86 — HMR latency.** Files the page uses are also watched directly (kqueue): the recursive
  watcher (FSEvents) batches quick successive writes into ~40 ms. The §2.4 matrix waits for network
  idle before each edit, since right after a load the router's viewport prefetch is still
  evaluating page modules on the main thread; measured from the file write to the applied update:
  4–18 ms on examples/shop, 6–14 ms over two hops across federation. A kept page that is not in the
  document when its component is swapped keeps its old version until the next swap.
- **D87 — Package builds define `import.meta.env.DEV` as false** in `dist/min` (what size-limit
  measures and what compress inlines), so dev-only branches cost 0 B; `dist/` keeps them for
  `qat dev`. Router min with the dev hooks present in `dist/`: 2,687 B.
- **D88 — `qat compress`.** Rolldown with a `qat` plugin (the compiler with `extractCss`, the route
  compiler, env checks, CSS and asset loaders); `qat` and `@qat/*` in one `qat` chunk; CSS per chunk
  keyed by the chunk's modules (file names are not final in `renderChunk`), the entry route's CSS
  inlined, a lazy chunk's loaded next to it via `import.meta.url`; `manifest.json`;
  `--sourcemap [hidden]`; `--analyze`; `--out`, `--mode`. examples/shop: 15 chunks, 0.1–0.4 s,
  initial route JS 10.42 kB gzip (≤ 15 kB); 10k lines / 100 routes: 0.35–0.5 s (< 5 s).
- **D89 — Env.** `.env`, `.env.local`, `.env.<mode>`, `.env.<mode>.local`; the browser sees
  `MODE`, `DEV`, `PROD` and `PUBLIC_*` only; `QX-ENV-UNKNOWN` (a name no file defines) and
  `QX-ENV-PRIVATE` (a non-public name in client code) are compile errors in `.qx`, `.tsx`, `.ts`,
  `.js` and `routes.js`; `env.d.ts` is generated; dev prepends `import.meta.env = {…}` to a module
  that reads it, compress defines the values.
- **D90 — Plugins.** `package.json#qat.plugins` (D61's sibling convention): Vite plugin factories
  with options. The adapter gives Vite plugins a resolved config with `createResolver` (resolving
  `exports` with custom conditions — Tailwind's `style`), honors `apply`/`enforce`/hook filters,
  `configureServer` (connect-style middlewares), `transformIndexHtml`, and `addWatchFile` (a
  stylesheet built from sources is rebuilt when they change). Bare specifiers a plugin resolves are
  served as `/@id/<id>` in dev. In compress the same plugins run in Rolldown; CSS ids are left to
  the CSS pipeline so CSS plugins see CSS in both. `@tailwindcss/vite` imports `vite`, so the
  example installs it as the peer; qat never runs it. Verified: Tailwind v4 and unplugin-icons, in
  dev (including a class added while running) and from dist/.
- **D91 — Stylesheets (additions §5.3).** `sass-embedded`, `postcss` and `tailwindcss` are
  optional peers, resolved from the project's own node_modules only (not `NODE_PATH`), with an
  error naming the package or the missing `postcss.config.js`; `<style lang="…">` and `@apply` are
  preprocessed before the compiler scopes the block, in dev and compress alike; a preprocessing
  error is an overlay (`QX-STYLE-PREPROCESS`). Lightning CSS reads the project's browserslist.
  Scoping stays D22 (the attribute on each selector's last compound).
- **D92 — Fix found on the way:** CSS of lazy chunks was not in `manifest.json` (and the entry's
  inlined CSS was also written as a file); both fixed with tests. The shop gained a small `Likes`
  counter on the home page (the HMR matrix's subject).

## 2026-10-20 · Owner review of Phase 4 (source: project owner, "Phase 4 accepted")

- **D60–D92 approved.**
- **D93 — `@qat/bridge-react` budgets:** shell side ≤ 1 kB, remote side ≤ 300 B (size-limit).
  `bridge-angular` gets the same budgets.
- **D94 — The compiler stays TypeScript for v1; no Rust port.** Measured: bundling already runs in
  Rust (Rolldown); the TS compiler builds 10k lines in 0.35–0.5 s and starts `qat dev` in 15 ms,
  inside the Rust-phase targets. A port would add 15–20k LOC, a second implementation to keep in
  sync, and weeks before launch, for no measured gain. Rust is reserved for hot spots proven by
  the Phase 5 scale tests (ported alone, via napi, and only if profiling shows the compiler rather
  than I/O). The in-browser playground runs the TS compiler directly (no WASM). Messaging: "Rust
  bundler, TypeScript compiler". This replaces CLAUDE.md §9's Phase 5 plan and §12 Phase 5.
- **D95 — HMR known limits** (documented in docs/dev.md): the dev import map cannot remap a newer
  remote `qat` minor; the override token is a switch, not a secret (staging builds only). The
  hidden kept page showing its previous version is fixed in Phase 5.
- **D96 — The benchmark is re-run at the end of every phase**, even when the core is unchanged.
- **Spec gap, still open:** the owner says `qat-main-prompt.md` is in the repository root; it is
  not on disk (checked 2026-10-20). §12 Phase 6 and the Phase 7–12 roadmap are to be read from it.
- **D97 — `@qat/load` "+3 B" explained: no change.** The minified `load` built from the `phase-3b`
  tree is byte-identical to today's (`cmp`), with the same esbuild 0.28.2; the one build-script
  change since (the `import.meta.env.DEV` define, D87) does not touch it. The file measures
  1,154 B in size-limit (its gzip) and 1,152 B in `scripts/size-packages.js` (gzip level 9). The
  1,151 B in D59 was written in the same commit as the code and was measured on an intermediate
  state of that commit, before its last edit. Reports use size-limit's figure from now on:
  **1,154 B**, unchanged since phase-3b.

## 2026-10-20 · Phase 5 scale (source: the owner's Phase 5 message, item 1)

- **D98 — Scale results and the Rust decision.** On a generated 103k-line app (1,000 routes, 300
  components; `benchmarks/scale`): dev cold start 12 ms, HMR 18 ms (leaf) / 38 ms (shared),
  compress 2.8 s, check 11.1 s, VS Code completion 98 ms median (2,045-line `.qx`). `check` first
  missed (22 s): the profile put 70% in TypeScript's checker, 14% in Qat's compiler, I/O at noise —
  not a compiler hot spot, so **no Rust**. Fixed in TypeScript: tag attribute types are flattened
  (`Flat<>` inside `ElementAttributes`, messages keep the alias name), and projects of more than
  200 files are type-checked in up to 8 worker threads (`QAT_CHECK_WORKERS` overrides), each
  program rooted at its shard of files plus the project's `.d.ts`; the diagnostics equal a serial
  check (test in packages/language/test/corpus.test.ts; TypeScript may print a large type's
  members in another order).

## 2026-10-20 · Phase 5 playground compiler (source: the owner's Phase 5 message, item 2; D94)

- **D99 — `@qat/compiler/browser`** (`dist/browser/qat-compiler.js`, built by
  `packages/compiler/build-browser.mjs` as part of the package build): the same TypeScript
  compiler — `compile`, `check` (the compiler's diagnostics, no TypeScript language service),
  `compileRoutes`, `qx2tsx` — in one ESM file with no imports. What the compiler took from Node
  now sits behind `src/platform.ts`, with `platform.browser.ts` swapped in for the browser (POSIX
  paths, no file reads — `options.readFile` — and no TypeScript stripper: its safety net reports
  `QX-TS-UNSUPPORTED` instead). The parser is oxc's own WASM build
  (`@oxc-parser/binding-wasm32-wasip1`; preview1, no threads, so no cross-origin isolation),
  inlined as base64 so the file needs nothing beside it. This is a dependency of the parser, not a
  WASM port of the compiler (D94). **Size: 2.33 MB, 774 kB gzip, of which the WASM is 1.47 MB
  raw.** In Chrome: loaded in ~95 ms, a 12-line component compiled in ~11 ms. Output and
  diagnostics equal the Node build's (test). `examples/playground` is the page (editor, output,
  diagnostics as you type; Playwright). pnpm installs the wasm32 binding through
  `supportedArchitectures` in pnpm-workspace.yaml.

## 2026-10-20 · Phase 5 language addition found by the external migrate (source: the owner's Phase 5 message, item 3)

- **D100 — A block can be a component's result.** React apps return early (`if (!user) return
  <Login />`) and return conditionals at the root; after migrate those became a root `<If>`/`{if}`,
  which the compiler rejected (`QX-CONTROL-ROOT`, a parse error in `.qx`). Now `return <If …>` in
  `.tsx` and `return ({if (…)}…{/if})` in `.qx` (also `{for}`, `{switch}`, `{try}`, and next to
  other roots) render the block as the result: `branch(…)`/`list(…)` is what the component returns.
  `.qx` mechanics (offsets kept): the scanner writes a synthetic fragment over the block's own
  tags — `{if (x)}` → `<>{0   }`, `{/if}` → `{}</>` (a closing placeholder may be an empty
  container) — recognized only where an expression starts (after `return`, `(`, `=>`, `,`) and only
  when the head is followed by the tag's `}` (a function body `{ if (x) … }` is not a block). The
  shadow types the block the same way (narrowing works). Anywhere else outside JSX children a
  control component is still `QX-CONTROL-ROOT`. No runtime change.

## 2026-10-20 · Phase 5 external migrate validation (source: the owner's Phase 5 message, item 3)

- **D101 — Honest coverage and the external app.** Coverage now also counts what migrate does
  not know: a scan of each converted file counts React still present (imports of React packages,
  `React.*` types, unconverted `use*` hooks, `className`/`htmlFor`/`onX` on elements, React
  components left undefined, `.map` in JSX, class components) and every compile error of the
  output, all as left by hand; each construct is counted once. Test files (`*.test.*`, `*.spec.*`,
  `setupTests`, `__tests__`) are left as they are and listed. On
  angelguzmaning/ts-redux-react-realworld-example-app (RealWorld/Conduit, React 17 + Redux
  Toolkit + react-router 5, MIT, commit cb39756; 44 files / 2,423 lines + 18 tests / 2,352
  lines): **first run 245/281 (87%), 36 left; after 291/303 (96.0%) to .tsx, 12 left; 291/304
  (95.7%) to .qx, 13 left.** These numbers, not the sample's, are the launch figures. Saved in
  `benchmarks/migrate/realworld-*.json`.
- **D102 — What changed in migrate for it** (each tested on the sample or the app): React types →
  DOM/Qat types; react-router 5 (`<Switch>`, `<Route>` with a child/`component`/`render`, route
  wrappers kept as routes with a guard TODO, `<Redirect>` → a `redirect()` route, `exact`-less
  paths get `/**`, named-export pages and layouts loaded as `import(…).then((m) => m.X)`);
  `.map` rows with statements before the return, conditional rows, nested maps, destructured
  items, `&&`-guarded lists; object-literal spreads on elements expanded; `useLocation()` →
  `window.location` (a page is created per navigation); a project hook's parameters are accessors
  only where they are values (a parameter typed as a function or called in the body is passed as
  is — decided per hook in a project pre-pass); destructuring a hook's result reads its accessor;
  React's early return and a render that returns a computed expression become a function result
  (`return () => { … }`), statements before the first early return staying setup; render props
  and children as a function are recognized, and a component returning `children(value)`
  re-renders when the value changes; names colliding with Qat's include function declarations;
  `HashRouter` is counted as left by hand (hash links). Compiler support this needed: D100 (a
  block as the result) and a zero-parameter function as a component's result (reactive content;
  a function with parameters — a HOC's — is not).
- **D103 — `--write-package`** rewrites package.json from the audit: "replaced by" packages go,
  their Qat packages come (`qat`, `@qat/router`, `@qat/store`, `@qat/load`, `@qat/form`,
  `@qat/head`, `@qat/toolchain`; `@testing-library/dom` for `@testing-library/react`), "keep via
  bridge-react" adds `@qat/bridge-react`, everything else stays; `start`/`dev`/`build`/`preview`
  scripts move to `qat dev`/`qat compress`/`qat preview`; `react-scripts test`/`eject` are
  reported as having no equivalent. Audit verdicts revised: `redux`/`@reduxjs/toolkit` work as is
  (framework-independent; `@qat/store` noted), `@testing-library/react` → `@testing-library/dom`,
  `@types/x` follows `x`.

## 2026-10-20 · Phase 5 HMR polish (source: the owner's Phase 5 message, item 4)

- **D104 — Hidden kept pages and route-page signatures.** A swap of an instance not in the
  document marks it stale; the dev client (a MutationObserver, dev only) re-renders it when its
  markers are back, and from then on makes sure a `keep` cache re-inserting the nodes it saved
  gets the instance's current nodes instead. A signature change of a component without a parent
  instance — a route page — re-renders that instance in place at the outlet (the router passes
  the same props), its own state reset and a toast saying so, instead of a full reload; the
  "outlet as the parent" fit in the day. Both in the shop's HMR matrix (now 10 tests).

## 2026-10-20 · Phase 5 bridge-angular (source: the owner's Phase 5 message, item 5; D68)

- **D105 — `@qat/bridge-angular`, built on the Angular CLI path of D68 (no stop needed).** The
  Angular CLI builds the remote (`@angular/build:application`, zoneless, no index.html); its
  output keeps the entry's `export default`, so the expose module *is* the bridge contract and
  `qat federate` compiles no Angular: for `framework: 'angular'` (any framework other than qat and
  react) it finds each expose's file in `build` (hashed names match) and writes `qat.json`,
  leaving the build as it is. Remote side (`@qat/bridge-angular/remote`, 251 B of 300): `adapter(
  createCustomElement(Cmp, { injector }), tag)` defines Angular's element once and mounts it in
  the shell's element, inputs as properties, outputs re-dispatched. Shell side (732 B of 1 kB):
  the same element code as bridge-react, bundled from its source (no runtime dependency between
  the two). `examples/federation/angular-widgets` (Angular 21.2.25: Angular 22's CLI needs Node
  ≥ 22.22.3 and this machine has 22.22.0; the code is the same) with four tests: isolation (its
  own Angular, nothing Angular in the shell's import map), props in / events out, a shell signal
  reactive inside it, and a framework remote's manifest never affects the shared `qat`. pnpm:
  `lmdb` and `msgpackr-extract` builds declined; the Angular CLI cache is off in angular.json.
  Effort: within the 2-day estimate.

## 2026-10-20 · Phase 5 toolchain hygiene (source: the owner's Phase 5 message, item 6)

- **D106 — The toolchain is checked JavaScript, not TypeScript.** `packages/toolchain/tsconfig.json`
  runs `checkJs` with the repository's `strict` settings over `src` and `test`, and `pnpm
  typecheck` includes it (808 errors to 0). Public functions are typed through JSDoc from
  `src/types.d.ts` (`DevOptions`, `CompressOptions`, `MigrateReport`, …), so the tests are
  type-checked against them; values that are untyped by nature (oxc and Rolldown AST nodes, Vite
  plugin objects) are explicit `any`. Kept as JS because it runs unbuilt (bin/qat.js imports the
  sources) and a TS port would add a build step for no checking gained over this.
- **D107 — CLI arguments are parsed per command** (`parseArgs` in cli.js): each command's options
  with a value and without; a positional argument is never a value and vice versa
  (`qat init --shell my-app` = `qat init my-app --shell`; `--shell` takes a URL only for `dev`);
  `--sourcemap` takes `hidden` only; repeatable options; `--name=value`; an option a command does
  not take, a missing value or two directories exit 2 with a message. `test/args.test.ts`.

## 2026-10-20 · Phase 5 env across builds and deployments (source: the owner's Phase 5 message, item 8)

- **D108 — Runtime variables: `PUBLIC_X=runtime`, read from `#qat-env` by an inline bootstrap.**
  `qat compress` defines `import.meta.env.X` as `globalThis.__qat_env.X` for runtime names and
  inlines the rest; `dist/index.html` carries `<script type="application/json" id="qat-env">{}</script>`
  and a fixed inline script that parses it into `globalThis.__qat_env` (build-time values plus
  runtime ones) before the entry is imported. A missing or empty runtime variable is a
  `QatEnvError` naming it: logged, shown in `<pre data-qat-env-error>`, and the entry is not
  imported (the federation boot rethrows it before importing the shell's entry). Where the reader
  lives: **in the toolchain-injected bootstrap**, only in apps that declare a runtime variable —
  0 B in core (4,138 B, unchanged). Why: one audited artifact; the deploy edits only the JSON
  element, so asset hashes, SRI values and a CSP's script hashes stay identical across
  environments. `dist/env.json` lists every variable with its source (runtime ones as `runtime`).
  Deploy recipes in docs/dev.md: nginx `sub_filter`, a Docker `envsubst` entrypoint, an edge
  worker (`HTMLRewriter`). In `qat dev`, the element is filled from `QAT_X` / `X` in the process
  environment.
- **D109 — Precedence `.env.<mode>.local > .env.<mode> > .env.local > .env > process env`.**
  The process environment contributes only `QAT_PUBLIC_X` → `PUBLIC_X` (the prefix keeps a CI
  machine's own variables out of the browser) and is the lowest layer, so a committed file is
  never silently overridden by the machine; `qat env` shows which source won. `qat init` adds
  `.env.local` and `.env.*.local` to `.gitignore`.
- **D110 — Mode flags follow the command.** `MODE` is the mode name; `DEV` is `qat dev`, `PROD`
  is `qat compress`, whatever the mode is called (`qat compress --mode staging` → `PROD: true`),
  typed in `env.d.ts`. `qat check` now writes `env.d.ts` too, so `import.meta.env` types match the
  files without a `qat dev` run first.
- **D111 — Federation env isolation, explicit passing.** Each app's `import.meta.env` is its own
  build's. A shell lists the names its remotes may read (`env: ['PUBLIC_API_URL']` in
  `qat.federate.js`; only `PUBLIC_` names defined by its files); the boot freezes them into
  `globalThis.__qat_shell_env` (a runtime one read from `#qat-env`), and `remote()`'s outlet
  provides it as `ShellEnv` (`Symbol.for('qat.shell-env')`, so a remote's own copy of
  `@qat/federate` names the same token; `ShellEnvValues` types it). `@qat/federate` 1,891 B of
  2 kB. A remote's `env: [...]` is recorded in its `qat.json`; `qat check` on a shell fetches each
  remote's manifest and reports `QX-FEDERATION-ENV` (error) for a name not passed,
  `QX-FEDERATION-UNREACHABLE` (warning) for a remote that does not answer. A remote cannot declare
  runtime variables (it has no page): `qat compress` fails with the way to pass them instead.
- **D112 — `qat env [dir] [--mode m] [--build] [--show] [--json]`**: every variable of the mode,
  its value (non-`PUBLIC_` masked unless `--show`) and its source, with the precedence line.
- **D113 — Typed routes include `remote()` mounts.** `'/pay/**': remote(…)` adds `` `/pay` `` and
  `` `/pay/${string}` `` to `QatRoutes.href` (the remote's pages are typed in the remote; no `to`
  helper). Found while making `examples/federation` check clean; the examples now pass `qat check`.

## 2026-10-20 · Owner review of Phase 5 (source: the owner's Phase 6 message)

- **D114 — Approved: D98 (no Rust in the compiler; worker-thread type checking) and D104–D113.**
- **D115 — Standing rule: the remedy order for a missed performance target.** First an
  algorithmic fix (measure, profile, change what the profile names). Then parallelism (a worker
  pool). Rust only for a hot spot that profiling attributes to our own code, ported alone through
  napi. Each step is tried and measured before the next one. Phase 5's `qat check` (22 s → 11 s:
  flattened types, then worker shards) is the reference case.
- **D116 — Pre-launch: local-only artifacts.** In Phase 6 nothing leaves this machine:
  - **CI:** the workflows are written for the full matrix (Node 22/24 × TS 6/7 × Linux/Windows) and
    validated by running each job's steps locally (macOS, and Linux in Docker). Windows stays an
    open issue until a remote exists.
  - **`.vsix`:** the release workflow is prepared, not run.
  - **npm:** nothing is published. Every package is packed into `release/0.9.0-next/`, and the
    tarballs are installed into a fresh project (`npm create qat` from the local tarball). The
    provenance workflow is kept ready.
  - **`SECURITY.md`:** the address is `security@<domain-tbd>`.
  - **Docs site:** built to `examples/docs/dist/`, served with `qat preview` and measured with
    Lighthouse there. The deploy workflow is a template with the host unset.

  Publishing is a separate step the owner triggers.
- **D117 — Node `>=22.12`.** `engines.node` is `>=22.12` in every published package. Tests run on
  Node 22 and 24, and nothing may require 24. The Angular example moves to Angular 22, now that
  the machine has Node 24 and Angular 22's CLI (Node ≥ 22.22.3) can run.

## 2026-10-20 · Phase 6 decisions carried out before 6a (source: the owner's Phase 6 message)

- **D118 — The playground compiler: the parser's WASM in its own file, the compiler loaded on the
  first edit.**
  - **Files:** `dist/browser/qat-compiler.js` is 367 kB (100 kB gzip); `dist/browser/oxc-parser.wasm`
    is 1,471 kB (485 kB gzip), exported as `@qat/compiler/browser/oxc-parser.wasm`. They replace
    one 2.33 MB file (774 kB gzip) with the WASM inlined as base64, which gzip could not undo.
  - **Loading the parser:** the parser is compiled while it downloads, with
    `WebAssembly.compileStreaming(fetch(url))`, and the compiled module is handed to oxc's runtime.
    The runtime instantiates it itself with its own imports, so `instantiateStreaming` cannot be
    called directly; `compileStreaming` is the streaming half of it. The browser caches the file
    and its compiled code. A server that does not send `application/wasm` gets the buffered path.
  - **Override:** `globalThis.__QAT_PARSER_WASM__` (a URL, bytes or a `WebAssembly.Module`) points
    the compiler at the parser elsewhere; the Node test uses it to hand over the bytes.
  - **Page:** `examples/playground` serves the sample's output compiled into the page and loads the
    compiler on the editor's first focus or edit.
  - **Measured** (Chrome, cold cache, gzip on the wire): the page is 4.4 kB before the first edit.
    The first compile comes 37 ms after the first edit unthrottled, and 704 ms on Fast 4G
    (9 Mbps, 60 ms). A second visit takes both files from the cache (tested).
- **D119 — The first dev page: profile, then preload, a pool, a disk cache, HTTP/2 (no bundling).**
  The remedy order of D115, measured at each step on the scale app (`/p500`; 870 ms in Phase 5,
  Playwright `goto` → `<h1>`):
  - **The compiler.** A profile put 41% of a compile in the AST walk. Child lists are now computed
    once per compile (`settle()` once the tree is final: after parsing and `.tsx` lowering), and
    sorted only when out of order. The parser hands over its AST without JSON (oxc's raw transfer,
    in Node). `checkEnv` skips files that never mention `import.meta.env`. 300 components:
    539 → 315 ms on one thread; the full corpus is unchanged.
  - **`modulepreload` for the first page.** The route table's entries now list their layouts
    (`RouteInfo.layouts`). Dev matches the URL, collects the static import closure of the entry,
    the layouts and the page (and the runtime that compiled components import), and puts one
    hint per module after the import map. A federation shell gets none: its import map is made
    at boot and must come first. The server starts compiling the set as soon as the page is
    requested.
  - **A compile worker pool** for projects of 50+ components per worker, at most 4. On this
    machine: 1 worker 317 ms, 2 → 168, 4 → 132, 8 → 174; past four, each compile slows from
    1.05 to 3.9 ms. Workers start after `listen`, so the time to `ready` is unchanged. The
    results are identical (tested).
  - **A disk cache of compiled components**, `node_modules/.qat/transform/<sha1>.json`, keyed by
    the compiler build (its path, size and mtime), the options and the source. A `.tsx` whose
    stylesheet is imported `with { scope: 'component' }` is not cached: its output depends on
    another file. `qat dev --force` clears the cache; past 20,000 entries it starts over.
  - **HTTP/2:** `qat dev --https` uses `node:http2` over TLS, with `allowHTTP1` for the `ws` HMR
    socket. The certificate is given, or kept in `node_modules/.qat/dev-cert`, made once with
    openssl (mkcert can write a trusted one there).

  Result (in page / with driver):

  | Start | HTTP/1.1 | HTTP/2 |
  |---|---|---|
  | Later starts | **182 / 216 ms** | 189 / 226 ms |
  | First start on a machine | 385 / 419 ms | 368 / 418 ms |

  The target (< 300 ms) is met on later starts. The first start stays an open issue: compile
  about 130 ms, render 70 ms, module evaluation the rest. Dev stays unbundled.
- **D120 — Migrate: route guard wrappers and `HashRouter` are dictionary entries.**
  - **Guard wrappers:** a component that renders `<Route {...rest}>{children}{cond && <Redirect to>}</Route>`,
    used only as a route inside `<Switch>`, becomes `guard(() => !cond, page(…), { redirect })`
    at each use, with the use's props substituted into `cond` and the wrapper's definition
    removed.
    - Condition names imported in the layout's file are imported into routes.js, and the entry
      counts as automatic.
    - A name local to the layout component is written as is under a `// TODO:qat` naming it, and
      counts as left. A guard runs before any component, so no mechanical rewrite can reach a
      component's local.
  - **`HashRouter`:** counted as automatic. Links `/#/x` become `/x`, and the entry gets
    `if (location.hash.startsWith('#/')) history.replaceState(…)` before `render`, so old URLs
    and bookmarks keep working.
  - **Conduit:** 291/303 (96%, 12 left) → 293/299 (98.0%, 6 left: 5 guard values and 1 `NavLink`)
    to `.tsx`; to `.qx` 293/300 (97.7%, 7 left). The totals shrink because the wrapper
    definitions no longer count their inner `<Route>`/`<Redirect>`.
    `benchmarks/migrate/realworld-phase6-*.json`.

## 2026-10-20 · Phase 6a (source: the owner's Phase 6 message)

- **D121 — TypeScript 7: the native compiler for `qat check` and `qat dts`; `qat lsp` as the editor
  path.** TypeScript 7's package has no JavaScript compiler API (its main export is the version).
  - **Detection:** `typescriptMajor(root)` resolves `typescript/package.json` from the project.
  - **Check on 7.x:** `qat check` opens the native API server (`typescript/unstable/sync`) on a
    virtual config. It holds the project's options (tsconfig.json over the defaults, written back
    to JSON), with each `.qx` listed as `<name>.qx.tsx`. The file-system callbacks serve the
    shadow from memory, and `import './x.qx'` resolves to it (TypeScript adds `.tsx` to an
    unknown extension). Diagnostics map back through the shadow's mappings; a position in
    generated code is dropped, as Volar drops it. No worker shards: the native checker is
    parallel itself.
  - **Declarations on 7.x:** the API server cannot emit, so `qat dts` runs the project's TS 7
    `tsc` on a mirror (`node_modules/.qat/dts-mirror`: shadows written out, other sources, JSON
    and `.d.ts` copied) and places the same files as before.
  - **Classic API everywhere else:** Volar, the LSP and the 5–6 check use `src/ts.ts`: the
    project's TypeScript when it has the classic API, else `typescript-6` (`npm:typescript@6.0.3`),
    which `@qat/language` now depends on. The `typescript` peer is optional. The server ignores
    an editor `tsdk` without `typescript.js` (a TS 7 tsdk).
  - **Tests (`packages/language/test/ts7.test.ts`):**
    - the Phase 2b corpus (100 files) gives the same file, line, column and code under 6 and 7,
      with more than 90% of the messages identical
    - `qat dts` writes the same files under both
    - the LSP suite runs in a TS 7 workspace too (with a TS 7 `tsdk`)
  - **Editors:** TypeScript 7's language service is native (`tsc --lsp`) with no plugin API, so
    `@qat/typescript-plugin` stays for 5.x–6.x. Under 7, `.ts`/`.tsx` files see `.qx` types
    through `qat dts` declarations, and `qat lsp` is the primary path.
  - **Scale app `qat check`:** TS 6 9.0 s (Phase 5: 11.1 s; the D119 compiler gains) against
    TS 7 4.6 s, with the same result: 0 errors in 1,301 files.
- **D122 — `qat migrate --keep-unconverted`: what still holds React runs as a React island.**
  - **What is bridged:** after conversion, a component file that still contains React (unresolved
    constructs) or a `// TODO:qat` keeps its original as `<name>.react.<ext>`, with a
    `/** @jsxImportSource react */` pragma. Its migrated name becomes a wrapper:
    `export const X = island(React_X, { createElement, createRoot })`, with `render` and
    `unmountComponentAtNode` for React 17, chosen from package.json. Its TODOs are kept as
    comments. Exceptions: the layout holding the routes (it hosts the outlet), the entry, and
    modules with no component export.
  - **What comes along:** the island's local imports that had React constructs get `.react` copies
    of their originals, recursively. A module with none (a store, types, services) is shared, so
    an island reads the app's one store.
  - **`island()`** (`@qat/bridge-react/island`, 246 B of a 300 B budget; qat not counted)
    renders into `<qat-island style="display:contents">`. One effect spreads the props: reading
    every getter subscribes to each. Callbacks pass as they are; Qat children are not passed. It
    unmounts with its owner.
  - **The toolchain:** `*.react.tsx`/`*.react.jsx` are compiled with React's automatic JSX
    (esbuild) in `qat dev` and `qat compress`. `qat check`'s compiler pass skips them; TypeScript
    checks them through their pragma. `qat compress` defines `process.env.NODE_ENV` as
    `"production"`.
  - **Guards and packages:** an unwritten guard value becomes an open guard with one console
    warning, so the app runs. `--write-package` keeps React and the packages the islands import,
    and still adds the Qat replacements.
  - **On Conduit (RealWorld)**, run end to end in Chrome with the API stubbed locally:
    - the header (NavLink) runs as a React 17 island; everything else is Qat
    - the home page renders the stubbed feed and tags, with no errors
- **D123 — `qat migrate --ai` goes through the running `qat mcp`.** `qat mcp` listens on a local
  socket (`node_modules/.qat/mcp.sock`; a named pipe on Windows).
  - **The flow:** `qat migrate --ai` sends it each `// TODO:qat` with its context: the file, the
    island's React original, the dictionary section of docs/README.md and the project's AGENTS.md.
    The server asks the connected agent through MCP `sampling/createMessage`. The CLI shows the
    proposal as a line diff, applies it on `y` (or `--yes`), and runs `qat check` at the end.
  - **Requirements:** the client must support sampling, else a message says so. Nothing is sent
    anywhere but the agent the user connected.
  - **Tested** with a scripted MCP client that answers sampling.
- **D124 — `qat mcp`: MCP over stdio, by hand (no SDK).** JSON-RPC 2.0 lines.
  - **Protocol:** `initialize` (negotiating 2024-11-05 … 2025-11-25), `ping`, `tools/list`,
    `tools/call`, plus requests to the client.
  - **Tools:** `check` (`checkAll` plus federation env, as `toJSON` rows; `types: false` for
    compiler-only), `compile`, `explain`, `migrate_audit`, `docs_search` (docs/*.md sections
    ranked by word hits, headings counting double). The toolchain package ships `docs/`, copied at
    `prepack`.
  - **Stateless:** every call reads the files as they are.
  - **Setup:** documented as one line each for Claude Code and Cursor.
- **D125 — The reactive graph is the compiler's (`compile(…, { graph: true })` → `meta.graph`).**
  It comes from the compile's own scope analysis: the bindings with a `state`/`derived`/`load`/
  `prop` role, and their value references (types are not references).
  - **Each reference is classified** by its nearest meaningful ancestor: text in an element, an
    attribute, a block head (`{if}`, `{for}`, `{switch}`), a `derived` initializer, an
    `effect`/`watch`, a prop of a child component, a handler (`on:` or a function that runs
    later), or a read once at setup.
  - **Summary:** `graphSummary()` counts nodes, derived values, components and effects.
  - **Uses:** `qat explain` prints the graph; the LSP inlay hints and the devtools (Phase 8) use
    the same data.
- **D126 — `<qat-outlet>` fills itself: the layout provides its level, the compiler injects it.** A
  layout's outlet used to be found once, in its first render, by `querySelector`. An outlet
  inside a block that renders later stayed empty; Conduit's layout does this
  (`{!loading && …}`).
  - **Now:** the router's level wrapper `provide`s `Symbol.for('qat.outlet')` (the slot below), and
    the compiler compiles an empty `<qat-outlet>` to the element plus
    `insert(el, inject(Symbol.for('qat.outlet')))`. It works wherever and whenever the outlet
    renders, and after a hot swap, so the dev re-fill hook is gone. `remote()`'s outlet inserts it
    by hand.
  - **Sizes:** router 2,687 → 2.65 kB; `@qat/federate` 1,891 → 1.92 kB.
  - **HMR in dev:** a route page's props carry `Symbol.for('qat.route')` (dev only: it compiles
    away), so HMR keeps treating it as an instance without a parent.
- **D127 — What running a real app in `qat dev` found (Conduit, a create-react-app project).**
  - **Package scanning:** `browser` maps, empty `main`, directory `main`s and folder `exports`
    (`./x/`) are not entries; `@types/*` are skipped. Without `exports`, `jsx-runtime`,
    `jsx-dev-runtime` and `client` at a package's root are entries.
  - **CommonJS wrappers:** they read `__esModule` modules through the namespace (their exports,
    maybe no default).
  - **Pre-bundling:** a pre-bundle that fails on a Node-only package retries without it, in one
    batch, so dependencies stay shared (two Reacts break hooks), and names what it skipped.
  - **ESM served as is:** `process.env.NODE_ENV` is defined there too.
  - **`public/`:** served at the root in dev, as `qat compress` copies it.
  - **Migrate and create-react-app:** migrate moves CRA's `public/index.html` to the root with the
    entry's module script.
  - **Compiler:** imports never used as values are elided in TypeScript files, TypeScript's rule
    without `verbatimModuleSyntax`. Previously `import { Props }` could reach the browser and fail.
  - **HMR client:** a component whose result is a function renders it reactively instead of as
    text.
- **D128 — `@qat/prettier-plugin`: formatting through placeholder TSX.**
  - **How:** the compiler's scanner finds `.qx` syntax (`layout()` in `@qat/compiler`): block
    tags, `|modifiers`, adjacent roots and `<style>`. Each becomes TSX of the same width, Prettier's
    own TypeScript printer formats the result, and the placeholders map back. So the output is
    what Prettier gives a `.tsx` with the same options, and the plugin reads `.qx` exactly as the
    compiler does. `prettier` is a peer dependency (`^3.9.10`).
  - **Canonical layout:**
    - block content one level inside the tags
    - `{else}`, `{else if}` and `{catch}` at the level of the opening tag
    - `{case}` and `{default}` one level inside `{switch}`
    - heads formatted on one line
  - **`<style>`:** formatted in place with Prettier's CSS printer (SCSS and Less for `lang`);
    `sass` is left as written.
  - **Tests:** a 78-file corpus round-trips byte-identical, and every file compiles. Idempotence
    holds on 89 inputs under 3 option sets; each output compiles to the same program as its
    input (the TypeScript ASTs are compared).
- **D129 — `@qat/eslint-plugin`: a second front end, not a second engine.**
  - **The rule:** one rule, `qat/check`. It reports the compiler's `check()` diagnostics for a
    `.qx` (or a `.tsx`/`.jsx` that imports `qat`) and for the components it imports by relative
    path, so the cross-file checks are covered.
  - **Fixes and severity:** the compiler's fix-it is the ESLint fix; its other fix-its are
    suggestions. Severity comes from the diagnostic through a processor, with the rule's level
    as a ceiling. `qat.lint` from package.json applies.
  - **Not in ESLint:** TypeScript (190–370 ms a file) and the async stylesheet checks stay in
    `qat check` and the LSP.
  - **Tested** on ESLint 9 and 10.
- **D130 — `npm create qat` is `qat init` without a global install.** `create-qat` depends on
  `@qat/toolchain`, calls `init()`, passes `--shell`/`--remote <name>` through, and prints the
  next steps for the package manager that ran it.
- **D131 — The editor packages.**
  - **The TextMate grammar** (497 lines) covers blocks in children and as a root, with the heads
    as TypeScript. It also covers the macros, the directives with their modifiers (an unknown
    modifier is invalid), and `<style>` as CSS or SCSS. It is tested against the real
    TSX/CSS/SCSS grammars.
  - **The `.vsix`** is self-contained and per platform. A staging folder holds the bundled
    server, the TS plugin as one CommonJS file, and oxc-parser with the host's native binding;
    `vsce --target` packages it, so the pnpm workspace does not leak into it. darwin-arm64: 1.35 MB.
  - **`vsix:test`** installs it into a freshly downloaded VS Code 1.142.0 with empty extension and
    user-data folders. The installed extension then passes the editor e2e suite: diagnostics,
    fix-its, hover, definitions and completion.
  - **Electron:** oxc's raw transfer (D119) is off there. VS Code's V8 refuses its buffer, which
    had silently cost the language server its diagnostics. The compiler checks
    `process.versions.electron`; the extension's own shim remains as a second guard.
- **D132 — `qat compress` writes SRI, `csp.json` and `audit.json` (`src/secure.js`).**
  - **SRI:** `integrity` (sha384) goes on every script, stylesheet and module-preload link that
    index.html references to `/assets/…`. The other `.js` files go into an import-map `integrity`
    section, placed before any module load, which covers lazily imported routes. Federated shells
    get no such section: their import map is built at boot, so the page's own references only.
  - **`csp.json`:** `policy`/`directives`: `'self'`, the sha256 of each inline script (import map
    included, JSON excluded) and of each inline style, `object-src 'none'`, `base-uri`,
    `form-action 'self'`, `frame-ancestors 'none'`, remote origins for a federated shell, and
    never `unsafe-*`. `nonce` is the same policy with `'nonce-__QAT_CSP_NONCE__'`, which every
    inline script and style in index.html carries. Filling `#qat-env` (JSON) changes no hash.
  - **`audit.json`:** every package in the bundle from the chunks' module ids (the nearest
    package.json), with version, license, chunks and module count.
  - **Tested:** the shop's e2e suite runs the build under its own policy, sent as a real header,
    through a whole purchase with zero violations, and a tampered lazy chunk is refused.
- **D133 — Route budgets.** `page(p, { budget: '30kb' })` (types only in the router: 0 B) is read
  by the route compiler (`RouteInfo.budget`, in bytes; `parseSize` reads `kb`/`kB`/`mb`/bytes).
  `qat compress` counts a route's initial JS as gzip of the closure of static imports from the
  entry chunks, the route's layouts and its page chunk. Over budget, the build throws, naming the
  route, the sizes and the files. `--analyze` prints every route with its budget.
- **D134 — Styles through the CSSOM, never an inline `style` attribute.** A strict `style-src`
  blocks inline style attributes: `setAttribute('style')` is refused, and a template's style
  attribute is reported as a violation. So the compiler emits:
  - for a static `style="…"` (or a static string expression): `el.style.cssText = '…'`, outside
    the template
  - for a dynamic `style={…}` (string or object): `prop(el.style, 'cssText', …)`
  - for a static `style={{…}}` property: `setProperty`, as before

  This changes compiled output only; the runtime is untouched.
- **D135 — The security review (main §12 Phase 6): escaping, the HTML path, URLs.**
  - **Escaping:** every binder writes values. Text children are text nodes, attributes and
    properties are values, and styles go through the CSSOM (D134). This is audited by a test that
    runs a script/onerror/attribute-break-out payload through each binder
    (`packages/compiler/test/corpus/security.test.ts`).
  - **The HTML path:** it is `innerHTML={…}`, not `raw(html)`. `raw` is already deep state's
    unwrap (additions §1, SPEC-FIX §2, which outrank the main prompt), and one word has one
    meaning. A dynamic `innerHTML` is a `QX-HTML` warning, so each one is visible in `qat check`.
  - **URLs:** a dynamic `href`, `src`, `action`, `formaction`, `poster`, `cite` or `xlink:href`
    goes through a helper hoisted once per module (`_url$`). It refuses `javascript:` and
    `vbscript:`, ignoring case and control characters, as `about:blank#blocked`. This adds 0 B to
    the runtime; core stays at 4,138 B and the qat package at 6,468 B, against no headroom. The
    raw runtime API (`attr()` by hand) is not checked.
  - **Found on the way:** `idle(fn)` compiled to a bare `requestIdleCallback`, which Safari lacks.
    It is now `(globalThis.requestIdleCallback ?? setTimeout)`.
  - **Docs:** `docs/security.md`, and `docs/browsers.md` (the support matrix: what each feature is
    used for, its minimum versions, and what happens without it).
- **D136 — `qat init` writes `AGENTS.md` and a `CLAUDE.md` that includes it (`@AGENTS.md`).**
  - **Contents:** the dictionary (the table from docs/README.md), the reserved names (the
    compiler's `RESERVED`), one way per concept, writing state directly, the closure rule, the
    JSX differences, blocks for control flow, `load` for async, no config files, the two surfaces,
    and `qat check --json` / `qat explain` / `qat mcp`.
  - **Generated, not copied:** it is built from the docs and the compiler, so it cannot drift.
  - **Rewriting:** `qat init --agents` rewrites both files in an existing project, as `qat upgrade`
    will (Phase 11).
- **D137 — `window.__qat.explain()` lives in the dev client (`qat dev` only, 0 B in builds).**
  - **What it reads:** the HMR client already tracks every component instance (its record, nodes,
    parent) and its state by name. It now also keeps the instance's props, the component's file
    and line (a fifth argument of the dev wrapper call: dev output only), and each signal's last
    five updates (a dev-only effect per state).
  - **`explain(el)`:** the instance whose node holding `el` is deepest in the document, with
    component, file, line, signals (`{ name, kind, value, lastUpdates }`), props and owner chain.
  - **`explain()`:** the route and its params (the router's dev hook), the module stores and
    signals, and the load cache. That comes from a dev-only `__qat_dev_load()` in `@qat/load`,
    which reads its own fields (they are mangled in the build).
  - **Checked:** the shop's e2e suite tests both in dev, and checks that the built `dist/` has no
    `__qat` and no trace of explain.
- **D138 — Reactive-impact inlay hints and hover in the language server.**
  - **Source:** the hints come from the compiler's graph (D125), from the same compile that gives
    the `.qx` file its diagnostics, so no extra compile.
  - **Hint:** after each `state`/`derived`/`load` name, "n derived · n nodes · n components ·
    n effects", or "nothing updates with it".
  - **Hover:** on the declared name, the readers with their lines. Handlers are marked "read when
    it runs" and setup reads "read once".
  - **`.tsx`:** opt-in (`qat.inlayHints.tsx`), compiled once per version, and only for files that
    import `qat`.
  - **Latency, in a real VS Code** on the scale test's 2,045-line `.qx` (median / p95 of
    completion after an edit):
    - **First version:** +62 ms median (139 → 201 ms), p95 545 ms.
    - **Fix 1:** the graph's line/column lookup scanned the file per reference; now line starts
      are computed once and searched.
    - **Fix 2:** a just-edited document's hints wait 120 ms, cancelable, so completion runs
      first.
    - **Now:** hints on 121–141 ms against off 138–142 ms, so no measurable cost (the target was
      ≤ 50 ms). p95 is 183–419 ms in both, on a loaded machine. Stores (`store()` in plain
      modules) get no hint yet: the graph covers components.
- **D139 — CI, the platforms and paths.**
  - **The workflows:**
    - **`ci.yml`:** Node 22/24 × TypeScript 6/7 × ubuntu/windows, plus a Node 22.12.0 test job,
      the shop's e2e (Linux) and a Bun smoke job.
    - **`release.yml`:** `workflow_dispatch`, `publish` false by default. It packs into
      `release/<version>/`, builds the `.vsix`, and publishes with `--provenance --tag next` only
      when asked.
    - **`docs.yml`:** a template with the host unset.

    actionlint and shellcheck report nothing.
  - **TypeScript 7 means a user project:** its jobs link the lockfile's `typescript@7.0.2` into
    the shop and check it (`scripts/ci/ts7.mjs`, diagnostics equal to TS 6's); the repository
    always builds with TS 6.
  - **Node 22.12:** pnpm 11 itself needs 22.13, so CI installs on 22 and runs the tests on
    22.12.0. A `this:` parameter is now erased by the compiler itself, not by Node's stripper.
  - **Run locally:**
    - macOS on Node 22.22/24.22, with TS 6 and TS 7: everything passes.
    - Linux in Docker (`node:22`/`node:24`, arm64): everything passes, except 3 Chrome tests,
      because no Chrome is built for linux/arm64.
    - Linux amd64, emulated, with Chrome: everything passes, shop e2e included.
    - Windows: not run.
  - **Paths (`paths.js`/`paths.ts`, tested with `path.win32`):** diagnostics' `file`, manifest
    and import-map keys and generated specifiers use `/` everywhere. Dev and preview guard paths
    with `inside()`, which also closes a sibling-prefix hole (`/app2` beside `/app`) on POSIX. A
    tsconfig was ignored on Windows (`C:/` against `C:\`).
  - **The MCP socket:** `node_modules/.qat/mcp.sock` while the path fits in 100 bytes, else
    `<tmpdir>/qat-mcp-<sha256>.sock`; the pipe on Windows uses the same hash. It hung on Node 24
    with a long path.
  - **Bun 1.4.3:** `qat dev`, `qat compress` (byte-identical output) and `qat check` work, with
    worker threads, esbuild, rolldown and HMR. There is no raw transfer and no TypeScript stripper
    (TypeScript the compiler does not erase itself gets QX-TS-UNSUPPORTED). Its recursive
    `fs.watch` on macOS names the top directory only.
- **D140 — `qat check --unused`: dead code at the app level, never deleted.**
  - **Reachability:** from index.html's module scripts, the route tables' pages, layouts and
    `catch:` targets (split points), and a remote's exposes, over static and literal dynamic
    imports.
  - **What it reports:**
    - **components:** unreachable or imported nowhere (`certain`); imported but never rendered as
      a tag (`likely`: a value passed to `<Dynamic>` or lazy)
    - **plain-module `store()`/`signal()`/`computed()` exports:** imported nowhere, or imported
      and never read (`certain`)
    - **`emits` events:** no use listens with `on:x` (or `bind:` for `update:x`)
    - **exposes:** the nearest workspace's shells for this remote import none of `remote()`,
      `expose()` or `'name/x'` (`certain`); no shell in the workspace (`likely`)
    - **global CSS rules:** none of a rule's classes appear in any markup (`likely` when a
      `class={…}` builds names)
  - **Exclusions:** React islands (`*.react.*`) are left out.
  - **Results:** the shop, the federation apps and the migrated Conduit report nothing; a
    fixture with each kind reports each.
- **D141 — What finishing Conduit taught migrate and the checker.**
  - **`tsconfig.json`:** migrate sets `jsx: preserve`, `jsxImportSource: qat`, `module: esnext`,
    `moduleResolution: bundler`, `allowImportingTsExtensions` and `noEmit`. An old `target`
    becomes `es2022`, and `useUnknownInCatchVariables: false` is set for a project written for
    TypeScript before 4.4, where a catch variable was `any`. Islands keep React's JSX through
    their pragma. On Conduit this took the migrated source from 164 type errors to 0.
  - **`--write-package`:** raises `typescript` below 5 to `^6.0.3` (`raised` in the report).
  - **Types:**
    - `JSX.Element` (the global) maps to `QatNode`.
    - `React.ChangeEvent<T>` maps to `InputEvent & { target: T; currentTarget: T }`.
    - Qat's `Handler` type is bivariant, as React's EventHandler is (types only), so a handler
      typed for its own event is accepted by `on:input` and `on:change`.
    - The mount in TypeScript gets `getElementById(…)!`.
  - **External stylesheets:** when index.html links a stylesheet from elsewhere (`https:`, `//`),
    `qat check` skips QX-CLASS-UNKNOWN and QX-TOKEN-UNKNOWN. Their classes cannot be read, and
    the error had failed every check of such an app (152 errors on Conduit).
  - **`--ai` details:** on a project already converted, it goes straight to the TODOs (test files
    may still import React). Each file's TODOs are read again after every answer, because one
    answer can resolve several. Migrate never converts a `*.react.*` island original.
  - **Conduit, all the way:** 296/302 converted (98%), 1 bridged, 2 proposals applied through
    `qat mcp` sampling. The proposals were written by Claude as the connected agent, through a
    relay MCP client in this session. Afterwards no TODO and no island remain, and the app runs.
- **D142 — Accessibility (main §12 Phase 6c, additions §6.1).**
  - **Compile-time checks** (`packages/compiler/src/a11y.ts`, `.qx` and `.tsx`), firing only when
    certain (a dynamic child, a component, a custom element, a `<slot>` or a spread counts as
    possibly accessible), each with a fix-it:
    - `QX-A11Y-ALT` (error): `<img>` without `alt`
    - `QX-A11Y-NAME`: a button or link without an accessible name
    - `QX-A11Y-CLICK`: `on:click` on a non-interactive element without a role and a key handler
    - `QX-A11Y-LABEL`: a form control without a label
    - `QX-A11Y-TABINDEX`: `tabindex` > 0
  - **Suppression:** `qat-ignore` is now one syntax for every lint: the code or the lint name,
    several in one comment, on the same line or the line above. `qat.lint` configures them.
  - **On the existing apps:** the checks found unlabeled inputs in the shop and the migrate sample
    (fixed). They do not fire on `qat/ui` (tested).
  - **`qat/ui` under axe:** `examples/ui-gallery` copies the components as `qat add` will, and
    asserts zero WCAG 2.1 AA violations per state on dev and preview. axe found
    `scrollable-region-focusable` in `<VirtualList>`. Fixed: the list is focusable, a named
    `role="list"`, and its rows carry `aria-posinset`/`aria-setsize`.
  - **Focus on route change** (router 2,647 → 2,699 B of 2,700, paid by compacting existing code;
    core unchanged): after a client-side navigation, focus goes to the new page's last
    `[autofocus]`, `h1` or `qat-outlet` in document order (`tabindex=-1` if needed). It does not
    move on the first load, for `query()` writes, or while the user types in a field still on the
    page. The `aria-live` announcement does not fit (smallest version: +121 B) and is deferred
    until the router budget is reviewed; the focused `h1` is what screen readers read.
- **D143 — Phase placement (owner item 7): nothing of additions §6.2–§6.5 or the lazy prompt is
  built in Phase 6a.**
  - **Not built:** `--pwa`, `@qat/vitals`, offline forms, prioritized resume (§6.2); snapshots,
    replay and `qat budget` (§6.3); `qat api`, `@qat/policy`, i18n, `custom-elements.json`,
    `migrate --map`, `check --impact`, golden tests (§6.4); `qat upgrade` (§6.5: `qat init
    --agents` only rewrites AGENTS.md); component `lazy()` and skeletons (the lazy prompt).
  - **Built, and within §6.1:** route budgets (`page(p, { budget })` with `--analyze`) are §6.1's.
    `qat budget`, which joins them with field data, is §6.3's and is not built.
  - **Still to come:** the §6.1 Agent Benchmark leaderboard page is part of 6b (item 11).
- **D144 — The classic TypeScript is resolved on first use (`src/ts.ts`, a lazy proxy).** The
  `.vsix`'s bundled language server gets TypeScript from the editor (`tsdk`) and ships no
  `typescript` package. D121's `ts.ts` resolved it at import, so the installed extension's server
  crashed on start: no diagnostics, while completion through the TS plugin still worked.
  `vsix:test`, run again after the Phase 6a merges, caught it, and it passes now.
- **D145 — One version for every package, read from the toolchain (2026-10-20).** Every
  publishable package carries the same version (0.9.0-next.0). `qat init`, `npm create qat` and
  `qat migrate --write-package` write `^<toolchain version>` for every Qat package; before this
  they wrote `^0.0.0`. Changesets enforces it with one fixed group (`qat`, `@qat/*`,
  `create-qat`), in prerelease mode with the tag `next`.
- **D146 — The release gate is an install into a fresh project.** No tarball is published unless
  `scripts/release-verify.mjs` passed on it in the same workflow run. The script installs the 16
  tarballs through `create-qat` into a directory outside the checkout, then runs check, compress,
  dev and preview in Chrome. The packs are in `release/0.9.0-next.0/` (1,292 kB packed in all);
  nothing is published (D116).
- **D147 — The boot follows the externals.** `qat compress` inlines the federation boot whenever
  shared packages are left out of the bundle. Before this, it was inlined only when the shell had
  remotes, so a shell with no remotes yet built a page that could not load `qat`.
- **D148 — License headers cost nothing.** Runtime sources carry
  `// SPDX-License-Identifier: MIT`. It is not a legal comment, so the minified output is
  byte-identical (checked by sha256). Every package ships `LICENSE`. A test checks the header.
- **D149 — The Agent Benchmark is agent-agnostic, and the operator drives the agent.**
  - `scripts/run.mjs` prepares the run folders and scores them; the agent works in between.
  - `scripts/drive.sh` is the Claude Code driver, and the operator starts it in a terminal. Each
    run is one headless `--restricted` session in its folder, so its file tools are confined to
    the folder and settings files are ignored. Each session has a cost cap and a time cap.
  - `scripts/audit.mjs` checks the transcripts for any read of hidden material.
  - In-session subagents were rejected for the measurement. A probe showed they receive this
    repository's CLAUDE.md (the Qat spec) and start inside the repository. React runs would then
    see the Qat spec, the AGENTS.md ablation would be meaningless, and the hidden tests would be
    within reach.
  - Having the build session launch headless agents itself was blocked by the session's safety
    classifier. The owner chose to run the driver.
  - Batches are additive, so runs can start before every task is written. The ablation's 20
    tasks (every fifth by id) are chosen once all 100 exist.
- **D150 — Phase 6 closes without the long measurements (owner, 2026-10-20).** The owner asked to
  close the phase within about an hour, and chose that the long-running measurements come after
  the `phase-6` tag:
  - **Agent Benchmark model runs:** about 440 sessions, 6–10 hours at 8 in parallel. The operator
    starts `scripts/drive.sh` (D149). Until then, the leaderboard page shows "results pending".
  - **Agent Benchmark tasks:** the tasks verified by the close are committed. Tasks still
    unwritten are listed in the report, and the batch picks them up when they land (batches are
    additive). The ablation waits for all 100 tasks.
  - **Official js-framework-benchmark:** the full run on an idle machine comes later. The setup,
    the run script and the smoke results are committed; our own harness stays the CI gate.
  These items are open issues of `phase-6`, not part of its definition of done as delivered.
- **D151 — Published benchmark numbers come from the official harness.** They come from krausest
  js-framework-benchmark at a pinned commit (`3ab4ceaf`, 2026-10-17).
  - **Running it:** `bash benchmarks/official/run.sh` on an idle machine (Node 24, for the Angular
    CLI). Qat is vendored from `pnpm pack` tarballs and built with `qat compress`.
  - **The frameworks:** Solid, Svelte 5 (runes), Vue 3, React 19 (`react-hooks`) and Angular 22
    (`angular-cf-signals-nozone`).
  - **The table:** it uses the official results app's statistics: median-based factors, the
    official CPU weights, and the memory and size geometric means shown apart. The default is
    headless Chrome, and the run records it; `--headed` matches the official setup.
  - **The CI gate:** `benchmarks/js-framework-benchmark` stays our gate.
  - **Smoke run** (1 iteration, machine under load; not results): weighted CPU geometric mean Qat
    1.03, Svelte 1.07, Solid 1.11, Vue 1.21, React 1.51, Angular 1.65. The full run is pending
    (D150).
  - **Open issue:** `qat compress` writes root-absolute `/assets/…` URLs, so the harness copy
    rewrites them to relative ones (`relative-assets.mjs`). A base-path option is a toolchain
    follow-up.
- **D152 — The launch recording is measured live.** `launch/record.mjs` runs the story in a temp
  dir: create → compress, then the React checkout built with Vite, then `qat migrate` →
  compress, then commit and push to a local bare repository. Every number on screen comes from
  that run. The session is replayed as a terminal page and recorded by Playwright to
  `launch/out/qat-demo.webm` (43 s, 1.6 MB).
  - **Measured** (gzip, every JS/CSS/HTML file):

    | step | size | Lighthouse (mobile) | migrate coverage |
    |---|---|---|---|
    | new app | 6.4 kB | — | — |
    | React checkout | 104.0 kB | 100 | — |
    | after migrate | 12.0 kB | 100 | 97% (118/122) |

  - **The video shows no Lighthouse win,** because both builds score 100. It shows the bytes
    instead (8.6× smaller) and a slightly better LCP (1.51 → 1.36 s).
  - **Open issues:**
    - `qat migrate --write-package` removes `vite` and `@vitejs/plugin-react` from package.json
      but leaves `vite.config.js`. Harmless, since `qat compress` ignores it.
    - `qat preview` does not compress responses (`vite preview` does), so the Lighthouse
      comparison favours React.
- **D153 — The docs site is a Qat app over `docs/*.md`, prerendered, with no hydration.**
  - **The site:** `examples/docs` renders the markdown at build time through a local
    `qat.plugins` entry (markdown-it and highlight.js run at build time only). Virtual `~docs`
    modules carry the page index, the page chunks, the search JSON, the playground engines and
    the data files.
  - **Prerender:** headless Chrome writes 23 pages. Until Phase 7 there is no hydration: the app
    renders next to the static copy and removes it on its first `mount` (CLS 0); without JS the
    static page stays usable.
  - **Lighthouse** (mobile, simulated throttling, `qat preview`, Lighthouse 13.5.0): 100 on all
    four categories on 21 pages, in light and dark. `/scale` scored 99 on accessibility (heading
    order); that is fixed in the docs, but the page has not been measured again. The gate is ≥ 95
    in both color schemes, recorded in `examples/docs/results/lighthouse.json`.
  - **Playgrounds** (`/play`, `/play/migrate`): each runs in a Web Worker. Before the first edit a
    page loads 36.6 / 37.6 kB. The engines load on the first edit: compiler 103 kB, migrate
    99 kB, parser `.wasm` 485 kB. First compile on Fast 4G: 758 / 743 ms. Migrate runs in the
    browser (`dist/browser/qat-migrate.js`), with the same output as Node (tested).
  - **`qat preview`** serves a directory's `index.html`, gzips text and `.wasm`, and sends
    `charset=utf-8`. The SRI import map now goes after `<meta charset>`, and `integrity` no
    longer lands after a `/>`.
  - **Open issues:**
    - `qat check` on the site reported 32 errors; it is clean since D160, and CI checks it.
    - A playground needs `'wasm-unsafe-eval'` in the CSP.
    - There is no sitemap until a host exists.
- **D154 — The Agent Benchmark ships 57 verified tasks; four Qat bugs the task authors found are
  fixed.**
  - **The tasks:** 3 exemplars, crud 17, form 15, route 12, migrate 10. Each one fails on the
    template and passes with both references; `qat check` is clean on every Qat reference.
    a11y, style, data and the rest of each category are not written yet (D150).
  - **Fixed:**
    - `bind:value|checked|files` together with `on:<same event>` on one element: the second
      handler replaced the first in the delegated slot. Now the binding listens directly, at no
      runtime cost.
    - `@qat/form` `setError()` now sets `aria-invalid`.
    - The router: a link to a route that redirects (`redirect()` or a guard) replaced the page it
      came from in the history; it now pushes. Paid within 2.7 kB.
    - AGENTS.md says that a `query()` signal is read as `page()` in code, also inside `load`.
  - **Open issues:**
    - Signals are not auto-unwrapped inside `load(() => …)` (compiler).
    - A load that rejects before the page module arrives is an unhandled rejection; so is a
      skipped view transition (router, no bytes left).
    - `load().loading` is false during a reload that already has data.
    - A skip link `<a href="#main">` is intercepted by the router.
    - The template has no `@qat/head`.
    - AGENTS.md does not mention `routes.route()`, which an active link needs.

## Phase 6c — launch polish (owner, 2026-10-20: Phase 6 accepted, D145–D154 approved)

- **D155 — Measurements deferred until every phase is complete (owner).** Two items wait until
  every phase is done:
  - the Agent Benchmark model runs (`scripts/drive.sh`, D149);
  - the 43 tasks still to write (a11y 12, style 10, data 15, and 6 more).

  The official js-framework-benchmark full run is the owner's to start
  (`bash benchmarks/official/run.sh`, D151). Until then, the leaderboard shows "results pending"
  and `docs/why.md` keeps its placeholders.
- **D156 — `@qat/router` may grow to 2.9 kB (owner; first set at 2.75 kB); silent rejections
  are never traded for bytes.** A rejected guard or route `load` goes to `onError` (then `console.error`), never to an
  unhandled rejection, and so does a skipped view transition. The bytes pay for that, for
  same-document hash links left to the browser, and for the route-change announcement.
  - **Measured** (size-limit, gzip): before 6c, 2,700 B. Error routing plus hash links reach
    2,771 B, already over 2.75 kB. With the live region, which costs about 90 B after golfing, the
    router is 2,861 B.
  - **The owner chose 2.9 kB, with everything in the router.** Every app announces route changes,
    including tests, apps on any server, and SSR later. A toolchain-injected element (2,800 B) was
    rejected: an app served without Qat's HTML would not announce. Rule:
  every rejection the router creates has a handler; no size budget excuses an unhandled one.
- **D157 — B1 covers `load`'s function.** The first argument of `derived`, `effect`, `watch` and
  `load` is a reactive region: locals read as `x()`, any other identifier through `u(x)`.
  - **Example:** `load(() => fetch(`?page=${page}`))` refetches when `page` changes. A query
    signal (`const page = query(…)`) and an imported signal unwrap too.
  - **Limits:** reads after an `await` are not tracked. `watch` sources were already unwrapped.
    `lazy()` is not built (D143).
  - **Cost:** 0 runtime bytes. The js-framework-benchmark's `.qx` files do not use `load`, and no
    other runtime byte changed (shasums compared).
  - **Open:** a static `key: [...]` is read once at setup, so a signal in it becomes `null`.
    `key: () => …` is not a reactive region. `watch(() => x, fn)` in `.qx` never fires and gets
    no diagnostic.
- **D158 — `reload()` is a visible load.**
  - **While it runs:** `loading` is true for the whole reload, retries included, and `pending()`
    counts it. The previous `data` stays visible.
  - **`reload({ clear: true })`:** clears `data` in the same batch, so no frame shows `loading`
    false with no data.
  - **Unchanged:** a refetch caused by a dependency change stays stale-while-revalidate (`loading`
    only without data).
  - **Cost:** @qat/load 1,153 → 1,182 B. This closes the D154 open issue.
- **D159 — The route announcement.**
  - **The region:** a `<p aria-live=polite>` the router appends to `document.body` when it
    starts. It is visually hidden with `clip:rect(0,0,0,0)`, which works down to the floor
    browsers; `clip-path` would need `-webkit-` on Safari 11.1. The router removes it on dispose.
  - **What it says:** `document.title`, after each client-side navigation but not on the first
    render, read in the next task, because `<Head>` sets the title in a microtask. Focus still
    moves to the page's `[autofocus]`/`h1`/outlet.
  - **Tests:** `examples/router-cases` (errors, hash links, the announcement) and the shop's
    `a11y.spec.js` (axe and the accessibility tree on three routes reached by navigation, stable
    across 15 runs in the three server modes). axe also found that the products list had no
    `<h1>`; it has one now.
- **D160 — `qat check` is clean on both examples, and CI keeps it so.** The docs site went from
  32 errors to 0; the shop was already clean.
  - **Real (fixed in `examples/docs`):**
    - the editor's `emits()` is typed (`'update:value': string; focus: []`), so `bind:value` and
      `emit('focus')` check;
    - `href`s are typed as routes (`` `/${string}` `` helpers, `as const`, template literals);
    - `catch (e)` reads `e instanceof Error ? e.message : String(e)`;
    - `state<ReturnType<typeof search>>([])` replaces a `never[]`, and `new Error(String(status))`
      replaces a number;
    - classes no rule styles are gone: tables are named by their headings (`aria-labelledby`),
      and the e2e tests select by attributes (`a[rel=prev]`, `button[data-theme-mode]`).
  - **Rule bugs (fixed, each with corpus cases):**
    - The type-check shadow (`qx2tsx`) dropped the `__qx_u(…)` inside block heads, so an
      imported store read in `{if (prefs.theme === 'light')}` was typed as a `Signal`. The
      compiled code reads it through `u()`. Heads are now copied with their edits (compiler
      corpus `blocks.test.ts`; language corpus, 1 error and 1 pass case).
    - The JSX types typed `spellcheck`, `draggable` and `translate` by their boolean DOM
      properties, which rejected `spellcheck="false"`. A boolean `false` removes the attribute,
      which leaves spellcheck on. They now also take their keywords. This is a type-only change
      in `qat/types/jsx.d.ts` (no runtime byte); compiler corpus `jsx.test.ts`; language corpus,
      1 error and 1 pass case.
  - `QX-HTML` stays as a warning on `pages/doc.qx`, where the markup is the repository's own.
  - **CI:** `ci.yml` (TypeScript 6 jobs) runs `qat check` on `examples/shop` and `examples/docs`;
    `docs.yml` runs it before the build. The e2e `ready()` in `site.spec.js` waits for
    `networkidle`, because the prerendered copy alone matched it, and the layout-persistence test
    failed about 1 run in 5, before this change as well.

## 2026-10-20 · Phase 7 carry-over (source: the owner's Phase 7 message; closes the D157 open items)

- **D161 — A `load` key is reactive.** The key is a derived value: a change moves the load to the
  new key's entry and fetches once.
  - **Compiler (`.qx`):** the `key` of `load(fn, { key })` is a reactive region under B1, like
    `fn` (locals read as `x()`, any other identifier through `u(x)`). A function key stays as
    written. Any other key but a literal becomes a getter: `{ key: ['reviews', id] }` →
    `{ key: () => ['reviews', props.id] }`, and `{ key }` → `{ key: () => key() }`. Before, the
    array was evaluated once at setup: a prop was frozen there (the entry never changed while
    `fn` refetched into it), and an imported signal became `null` in the JSON. `.tsx` is
    unchanged (its reads are explicit).
  - **Runtime (`@qat/load`):** the key is called until it is not a function (a function key, a
    signal, the compiler's getter), and `keyOf` reads a signal anywhere in the key as its value,
    so `createLoad(fn, { key: ['user', id] })` with a signal `id` is reactive from plain JS too.
  - **Semantics, as tested:** exactly one refetch per key change (also when `fn` reads the same
    signal); the superseded request is aborted once its last subscriber leaves; the old key's
    entry keeps its data; the new key gets its own entry; loads sharing the new key share one
    request (dedupe). The `docs/load.md` example `key: ['reviews', id]` now works as written.
  - **Cost:** @qat/load 1,182 → 1,193 B (limit 1.5 kB). No other runtime byte changed; the
    js-framework-benchmark compiled output is byte-identical (it uses no `load`).
- **D162 — An arrow-wrapped source is an error, `QX-ARROW-SOURCE`, with the expression as its
  fix-it.** In `.qx`, `watch` and `derived` take the expression itself and the compiler makes
  the getter, so `watch(() => x, fn)` compiled to `() => () => u(x)` and never fired, and
  `derived(() => a + b)` held a function.
  - **Why reject, not accept:** one way per concept. Accepting both forms would make the
    getter a second spelling of the same thing in `.qx` and blur the line with `.tsx`, where
    the getter is the form. An error with a fix-it is what `className`/`onClick` get, and
    `qat check --json` carries the fix-it for agents.
  - **The fix-it:** the arrow's expression body, or the argument of a body that is a single
    `return`; any other function (a block, parameters, `async`) is called once in place:
    `watch((() => { … })(), fn)`, the same thing `migrate` writes for a `useMemo` block.
  - **The audit:** `effect`'s argument is the function itself and is printed as written (an
    effect returning a function returns its cleanup, legitimately); `load`'s function and a
    function key are printed as written, never wrapped again; `lazy` (with `on:`) is not built
    (D143) and is `QX-NOT-AVAILABLE`. Each has a corpus case.
  - **Open:** `watch(ref(x), fn)` watches the signal object (also never fires); not an arrow,
    so outside this rule.
- **D163 — The VS Code extension is packaged on every CI run, never published.**
  - **The manifest:** `packages/vscode` declares `engines.vscode` `^1.95.0`, `publisher` "qat",
    `repository`, `license` and a `LICENSE` file, plus a `package` script (`vsix` stays an alias).
  - **How it is packaged:** `package.mjs` runs `vsce package` in a staging folder whose manifest
    lists only what the extension ships, so no warnings are left. It starts vsce through node, not
    the `.bin` shim, which is a `.cmd` on Windows. Running `vsce package` by hand fails on purpose:
    in the root it reads the workspace manifest, and in the package it would walk the pnpm
    symlinks and drop the native binding. The README says so.
  - **CI:** the `vsix` job in `ci.yml` (Linux, macOS) uploads the `.vsix` as the run's artifact.
    `vsix:test` installs the package in a clean VS Code and passes.
  - **Open:** Windows packaging is untested here.

## 2026-10-20 · Phase 7a (source: the owner's Phase 7 message; qat-additions-prompt.md §6.2, §6.2.0, §6.2.1)

- **D164 — `@qat/vitals` is ≤ 650 B (owner; the spec's 300 B cannot hold the four metrics).**
  - **Measured:** 603 B gzip. The browser API names it cannot avoid (`largest-contentful-paint`,
    `PerformanceObserver`, `durationThreshold`, `visibilitychange`, `sendBeacon`,
    `hadRecentInput`, `interactionId`, …) take about 220–290 B by themselves.
  - **API:** `vitals({ endpoint, router? })`. The endpoint must be same-origin; it is checked at
    setup and there is no default. Nothing runs until `vitals()` is called.
  - **Route:** keyed by the route *pattern*, read through the router's `route()` signal passed as
    `router`. vitals imports no router and stays in layer 1. Without a router, the route is
    `location.pathname` with numeric and UUID segments written as `:id`.
  - **Metrics:** TTFB `responseStart`; LCP, the last candidate; CLS, the per-visit sum without
    input-driven shifts (session windows would cost +46 B); INP, the slowest interaction. A visit
    ends on a pattern change or when the page is hidden.
  - **Payload v1:** `{ v: 1, route, TTFB?, LCP?, CLS?, INP? }`, one `text/plain` beacon per visit,
    identifier-free, never retried. It is the data source for `qat budget` (Phase 8,
    docs/vitals.md).
  - **Tests:** examples/vitals-cases.
- **D165 — The first-party total (D3, 15 kB) measures what a typical app ships (owner).**
  - **Inside:** the core, router, store, load, form, head and federate.
  - **Outside:** opt-in packages (`@qat/vitals`, and, as they land, `@qat/resume`,
    `@qat/form/offline`, `@qat/router/speculate`). Each has its own size-limit budget and is
    reported apart, as the bridges already are.
  - **Measured:** 14,538 B with vitals outside (14,982 B with it inside).
- **D166 — `qat compress --pwa`: a route-aware service worker from compress's own route sets.**
  Without the flag the output does not change.
  - **Install:** the worker precaches the shell, `offline.html`, the manifest and its icons, the
    page's own assets, and the entry route's set. Each file is fetched with its SRI hash.
  - **Offline navigation:** a route whose whole set is cached gets the shell (matched with the
    router's own regex). Any other URL gets `offline.html`.
  - **Assets** are cache first, fetched with their SRI, so a tampered file is never cached.
  - **`load` GETs** follow the load's `stale`: within it the cache answers, after it the network,
    with the cache as the offline answer.
  - **Generated files:** the manifest comes from `index.html` metadata. An app's own
    `offline.html` or `<link rel=manifest>` wins. The registration is one inline script, hashed
    and nonced like the rest (strict CSP and SRI are tested).
  - **Size:** 3.64 kB gzip on the shop (≈ 1.8 kB logic; the rest is the precache and SRI data).
- **D167 — A load's `stale` reaches the worker through its request.** `@qat/load` sets
  `signal.qatStale` (+26 B; @qat/load 1,219 B). While a worker controls the page, the `--pwa`
  fetch hook sends it as `x-qat-stale`, so no cross-origin preflight is triggered, and the worker
  removes it before the request leaves. Rejected: extracting URLs at compile time (fragile), and
  caching every GET (it ignores `stale`).
- **D168 — Offline forms are `@qat/form/offline`, an opt-in entry (D165).**
  - **API:** `form(schema, { action, offline, name, onSubmitted, onFailed, queue })`. Submits
    POST the values as JSON; `f.queued` counts what waits; a 409 sets `f.error` with the
    server's message, and every other non-2xx goes to `onFailed`.
  - **The queue:** IndexedDB (`qat-form` v1). The lazy prompt's store adapter is not built (D143),
    so this is a minimal one.
  - **Replay** goes in order under the `qat-form` Web Lock, on `online` and at start from the
    page, and on Background Sync from the worker. Results go out on the BroadcastChannel
    `qat-form`.
  - **Size:** 2,092 B with the form core (limit 2.5 kB), outside the first-party total. It is kept
    out of the shared `qat` chunk, so routes that do not use it do not pay for it.
  - **Open:**
    - no idempotency key, so a lost response can be replayed twice;
    - worker-replay results with no page open are not kept;
    - the router's own route loads are not tagged with `stale`;
    - `qat-data` has no size or age limit;
    - federated remotes are not precached.
- **D169 — The server/client boundary is a set of `qat check` errors** (§6.2.0; no "use client").
  Every one is suppressible with `// qat-ignore CODE` or `package.json#qat.lint`.
  - **`QX-SERVER-DOM`:** a browser API in server-run code. Fix-it: wrap it in `mount()`.
  - **`QX-SERVER-INTERACTIVE`:** an interactive component (`on:`, `bind:`, `mount`, `idle`) on a
    server or static route. It is reported at the route's `mode`, with the fix-it `'island'`.
  - **`QX-SERVER-GLOBAL`:** a module-scope `store()`, `signal()` or `state()` that server-run code
    reads. It points at `store.scoped` and `provide()`. A read in a handler or `mount` is fine.
  - **`QX-CACHE-LEAK`:** a shared-cache load (`'static'` or a duration, since an edge cache is
    shared) that reads a `cache: 'user'` load. Fix-it: make it `'user'`.
  - **`QX-ROUTE-MODE`:** an unknown mode.
  - **`QX-ENV-PRIVATE`:** stays an error in every mode, until `compress` builds a server bundle
    that strips server-only code from the browser one. It is now also checked by `qat check`
    itself (it was dev/compress only).

  **What runs on the server** (docs/dev.md; the header of `packages/compiler/src/boundary.ts`):
  - On server/static/island routes, the server runs:
    - the route table, the page, its layouts and `catch:` pages, and their imports;
    - module top level, component setup and the markup's expressions;
    - `load` functions and keys, the route loads and guards;
    - callbacks called on the spot (`derived`, `untrack`, `watch`'s source, …).
  - `mount`, `unmount`, `idle`, `effect`, the `watch` callback, `on:` handlers and
    `typeof window` branches run in the browser only.
  - The check is lexical: a helper called from elsewhere is not followed.

  **The rest:**
  - **Where `mode` lives:** only on `page()`, as a string literal (default `client`).
  - **Island routes** render on the server, so every rule but the interactive one applies.
  - **The tests:** a 40-case matrix (5 rules × 4 modes × allowed/forbidden), 86 corpus tests in
    all, and CLI tests.
  - **Compiled output:** byte-identical for 33 files compiled four ways.
  - **Reachability:** the import walk is now the compiler's, shared with `qat check --unused`.
  - **`static()`:** cannot be an API name, since `static` is reserved in strict mode. The
    §6.2.0 rule about it is dormant until Phase 10b names that feature.
  - **Typed `href`s** may add `?…` or `#…` to a route path.
- **D170 — The core is trimmed to the app at build time (§6.2). Its units are modules plus
  build-time flags.**
  - **The units:** `dom.ts` is a barrel over `template`, `bind` (attr/prop/class/style), `events`,
    `content`, `branch`, `list` + `lis`, `render` and `selector`. Algorithms inside a kept module
    are gated by `__QAT_*__` flags (`src/flags.ts`); `packages/qat/units.json` is the catalogue.
  - **The builds:** `dist/` and `dist/min/` set every flag to its full value; `dist/units/` leaves
    them free.
  - **compress:** a scan pass reads every compiled module's runtime calls (and the arguments that
    pick an algorithm: `on`'s type and options, `list`'s key and index, `template`'s svg); then
    the build resolves `qat*` to `dist/units/` with those flags. What the reader cannot follow (a
    namespace import, a runtime function passed as a value, a computed event type) keeps everything
    it could reach. `dist/core.json` and `--analyze` show which units were kept and why;
    `--full-core` turns trimming off. Dev always loads the full core.
  - **Rejected:** a generated entry alone (it cannot remove algorithms inside kept functions),
    side-effect registration (it costs bytes in the full core), and shipping `src` (it loses
    property mangling, ≈ +200 B).
  - **Sizes:** full core 4,138 → 4,136 B, qat package 6,468 → 6,456 B (the event handlers share
    one `handle()`).
  - **Trimmed** (Rolldown, full core 4,060 B by that method):

    | app | trimmed core |
    |---|---|
    | static landing page | 1,572 B (target ≤ 2 kB) |
    | router-cases | 2,080 B |
    | plugins | 2,179 B |
    | benchmark | 3,105 B |
    | ui-gallery | 3,316 B |
    | shop | 3,650 B |
    | docs | 3,739 B |
    | federation shell | 3,765 B |

  - **The shop target (owner):** 3.5 kB becomes 3.65 kB. Its keyed `{for}` keeps the LIS (main
    §3); dropping the LIS and the fast paths would have reached 3.46 kB at the cost of row moves
    and the swap/clear fast paths.
  - **Federation:** `qat federate` writes `uses: [...]` into `qat.json`. A shell trims by the union
    of its remotes' uses, read at build time; an unreadable remote means the full core. A remote's
    own shared copy is always full. `checkUnits()` in the inline boot turns a remote that uses a
    unit the shell trimmed into a `QatFederationError` naming both, before the app starts.
  - **Tests:** every example's Playwright suite passes on its trimmed build
    (`scripts/e2e-trimmed.mjs`), and the benchmark apps ship the trimmed core. Rows 03 and 07 read
    over at 5 runs; at 15–90 runs they are noise (trimmed 1.001 vs full 0.996).
  - **Open:**
    - user Rollup plugins run twice (scan pass and build);
    - export-level units are never trimmed from shared federation copies;
    - compress (Rolldown) and size-limit (esbuild) measure the core differently (4,060 vs
      4,136 B).
- **D171 — Render modes: the server renders, the browser resumes, the DOM is never rebuilt
  (§6.2.0).** The design is `packages/server/DESIGN.md`.
  - **The modes** (owner): `'server'` and `'static'` render on the server, then ship and resume
    every component. `'island'` resumes only the components the compiler does not mark pure (no
    state, handlers, effects, loads or context, plain props); a pure one never runs in the
    browser. `'client'` is unchanged, and such routes never run on the server. `QAT_MODE` sets the
    default, for tests.
  - **String renderer:** `@qat/server` implements `Renderer` over light DOM-shaped nodes with an
    HTML serializer. Style attributes are left out (the strict CSP; the CSSOM sets them on resume).
    `define(…, { shadow: true })` is written as Declarative Shadow DOM.
  - **The server pass:** one synchronous pass in a per-request root, with `provide(LoadCache)`; a
    `store.scoped` store is per request. Setup and bindings run; `mount`, `effect` and `idle` never
    do. `<Head>` winners go into `<head>`.
  - **Resume:** a claim renderer takes the server node at each position instead of cloning. A
    failed claim clones fresh, so a client value that differs touches only its own nodes (tested).
    The router's first navigation runs as usual, with `postTask`/`startViewTransition` shadowed
    during the first pass, so the core and the router carry no resume code.
  - **What is serialized** (the owner's stop rule did not trigger): load results by positional id,
    route data by route-loader number, the matched chain's module URLs and the container id.
    Component state comes back by re-running setup. No node table and no ids on nodes:
    positions are the ids. The comment markers (`<!---->`, `<!--[-->…<!--]-->`, `<!--|-->`,
    `<!--,-->`, `<!--q:…-->`) are HTML, not state.
  - **Load options:** `cache: 'static' | '<n>ms|s|m|h|d' | 'user'` caches values, not HTML, since
    the pass is deterministic given its values; `'static'` is filled at build into `cache.json`.
    `then: 'user'`. `stream: 'critical'` blocks the first chunk; other loads stream as
    `<script type="qat/data" for id>` chunks in completion order.
  - **Prioritized resume:** `page(p, { resume: [...] })` resumes at component granularity. The
    rest gets `aria-busy` and resumes in ≤ 8 ms idle slices; an inline bootstrap queues and
    replays its events. Measured at 6× CPU: the listed search box is ready in about 5 ms at 50
    cards and about 10 ms at 4,000 (one pass: about 400 ms).
  - **Carried into SSR** (one test each): `<Head>`; `redirect` → 302 and `notFound` → 404;
    `{try}` → catch branch on the server, retry in the browser; parallel layout loads; a failed
    load → the catch page with a 500. The image pipeline does not exist yet, so there is no
    `<picture>` test.
  - **Adapter interface:** `createHandler({ app, template, … }) → (Request) => Promise<Response>`.
    The node side is `serveStatic` and `listen`. `qat compress` writes `dist/server/entry.mjs`;
    `qat preview` serves through it; `qat dev` renders server routes client-side and says so.
  - **Measured:**
    - the shop passes its full suite in server, static and island modes (23 passed each; the
      skipped tests are dev-only and `--pwa`);
    - Lighthouse 100/100/100/100 for the server-rendered home, on throttled mobile; its touch
      targets were enlarged to 24 px for it;
    - the compiled benchmark output is byte-identical; the core 4,136 B (unchanged);
    - router 2,878 B; `@qat/load` 1,369 B (the seed hook); first-party total 14,733 B.
  - **Sizes (owner, D165):** `@qat/resume` ≤ 2.5 kB (2,480 B). With `/later` it is ≤ 3.1 kB, and
    `/element` (DSD) ≤ 2.55 kB. All are opt-in, paid only by non-client routes. `@qat/server` is
    7.7 kB, server-only.
  - **Open:**
    - island mode does not run pure components but still ships their code (that needs
      cross-file pruning in the bundler);
    - positional load ids shift if the client creates a different set of loads;
    - loads inside shadow-DOM elements are not resumed;
    - `transition:` enter animations run on resumed elements.
- **D172 — `QX-SERVER-INTERACTIVE` is a warning (owner, with D171).** It is no longer an error,
  since server and static routes ship their components. It fires only where `mode: 'island'`
  would save JavaScript: the route reaches pure components that island mode would never run. The
  warning names them, and the fix-it sets `'island'`. `QX-SERVER-DOM`, `QX-SERVER-GLOBAL` and
  `QX-CACHE-LEAK` stay errors.
- **D173 — The docs site's total budgets grow with its pages.** Every `docs/*.md` is a chunk and
  an index entry, so each page past 19 adds 3 kB to the site-JS limit (120 kB at 19) and 2 kB to
  the search-index limit (40 kB). A route's first load (< 60 kB) is the fixed gate.

## 2026-10-21 · Phase 7b (source: the owner's Phase 7b message; additions §6.2.1)

- **D174 — 7a's second wave is built inside 7b (owner).** 7a was accepted before its second wave
  ran: speculative navigation, the edge and static adapters with `qat compress --static` (and the
  docs site's switch to it), progressive forms and federation SSR. They are built alongside 7b's
  items, and `phase-7` is tagged only when all of them are done.
- **D175 — The config policy (7b §11): there is no config file.**
  - **Behaviour options live in code:** `router(...)`, `page(...)`, `load(...)`, `federate(...)`.
  - **Small project settings** live in `package.json#qat`: `adapter`, `base`, `plugins`, `lint`,
    and `site` (the site's URL for `sitemap.xml`; added by the owner, 2026-10-21).
  - **One-off choices are CLI flags:** `--pwa`, `--static`, `--audience`, `--base`, `--lib`,
    `--compare`, `--sign`, …
  - **Standard ecosystem files are read as they are:** `.env*`, `browserslist`, `tsconfig.json`,
    `postcss.config.*`, `qat.federate.js` (the federation manifest, D-federation), `csp.json`
    (an output), `qat.shake.json` (a library's declaration).
  - **Rule:** a feature that seems to need `qat.config.*` stops and is reported to the owner
    instead.
- **D176 — Every machine-readable output carries `$schema` and `version`; the schemas are
  `@qat/schemas`.**
  - **The envelope:** `"$schema": "https://qat.dev/schema/<name>/v<n>.json"` and an integer
    `version`, written first by `stamp()`. Bare arrays and maps move under a key at v1
    (`check --json` → `diagnostics`, `explain --json` → `components`, `env --json` → `variables`,
    `cache.json` → `entries`), so the envelope never mixes with data.
  - **The 15 formats:** `qat.json`, `env.json`, `csp.json`, `audit.json`, `core.json`,
    `manifest.json`, `server/routes.json`, `server/cache.json`, `report.json`, `proof.json`,
    `check`, `unused`, `explain`, `variables`, and the vitals beacon. `snapshot` is reserved for
    Phase 8.
  - **Older versions are readable forever:** an unversioned file is v0; `readManifest()` upgrades
    step by step and refuses a newer version; a version is never removed. Readers in the runtime
    accept both forms.
  - **Signing:** `packages/toolchain/src/sign.js` signs ed25519 over the canonical JSON, with an
    in-file `signature`. `qat federate --sign` and `qat verify <file> [--key]` use it. Trust comes
    only from the key the verifier is given; the federation boot does not verify (byte budget).
  - **The vitals beacon** carries `$schema` and `version` too, as the owner's list requires:
    `@qat/vitals` 603 → 635 B (limit 650 B), +56 B per beacon. Earlier `v: 1` beacons stay
    readable.
  - **Tests:** every JSON file in the builds of the shop (client, server, static), ssr, docs and
    federation validates (`schemas-emitted.test.ts`); 114 schema tests check the small validator
    against Ajv.
  - **Open:** `qat migrate --json` and the MCP tool results are not versioned. External scripts
    reading `check --json` as an array break.
- **D177 — Audience builds, locale-split messages and semantic shaking are compile-time
  mechanisms (§6.2.1).** No runtime byte was added.
  - **Compiler facts:** every compile returns `meta.facts`: third-party calls with their
    constant arguments, `t()` keys, and links. What the reader cannot follow counts as a
    whole-package use.
  - **Audience:** `page(p, { audience: [...] })`; `qat compress --audience <name>` → `dist/<name>/`.
    - Pages the audience lacks are cut from the route table before anything compiles, and a
      layout goes when all its pages do. What only they reach is absent, not hidden (grep-proven,
      runtime units included).
    - `QX-AUDIENCE-LINK` reports a link from shipped code into a cut route; `qat check` reports it
      per audience and `compress` fails on it. `QX-AUDIENCE-VALUE` reports a non-literal list.
    - Each audience has its own SRI, CSP and audit files plus `audience.json`, which lists only a
      count of the removed routes.
    - An unknown `--audience` name is an error.
  - **Locales:** by convention `locales/<locale>.json`, with no setting.
    - Each chunk that asks for keys gets its own message file per locale, registered with its SRI
      through `__qat_i18n`. A non-literal key gives that chunk the whole dictionary.
    - `dist/i18n.json` maps routes × locales and lists missing keys (compile errors come with
      `qat/i18n`, Phase 9). `negotiate()` reads `Accept-Language`.
    - The test fixture: examples/bundle-cases.
  - **Shaking:** only libraries with `qat.shake.json`. Its flags are replaced inside that library's
    files only, and its call rules keep what the app's constant arguments need.
    `dist/shake.json` explains each flag. A library without the file is untouched.
  - **Open:**
    - viewport preloading loads message files early (active locale only);
    - `@qat/server` does not yet use `i18n.json`;
    - `--pwa` does not precache message files;
    - federation's shared packages are not shaken.
- **D178 — Speculative navigation is an opt-in entry the compiler imports (§6.2).**
  - **Opt-in:** `page(p, { load, speculate: true })`; the `load` must be idempotent.
  - **The router core pays 0 B** (2,878 → 2,877). For a table with `speculate: true`, the
    compiler rewrites `router(table)` to `__qat_speculate(router, table)` from
    `@qat/router/speculate` (1,444 B, outside the total, D165). Server builds never do this.
  - **The detached build:** `hold(fn) → [result, commit]` in `qat/schedule` (+33 B to the qat
    package, 6,489 of 6,500 B; 0 B in the core entry). Setup and bindings run at once; `mount` and
    effects wait for `commit()`. Rejected: a holdable `mountScope`, which was +22 B in the core.
  - **Using a held tree:** it is built under its layout's owner, so `inject` works, and used only
    when the page, the layout instance and the data match at the click. The navigation adopts the
    prefetch's `load`, so there is never a second load.
  - **The rules:**
    - at most 2 held trees, LRU;
    - dropped after 30 s, when the layout unmounts, or on `saveData`, 2g, `deviceMemory` ≤ 1 GB or
      critical CPU pressure;
    - never for `defer`, guarded, `prefetch: false` or non-client routes, so it does not overlap
      delta navigation;
    - no events and no effects before the commit.
  - **`<Head>`** picks its winners at mount (+4 B, 397/400), so a held page's title wins after
    its commit.
  - **Measured** (3,000-row page, preview build, median of 7): click → commit 16.5 ms speculated
    vs 41.6 ms normal; click → paint 64.6 vs 85.4 ms. The commit itself takes about 1 ms vs
    9–14 ms; the rest is the view transition's frame and the browser's paint.
  - **Open:**
    - a page whose layout is not on screen yet is not speculated (that needs the router's private
      outlet);
    - an `import()` of a loaded module costs about 15 ms on normal navigations (a router-core
      cache would cost bytes);
    - headroom is thin: the qat package has 11 B left, `@qat/head` 3 B.
- **D179 — `qat compress --base <path>` (7b §9) costs no router byte.**
  - **The setting:** `--base`, else `package.json#qat.base`, else `/`. A base is a same-origin path
    (`/shop/`) or `./` for relative URLs; anything else is refused with a fix.
  - **What gets the base:** every URL compress writes. That covers the entry, preloads,
    stylesheets, import-map SRI keys, the federation boot, the `--pwa` worker scope, manifest and
    offline page, and the server build. In HTML and CSS, only root-absolute URLs naming a file in
    `public/` are rewritten.
  - **The router:** `compileRoutes(…, { base })` prefixes the top-level table keys, `redirect()`
    literals, guard redirects and the `to.*` helpers, so the router has no base code. A relative
    build computes the prefix from the routes chunk's URL, on line 1.
  - **Also new:** `import.meta.env.BASE_URL`; `qat preview` reads the base from the build. A
    relative base with server-rendered routes is an error.
  - **Tests:** the shop's suite passes under `/shop/` (preview 30, server 23, static 23).
  - **The harness:** the official benchmark's `relative-assets.mjs` is deleted; the harness app
    sets `"qat": { "base": "./" }`.
  - **Open:**
    - hand-written `href="/x"` / `fetch('/x')` are not rewritten (use `to.*` and `BASE_URL`);
    - a relative base cannot serve deep links;
    - `qat dev` ignores the base.
- **D180 — The official benchmark has seven frameworks; the two React columns are two builds
  (D151).**
  - **The seventh:** the harness's own `react-compiler-hooks` at the pinned commit (React 19.0.0 +
    babel-plugin-react-compiler 19.0.0-beta, December 2024), unchanged, next to `react-hooks`
    (React 19.2.0). Every table names the build of each column.
  - **Installs:** every install the script runs uses `--ignore-scripts`, and all eight `@qat`
    packages are vendored (the 0.9.0-rc.1 tarball names had broken the earlier vendoring).
  - **Smoke** (1 iteration, busy machine, not results), weighted CPU geometric mean:

    | Solid | Qat | Svelte | Vue | React Compiler | React hooks | Angular |
    |---|---|---|---|---|---|---|
    | 1.09 | 1.14 | 1.14 | 1.14 | 1.44 | 1.48 | 1.75 |

    Size/first paint: Qat 1.00, the smallest.
  - The full idle-machine run stays the owner's (D155).
- **D181 — Toolchain gaps (7b §10), and `migrate --config` (§12).**
  - **`import.meta.glob`:** a transform-time expansion into plain imports, the same in dev and
    compress.
    - The default is lazy; `{ eager }`, `{ import }` and `?raw` are the options.
    - A non-literal argument is `QX-GLOB`.
    - It is typed by a generated `glob.d.ts`, written only when used.
  - **Workers:** `new Worker(new URL(…, import.meta.url))` (and `SharedWorker`) is its own entry, a
    hashed file with its own copy of qat, since it runs in its own realm.
    - Its SRI is recorded in `manifest.json` and the import map, and `csp.json` gains
      `worker-src 'self'`.
    - In dev a worker has no import map, so its bare imports are resolved on the server.
  - **The server target** is `dist/server/` (D171), which every adapter starts from.
  - **`qat compress --lib`:** `src/index` → ESM + `.d.ts` + `custom-elements.json`.
    - The manifest is the standard Custom Elements Manifest from `define()` (attributes,
      properties, `emits<…>()` events); its own `$schema`, not a qat.dev one.
    - Dependencies stay external; each component's `<style>` registers itself.
    - examples/lib-elements is consumed by a React 19 app (examples/lib-react) through Custom
      Elements, tested.
  - **`qat migrate --config webpack.config.js | vite.config.* | react-scripts`:** reads the config
    statically and never runs it. Each section is mapped, convention (delete it) or MANUAL.
    - **What it writes:** `index.html`, `package.json#imports` (and the `#name` rewrites), `.env`
      (PUBLIC_ names), script flags, `qat.base`/`qat.plugins` and `qat.federate.js`.
    - **The old file** is removed only when nothing is manual. `qat dev` now honours
      `package.json#imports`.
    - **Coverage:** Conduit (CRA, `--config react-scripts`) 14/14; a realistic webpack config
      (examples/migrate/webpack-dashboard) 26/29. Manual: the `@svgr` rule, Sentry's plugin and
      `performance`.
  - **Open:**
    - glob types merge the same relative pattern from two folders;
    - worker edits are not hot-updated;
    - `--lib` reads props of `function` components only;
    - `migrate --config` does not follow mutations after the literal and takes the production
      branch of a condition.
- **D182 — Progressive forms and federation SSR (§6.2.0; 7a gaps, D174).**
  - **Progressive forms** add no API.
    - **The markup:** on a server-rendered route the server writes
      `method="post" action="<page>?qat-form=<n>"` and each field's `name`/`type`/value.
    - **The no-JS path:** a native POST re-renders with the posted values and validates each
      field with HTML's constraint rules plus the schema's `validate` (one shared table of 49
      cases, checked against Chrome). Invalid → 422 with the errors. Valid → the form's own
      `f.submit(handler)` runs on the server; `navigate(to)` there becomes a 303, otherwise a 303
      back to the page. A cross-site `Origin` gets 403.
    - **With JS** the same nodes resume as the reactive form, keeping what was typed.
    - **Cost and packaging:** `@qat/form` +65 B (1,205 B); the server side is `@qat/server/form`,
      server-only. `docs/form.md` names this the default for public-sector forms.
  - **Federation in SSR** is declared in code: `remote(name, path, { ssr: 'import' | 'fragment',
    timeout })`. A remote's expose becomes `{ client, server, fragment, modules }` in `qat.json`.
    - **`'import'`:** the shell's server imports the remote's server module, bound to its own
      `qat`/`@qat/*` copies.
    - **`'fragment'`:** an ESI-style `<!--qat:remote:name-->` filled from the remote's
      `/__qat/fragment` within the timeout (default 1,000 ms).
    - **Fallback:** a late or failed remote renders in the browser.
    - **Resume:** a remote's route numbers carry its name (`'payments:0'`).
    - **Cost:** `@qat/federate` 1,954 B. Server code lives in `@qat/server/federate`.
    - **Tests:** examples/federation, one remote by import, one by fragment, a timeout fallback,
      client-only remotes.
  - **Resume fix:** a defined custom element's children are never claimed (+11 B).
  - **Open:**
    - no CSRF token, only the `Origin` check;
    - form ids are positions;
    - `@qat/form/offline` routes must stay client (not enforced);
    - fragments carry no cookies or shell context, and drop the remote's `<Head>`;
    - a redeployed remote is picked up only after a server restart;
    - `AsyncLocalStorage` needs `nodejs_compat` on Workers.
- **D183 — The docs site's size gates measure code; its content is reported (owner; replaces
  D173).** Every `docs/*.md` page is its own chunk (`{ slug, title, description, html }`), and a
  prerendered page's HTML holds its article, so Phase 7's docs growth failed gates meant for code.
  - **Gated:** the site's code (layouts, router, runtime, search, playground pages) < 45 kB gzip
    (35.4 kB when set). Each route's first load without its own content (its HTML document and
    docs chunk) < 60 kB: 33.6–38.9 kB.
  - **Reported, not gated:** the docs text (104.5 kB over 21 pages), the search index (49.2 kB,
    loaded on the first search) and each route's own content (7–30 kB).
  - Lighthouse stays 100 on all 25 pages in both schemes.
- **D184 — Deploy adapters, `qat compress --static`, the sitemap (7a §2; 7b §14).**
  - **The adapters,** chosen by `package.json#qat.adapter`:
    - **`node`** (the default): `dist/server/entry.mjs`; env from `process.env` at start.
    - **`edge`:** `dist/_worker.js` (a Cloudflare module worker over `env.ASSETS`) and
      `dist/server/fetch.mjs` (generic `{ fetch }`). Both are self-contained with no Node import
      (tested), and take their env from the platform at the first request.
    - **`static`:** files only, `--static` implied. `dist/<path>/index.html`, `404.html` from
      `'*'`, and `200.html` only when a route is left to the browser. Env from the build machine,
      with missing names logged.
    - Each adapter fills `#qat-env` before the app's modules run. Pages prerendered at build use
      the unfilled shell, so no build value ends up in a node or edge page.
  - **`--static`** prerenders every `'static'` route (and server/island ones under the `static`
    adapter) complete, with resume state: `createHandler({ prerender })`. Guarded routes and
    routes with params but no `paths` are skipped, and the reason goes into `dist/static.json`
    (schema `static` v1). `qat preview` serves a static build the way a static host does.
  - **Entries:** `page(p, { paths })` (a list or a function) is the one way to declare a route's
    entries. It is types-only in the router, 0 B at runtime.
  - **The sitemap:** `sitemap.xml` lists every param-less route plus the `paths` entries, never a
    guarded route or `'*'`, and only pages that answered 200. The site URL comes from
    `package.json#qat.site` (owner, D175) or `--site`. A `robots.txt` gets its `Sitemap:` line.
  - **The docs site** is built by `--static` with the `static` adapter (`mode: 'static'` routes,
    `paths` for docs pages). Phase 6's headless-Chrome prerender and `boot.js` are gone, which
    ends D153's no-hydration stopgap. verify-prerender passes on 25 routes, also failing if
    resume removes a body element; Lighthouse is 100 everywhere.
  - **Resume fix:** list rows with several root nodes. `@qat/resume` is at its 2,500 B limit
    after three equivalent rewrites in claim.ts.
  - **Open:**
    - the edge build has no progressive-forms or federation preamble (`node:async_hooks`), so
      no-JS POSTs are not answered on edge;
    - a federated shell gets no deploy step;
    - app plugins' emitted assets land in `dist/server` under node and edge.
- **D185 — The compress core (§6.2.1): exact route sets, content addressing, incremental and
  provable builds.**
  - **Per-route sets** replace the shared-chunk heuristic. Modules are grouped by route-set
    intersection; one under 3 kB minified is merged into its most common requester of the same
    set; `page()`/`lazy()` targets stay separate. `--analyze` shows each route's set and the rule
    that placed each module. A Playwright test checks that the network loads exactly a route's set
    and that every chunk of it is preloaded.
  - **Content addressing through the import map:** chunks import each other by module id, the map
    names the hashed files, so an edit re-addresses only the chunks containing it. On the scale
    app a returning visitor re-downloads after one edit:

    | edit | before | after |
    |---|---|---|
    | a leaf component | 99.4 % | **0.11 %** (1 file, 1.4 kB) |
    | the shared header | 99.4 % | **0.12 %** |
    | a store | 99.4 % | **0.12 %** |

    The price: `index.html` carries the map (81 kB gzip vs 61 kB), and total JS is +9 % (smaller
    chunks compress less well).
  - **Incremental `compress`:** a cache in `node_modules/.qat/compress`, keyed by content hash and
    compiler version, safe to delete; `--no-cache` turns it off. On the scale app:

    | build | time |
    |---|---|
    | clean | 3.17 s (3.06 s before 7b) |
    | nothing changed | 0.63 s |
    | one component changed | 0.69 s (0.57 s in a warm process) |

    **The < 0.5 s target is missed.** The hot spot: Rolldown links and minifies all 1,106 chunks
    again (about 0.29 s), and SRI, sizes, budgets, report.json and proof.json over 1,000 routes
    take another about 0.28 s.
  - **Deterministic output:** no timestamps, fixed order, content-only hashes, relative paths, and
    server bundles without debug regions. `scripts/ci/deterministic.mjs` builds twice in two fresh
    directories and diffs (empty), and CI does it on Linux and macOS and diffs across them.
  - **`dist/proof.json`:** the commit, the toolchain versions, the lockfile hash and every file's
    hash. `--sign key.pem` signs it with ed25519 (sign.js, D176); `qat verify` checks it.
  - **`dist/report.json`:** per route its set, sizes, runtime units, dependencies, i18n keys and
    env names. `--compare` (default: the last build's report) prints the diff, and
    `qat compare a b [--markdown]` diffs two reports. `--fail-on size|deps|budget` sets the exit
    code. A GitHub Action template posts the diff (template only).
  - **The dev overlay** and `__qat.explain()` show the current route's production set and size,
    updated on HMR.
  - **`--stream`** is deferred: the adapters write a finished `dist/`, and nothing consumes chunks
    route by route.
  - **Merge fix:** with per-route sets an entry's static imports are separate chunks. Their CSS is
    the first paint's, inlined into `index.html`; it had become a JS-loaded file.
- **D186 — Delta navigation, SSR at scale, and the resume and SEO diagnostics (7b §8, §14, §15).**
  - **Delta navigation:** after the first page, a link to another server-rendered page asks once
    with `Accept: application/qat-delta`. The server sends the route data the browser lacks, the
    loads of the part that renders anew, and that part's HTML when the layout changes. The browser
    applies it through the claim pass, and the view transition still runs.
    - `/users/1` → `/users/2` is about 260 B and touches only the changed texts and attributes.
    - Pages that cannot render answer 204 and fall back to a client render; `keep` and
      `speculate` pages never ask. A response with a per-user or uncached value is
      `private, no-store`.
    - **Packaging:** opt-in entries `@qat/resume/delta` (with resume 3,044 B) and the server-only
      `@qat/server/delta`. The node handler is wrapped by `withDelta` and `withSeedCheck`.
  - **The diagnostics:**
    - `QX-RESUME-LARGE-SEED`: a route's serialized seeds over 50 kB; it suggests deferred
      streaming, chunking or `cache: 'user'`.
    - `QX-RESUME-STRUCTURE`: a `cache: 'user'` load drives a structural `{if}`/`{switch}`, which
      must then render client-side.
    - `QX-SEO-CLIENT-ONLY`: crawler-invisible client-only content on a server or static route; it
      suggests server content or `stream: 'critical'`.
    - **Fixed on the way:** a load settled between the markup and the state went into the seed
      while the HTML showed its skeleton; it now streams.
  - **SSR at scale** (103k-line app; Node 22; Chrome median of 3):

    | metric | server | island | target |
    |---|---|---|---|
    | render, typical route, p50 / p95 | 13.1 / **26.4 ms** | 11.8 / **18.5 ms** | p95 < 50 ms ✔ |
    | resume, largest route, one pass | 64 ms | 83 ms | |
    | resume with `resume: ['.search']`, first pass | **19.5 ms** | **17.9 ms** | < 100 ms ✔ |
    | first interactive element at 4× CPU, one pass / prioritized | 366 / 177 ms | 363 / 171 ms | |
    | seed of the largest route, `/big` → after the warning's remedy | 200 kB → **9.7 kB** | same | ≤ 50 kB ✔ |
    | memory per request, 100 concurrent | ~1.1 MB | ~1.35 MB | |

    At 4× CPU the prioritized first pass waits for the route's 300-component module graph to
    arrive and run. That is the hot spot; splitting the header into a lazy chunk would be the
    remedy, not done.
- **D187 — A load settled when the state is written is a seed (fixes D186's "streams" change).**
  - **What was wrong:** the server DOM stays reactive until it is serialized, so a load that settles
    after the pass is already in the HTML. Streaming it made the browser start on `loading` against
    markup that showed the value, and rebuild the node. Federation SSR caught it.
  - **Also fixed:** the shell server shares `@qat/resume/delta` with remotes.
  - **Re-measured** (SSR at scale; results/phase-7b-ssr.json; Chrome, the machine warmer than for
    D186's run):

    | metric | result | target |
    |---|---|---|
    | typical route p95 render | 22.4 ms (island) | < 50 ms ✔ |
    | largest route, prioritized first pass | 62.5 ms (one pass: 105.6 ms) | < 100 ms ✔ |
    | first interactive element at 4×, prioritized | 268–282 ms | |
    | memory per request | ~1.2 MB | |

  - **Missed:** `/big/fixed`'s seed is 200 kB again (target ≤ 50 kB). Its remedy load settles from
    memory before the state is written, so it is a seed. Data that arrives over the network would
    stream. Making `stream: 'deferred'` stream even a settled load needs its markup to render the
    skeleton instead of the value. That is open, with the warning (`QX-RESUME-LARGE-SEED`) still
    printed for the route.

## 2026-10-22 · Phase 8 (source: the owner's Phase 8 prompt; additions §6.3; Phase 7 accepted)

- **D188 — Frozen packages (A6).** From Phase 8 on, core, the `qat` package, the router,
  `@qat/resume` (and its `/later`, `/delta`, `/element` entries), `@qat/server` (and
  `/delta`) and `@qat/head` accept only net-zero-or-negative changes. A feature that needs
  bytes there is a new entry point, or it stops and is reported.
  - **Enforced:** `scripts/size/frozen.mjs` runs in `pnpm size` after size-limit. It compares
    with `scripts/size/frozen.json` and fails, naming the rule, on any added byte. A smaller
    size may lower the baseline (`--update`), never raise it.
  - **The baseline at the start of Phase 8:**

    | package | size |
    |---|---|
    | core | 4,135 B |
    | qat | 6,489 B |
    | router | 2,876 B |
    | resume | 2,500 B |
    | resume + /later | 3,056 B |
    | resume + /delta | 3,044 B |
    | resume/element | 2,539 B |
    | server | 7,977 B |
    | server/delta | 6,050 B |
    | head | 397 B |

  - CONTRIBUTING states the rule.
- **D189 — `check --json` compatibility and the `qat upgrade` ledger (A4).**
  - **The envelope:** `qat check --json` stays v1. `$schema`
    (`…/schema/check/v1.json`) + `version: 1` is how "every output carries schema/version" is
    implemented (D176), so there is no separate `schema` field.
  - **`--json=0`** prints the v0 array with a deprecation notice on stderr, through 0.9.x; it is
    removed in 0.10.0. CHANGELOG has an Unreleased › Breaking entry.
  - **The ledger:** `@qat/toolchain/upgrade-ledger.json` (schema `upgrade-ledger` v1, born
    versioned, shipped in the tarball) gets one append-only entry per breaking change or
    deprecation. Each entry carries a codemod id `<major.minor>/<id>`, reserved until Phase 11's
    runner ships it. The first entry is `check-json-envelope`.
  - **Rule:** no breaking change merges without its ledger entry.
- **D190 — Windows in CI (A5).**
  - **The matrix:** `windows-latest` runs check (build, typecheck, lint, test, size), a smoke job
    (`scripts/ci/smoke.mjs`: dev, one transform, HMR, `compress` of the shop, the LSP suite;
    everything spawned through `process.execPath`) and vsix. Determinism stays Linux + macOS.
  - **The conventions:**
    - every text file is LF (`.gitattributes`);
    - inside-root checks use `relativeUnder`/`path.relative`, never `startsWith(root + '/')`;
    - path helpers are tested with `path.win32`;
    - scripts use `fileURLToPath`/`pathToFileURL`, never `URL.pathname`;
    - tests link directories with junctions.
  - **The fixes:** drive-letter case in served paths and package detection; `static.json` and
    `migrate --json` paths; `import()` of raw paths. 23 windows-paths tests.
  - **Open until a Windows runner exists:** the full unit suite, vsce's `npm list`, `fs.watch`
    and HMR timing, Volar's URIs, long pnpm paths, and case-only import differences.
- **D191 — A load resolved at render time is seeded, not streamed (A2).**
  - **The rule:** `stream: 'deferred'` streams only data still pending when the page is written (a
    database or network call), not a value already in memory.
  - **The async fixture meets the target:** `/big/async` (rows after a 5 ms timer) seeds **9,672 B**
    and streams 190,661 B (target ≤ 50 kB ✔).
  - **The sync case is the documented limit:** `/big/fixed` (`Promise.resolve`) stays at 200 kB.
    `QX-RESUME-LARGE-SEED` fires for it, and when a load is among the largest parts its message now
    ends with that limit as a hint (in `@qat/server/seeds` and the compiler's table: server-only,
    0 B in the frozen packages).
  - **`QX-RESUME-STRUCTURE`** is silent on both routes, since neither has a `cache: 'user'` load. A
    control copy with `cache: 'user', then: 'user'` fires.
  - **Also fixed:** the `.qx` `LoadOptions` type lacked `cache`/`then`/`stream` (TS2353 in
    `qat check`).
  - **Open:** `qat check` ignores `QAT_MODE` and checks only literal `mode`s.
- **D192 — The edge adapter keeps no AsyncLocalStorage (A3, option b).**
  - **The evidence** (workerd 1.20260730.1 through miniflare, run locally in the scratchpad, not
    the repo):
    - without flags, `node:async_hooks` does not exist;
    - with `nodejs_als`/`nodejs_compat`, AsyncLocalStorage works, and the forms worked without JS
      (422 / 303 / 403);
    - but federation SSR `ssr: 'import'` cannot work on Workers under any flag: `import('data:…')`
      and `new Function` are refused;
    - Vercel Edge cannot be run locally, so it is unproven.
  - **So (a) does not hold.** The edge build stays free of Node APIs. Forms there are
    client-rendered, and federation is resolved in the browser (docs/server.md#edge).
  - **`qat preview --target edge`** serves `dist/server/fetch.mjs` and prints `QX-EDGE-NO-ALS`
    (info), listing the affected routes (server routes using `@qat/form`, and `remote(…, { ssr })`
    mounts). No explicit context passing.
  - **D184's wording is corrected:** the `'import'` blocker on edge is code loading from strings,
    not only `node:async_hooks`.
  - **Open (owner):**
    - an opt-in Cloudflare variant with `nodejs_compat` for no-JS forms;
    - `ssr: 'fragment'` on edge (fetch only; untested there).
- **D193 — Incremental compress under 0.5 s (A1), by a different remedy than prescribed.**
  - **Measured on the scale app** (median of 5, same session):

    | build | before | after | gate |
    |---|---|---|---|
    | one-file | 0.76 s | **0.41 s** | ≤ 0.5 s ✔ (all three edits) |
    | no change | 0.68 s | 0.39 s | |
    | clean | 3.22 s | **3.00 s** | ≤ 3.17 s + 5 % ✔ |

    Invalidation is unchanged (0.11–0.12 %).
  - **Why the prescribed remedy was not built:**
    - Profiling showed Rolldown's link/render/minify of all 1,106 chunks was about 0.10 s. The
      rest was our JavaScript: hook calls across the boundary, reading 1,313 sources, serializing
      a 14.7 MB cache twice, re-planning on any size change, and quadratic post-processing.
    - Linking only the changed chunk cannot be byte-exact: Rolldown names a chunk's exports after
      all its importers. Linking page p1's subgraph alone gives `qat.js` 23 exports instead of 28,
      under other names.
    - Reusing unchanged chunks' bytes from the previous build is safe and stays.
  - **What was built (algorithm only):**
    - unchanged sources known by stat + digest and not read (re-read within 2 s of a change);
    - Rolldown hook filters; facts read in the load hook; sizes found by compile key;
    - the chunk plan reused within its size margin (203 B here); the trim decision remembered;
    - the cache split into 16 files, written only when added to (format 5);
    - linear post-processing: bit-set preload closures, memoized route unions, HEAD from `.git`,
      one stat per file.
  - **Rolldown's `experimental.incrementalBuild`** (1.2.14) is in-memory and watch-only, and
    slower in one process (173–230 ms vs 106–117 ms), so it was rejected.
  - **Guarantee:** after an edit to a leaf, a shared component or a store, the incremental output
    is byte-identical to a clean build (shop test; `compress.mjs --only identity` over 2,218 files
    on the scale app).
  - **Remaining in 0.41 s:** Rolldown scan + render ~0.17 s, cache read ~0.03 s, the edited
    compile ~0.02 s, Rolldown import ~0.02 s.
- **D194 — Every tool from Phase 8 on reads `graph.json`; none derives structure from source
  (owner, B1).** The program graph is produced once, from the compiler's own analysis:
  `dist/graph.json` by `compress`, and `.qat/graph.json` by `dev`, incrementally. Snapshot,
  replay, repro, budget, the devtools and later tools read it through `@qat/graph`. An edge a tool
  needs that the graph lacks is added to the compiler's analysis, so the compiler and every tool
  share it, never re-derived in the tool.
- **D195 — The program graph (B1, §6.3).**
  - **Files:** `dist/graph.json` (`compress`), `.qat/graph.json` (dev; debounced, off the
    transform path, 5–11 ms after a change), and the schema `graph` v1.
  - **Ids:** `<path>#<declaration>`, always with `/`, never positions. Examples:
    `src/cart.qx#Cart.count`, `cart.items`, `Cart.on:click<button>#2`, `Cart.emit:pick`,
    `src/routes.js#/checkout`, `chunk:<name>`.
  - **Nodes and edges:** every node has its source span; handlers, effects, mounts and actions
    carry their write and call sets; nodes carry the value-abstraction attribute.
  - **Cross-file edges** are resolved by import (relative, `/`-rooted, `package.json#imports`):
    store fields read across modules, emit→handler chains, provide/inject across lazy
    boundaries, federation expose→shell (`merge(shell, ...remotes)`).
  - **One analysis:** the compiler's own. `reactiveGraph` and the program graph share one
    reference classifier; `meta.usages` and the graph's sites come from one walk. Turning the
    graph on changes no compiled output (parity corpus).
  - **Counts:**

    | app | nodes | edges | graph.json |
    |---|---|---|---|
    | shop | 188 | 208 | 37.5 kB |
    | scale | 44,418 | 62,680 | 10.8 MB |

  - **Slices (pending owner sign-off):** a self-contained slice cannot be ≤ 2 kB on the scale app,
    since every route reaches all 300 components (about 90 kB gzip). So a route slice holds the
    route and its chunk set, and each chunk's nodes and edges go in one shared part file,
    `dist/graph/chunks/<chunk>.json`, like the JS chunks.
    - Route slices: shop 164–204 B; scale median 408 B, largest 409 B.
    - With the chunk parts a route names, the shop's routes are 1.4–3.5 kB; a cold consumer on a
      scale route fetches about 130 kB of parts.
  - **API:** `@qat/graph` (`readGraph`; `node`, `find`, `children`, `within`, `out`, `in`,
    `readers`, `writers`, `reach`; `diff`, `merge`) and `qat graph [--route|--signal|--component]
    [--mermaid|--json] [--from]`. `__qat.explain()` returns graph ids for components, signals,
    owners and module stores; a dev e2e checks they are in `.qat/graph.json`.
  - **Tests:**
    - round-trip;
    - a no-op rebuild is byte-identical;
    - a file move changes only the path part of the ids;
    - Windows ids are byte-identical to Linux;
    - the dev graph built transform by transform equals a full rebuild;
    - a one-file compress equals a clean one;
    - a cross-file corpus for every edge kind;
    - `.qx`/`.tsx` isomorphic over every parity pair;
    - slice sizes;
    - no dev-only code in `dist/`.
- **D196 — The graph's cost** (scale app, 7 interleaved runs; compress prints hundredths, so
  ±10 ms):

  | build | added | gate |
  |---|---|---|
  | clean | +150 ms (4.9 %) | ✔ |
  | no change | +2.5 % | ✔ |
  | one file, leaf or header | +4.8 % | ✔ |
  | one file, store | 390 → 410 ms (**+5.1 %**) | ≤ 5 % ✘ |
  | dev, per transform | +0.04–0.07 ms (`routes.js` with 1,000 routes: +0.5 ms) | ≤ 1 ms ✔ |

  - **The store miss** is 20 ms against a 19.5 ms allowance, at the 10 ms resolution of the
    measurement (pending owner). The remedy would be sending the worker only the changed graphs.
  - **How the rest fits:** the join runs in a worker beside compress; a build whose fingerprint
    matches starts no worker and writes nothing; a changed file's segment is compared by its byte
    range; prune and proof skip `dist/graph/`.
- **D197 — What moved onto the graph and what did not (B1).**
  - **`__qat.explain`:** joined to the graph by id.
  - **Inlay hints and `qat explain`:** stay on the per-file graph of the same compile. Reading
    `.qat/graph.json` would make them depend on a running `qat dev` and go stale.
  - **`check --unused`:** stays. It needs files no entry reaches, text-level "likely" heuristics
    and CSS/expose checks the graph does not hold. It moves once the graph covers every project
    file and records imported names.

## 2026-10-22 · Owner review of B1 (source: project owner)

- **D198 — B1 accepted, with conditions.**
  - **Slices (D195), accepted.** A route slice is the route plus its chunk list; nodes live in
    shared per-chunk part files. Two conditions:
    - parts are content-hashed and follow the same retention as JS chunks;
    - runtime consumers load parts lazily: the devtools when opened, a version transition only for
      changed chunks.

    This replaces the §6.3 wording "a per-route slice ≤ 2 kB": the route slice is ≤ 2 kB, and the
    nodes come from shared parts.
  - **Cost (D196), accepted:** the +5.1 % store build is within the measurement resolution. The
    remedy (send the worker only changed graphs) is applied during B2–B5, and the new number is
    reported.
  - **Value domains:** the graph gets the primitive kind the compiler already knows for D36 (a
    primitive-only `state<T>` type argument) now. Type-checker-derived domains are Phase 9c.
  - **Open, Phase 9:** linking `inject()` to the provided value, and verification on a real
    Windows runner.
- **D199 — The devtools panel (B5).**
  - **Package:** `@qat/devtools-panel`. One classic-script agent runs in the page and is shared by
    the in-page drawer (`qat dev --devtools`, Alt+Shift+D) and a Manifest V3 extension
    (local-only zip). The panel code and the graph parts load only when the drawer opens (D198).
  - **The seven tabs:**
    - **Signals:** subscriber counts by kind; cold and large signals marked.
    - **Explain, element-first:** binding → writing effect → read signals → derived chain → last
      writer → source span. A disabled form button ends at the failing constraint and its
      `validationMessage`.
    - **Resources** per owner.
    - **Stores:** action log, time travel, edits through `restore(patch(id, value))`.
    - **Loads:** the cache with key, age, pending, stale.
    - **Federation:** remotes, shares, scopes, importing routes (from graph edges).
    - **Routes:** the graph plus the production view in dev, `graph.json` + `report.json` after a
      build, and a seam for `qat budget`.
  - **Zero frozen bytes:**
    - the agent finds the runtime's mangled field names once, by building a three-node graph
      through the public API;
    - it wraps `addEventListener`, the timers, the observers, `WebSocket` and `EventSource`;
    - it counts only what is created under an owner (`getOwner()`), and excludes the runtime's
      delegation.
    - `@qat/load` and `@qat/form` gained dev-only hooks; their minified builds are byte-identical.
  - **`QX-RESOURCE-GROWTH`** is a devtools-time warning: it fires when a component's unmounted
    instances leave more open resources on three disposals in a row. The shop's six-round
    navigation shows no growth, and a leaking fixture warns.
  - **Not in compress:** `compress` contains no panel code unless `--devtools` is passed (a grep
    test). With the flag, the drawer goes into `assets/qat-devtools/` and the app's chunks are
    identical.
  - **Open:**
    - it depends on the runtime's object layout staying discoverable;
    - writes after an `await` show `from: call`;
    - component-local loads are not listed;
    - the extension is not run in Playwright (branded Chrome refuses `--load-extension`);
    - the agent's dev cost is not measured.
- **D200 — Graph parts and slices are content-hashed (D198's condition).**
  - **Names and retention:** `dist/graph/chunks/<chunk>-<h8>.json` and `routes/<route>-<h8>.json`,
    with one unhashed `graph/index.json`. A file that keeps its name keeps its bytes; a build
    prunes what it no longer names, as `assets/` is pruned. Slices name their parts by hashed file.
  - **The lazy-load contract** (docs/graph.md): the devtools load the index → the route's slice →
    its parts on open; a version transition fetches only the renamed parts.
  - **Slice size:** route slices are now 1,553 B median gzip (408 B before; the hashed names), still
    ≤ 2 kB.
  - **The cost of the Merkle cascade:** a structural edit to a shared component rewrites every
    slice. On the scale app that is 1,004 files and about 0.72 s (B1: 2 files, about 0.57 s).
    D203 holds the alternative.
- **D201 — D36 primitive kinds are value domains.** A primitive-only `state<T>` argument fills
  `domain`: literals as written, `boolean` as `false`/`true`, `null`/`undefined`/`void` as
  `null`, and each keyword as its kind (`number`, `string`, `bigint`, `symbol`). Examples:
  `state<number | null>` → `['number', 'null']`; a template literal → `['string']`. Object
  members stay `null | non-null` or `opaque`.
- **D202 — The graph worker gets only the graphs it reads (D198's remedy).**
  - **What it gets:** the changed files and what they import or re-export, resolved on the main
    thread; the rest is prefetched in one batch. A changed interface's readers are asked for in one
    batch (it was ~1,000 round trips). `graph.json` is rewritten by copying unchanged byte ranges.
  - **Cost** (machine heavily loaded, load 6–33): the main thread waits about 5 ms for the worker
    (was 15–35 ms). Store build **+4.8 %** (was +5.1 %); shared one-file build +4.5 %; dev
    transform +0.04–0.07 ms. The no-change and leaf rows were noisy in the last run (+11–14 %;
    +2–3 % in the run before). To be re-measured on a quiet machine.
- **D204 — `qat budget` (B4, §6.3).**
  - **The command:** `qat budget [dir] [--endpoint <url|file.ndjson>] [--window 28d]
    [--target LCP=2500,INP=200,CLS=0.1] [--fail-on build|field|both] [--json]`.
  - **The columns:** `route · build kB · limit · p75 LCP · p75 INP · p75 CLS · target · status`.
    - **build kB:** from the graph's route→chunk edges (a new `catches` edge keeps catch pages out
      of the initial set) and `report.json` sizes; equal to D185's route sizes (tested).
    - **limit:** the route's `budget`.
    - **Field p75s** are nearest-rank, from the vitals rows within the window.
  - **Missing data** shows `—` with a warning and never fails. Exit codes: 1 when over, 2 for
    usage. `--json` is schema `budget` v1.
  - **For the panel:** `budgetTable()` in `@qat/graph/budget`; the toolchain seam
    `budgetTable({ root })` serves the panel's Routes tab.
  - **Pending owner:** a `package.json#qat.vitals = { endpoint, window }` key. Without it, the dev
    panel has no field data.
- **D205 — Snapshot, restore and `report()` (B2).** The package is `@qat/devtools` (6.05 kB gzip,
  outside the total; `/hot` 6.1 kB, `/replay` 6.99 kB).
  - **`snapshot()`** writes schema `snapshot` v1, with signals by graph id:
    - `signals` holds module signals and global store fields;
    - `instances[]` holds component state, scoped store fields and form values;
    - `loads[]`, `router` (URL, params, `keep`) and `head`;
    - `redacted[]` is always present; `opaque[]` lists values holding DOM nodes or functions,
      which are never serialized.
  - **Writable:** `patch(id, value)` gives a patch document that only `restore()` applies. The
    devtools' edits go through it.
  - **`restore()`** applies values now, and gives instances created later theirs at setup (matched
    by component, preferring the URL). Restored loads still revalidate by their `stale`.
  - **`report({ redact })`** is the snapshot, the last 50 errors, the user agent and the sequence.
    It honours `store({ redact })` (a TypeScript-only field, 0 B) and never keeps password-field
    input.
  - **In production**, `report()` needs `qat compress --report`, a recording build that points the
    compiler's existing dev instrumentation (`hot.h/d/l/n`, now with graph ids) at
    `@qat/devtools/hot`. A plain build contains none of it (tested).
  - The panel finds the package at `globalThis.__qat_devtools_api`.
- **D206 — Action log, replay, repro (B3).**
  - **The log:** a ring buffer (200 entries / 64 kB) of user-originated writes, meaning writes in
    the same task as a user event. Each entry is `{ t, signal, handler: graph id, from, target,
    value, seq, … }`. Start states are snapshotted before every half-log; redaction applies.
  - **The sequence format:** schema `sequence` v1, `{ start, url, steps[], expect }`, with
    `event | navigate | response | unmount | wait` steps. It is the shape Phase 9's `--explore`
    emits.
  - **The commands:**
    - `qat replay <file>` restores and plays with timing, pausing on the first `onError`;
    - `--to-test` writes a Playwright test marked `REVIEW:` that asserts only the nodes the
      handlers' write sets reach in the graph;
    - `qat repro <bug.json>` writes `tests/repro/<n>.test.ts`, which replays in happy-dom and
      asserts the final signal values.
  - **Open:**
    - instances never recreated cannot be restored;
    - keyless and route loads are not in the snapshot;
    - writes after an `await` are not attributed to their event;
    - `--to-test` needs Chrome and `@playwright/test`.

## 2026-10-22 · Owner review of B2–B5 (source: project owner)

- **D207 — B2–B5 accepted; the owner's decisions.**
  - **D203 decided:** slices name parts by chunk name; `graph/index.json` maps chunk → hashed
    part, like the import map. `index.json` is served unhashed with the same short-TTL/purge rule
    as `manifest.json`.
  - **`package.json#qat.vitals = { endpoint, window }`** is allowed, beside `qat.site` (D175).
    The endpoint must be same-origin or relative; a foreign origin is a warning,
    `QX-VITALS-FOREIGN-ENDPOINT`. Qat never sends data to anyone but the app's own server.
  - **Edge (D192 follow-up):**
    - a Cloudflare variant as adapter target `'edge-cloudflare'`: one code path, one workerd CI
      job; deferred to Phase 11 if it takes over a week;
    - `ssr: 'fragment'` on edge is tested now and recorded either way.
  - **Two open issues are closed in this phase, before B6:**
    1. a write after an `await` is attributed to its originating event, by carrying the event id on
       the owner (the continuation runs in it), with no AsyncLocalStorage;
    2. route loads and keyless loads go into the snapshot, keyed by graph id.
  - **Then:**
    - B6;
    - the devtools agent's dev cost is measured;
    - every gated number is re-measured on a quiet machine for the final report.
- **D208 — `edge-cloudflare`, one code path with `edge` (D207).** The target is
  `package.json#qat.adapter: 'edge-cloudflare'`.
  - **The difference from `edge`:** it also imports `@qat/server/form` with `node:async_hooks`
    kept external, so progressive forms work without JS. The Worker needs
    `compatibility_flags = ["nodejs_compat"]`; `compress` prints it and returns it as
    `deploy.edge.compatibilityFlags`, and no config file of Qat's is written (D175). Without the
    flag, workerd refuses to start (observed).
  - **Federation on edge:** the federation preamble goes into both edge targets, since it needs only
    `fetch`. Federated shells now get the edge deploy step (D184's open issue).
  - **Diagnostics:** `QX-EDGE-NO-ALS` is edge-only and covers forms only. A new `QX-EDGE-NO-EVAL`
    (info, both targets) explains `ssr: 'import'`.
  - **CI:** one workerd job (examples/workerd, a pinned miniflare 4.20260730.0, `--ignore-scripts`,
    workerd's postinstall disabled).
- **D209 — `ssr: 'fragment'` works on both edge targets; `ssr: 'import'` is client-rendered there
  (D207).**
  - **Tested in workerd** (10/10):
    - in time, the marker is filled, the page resumes keeping the server's node, and the remote's
      load is not re-run;
    - late (3 s), the marker stays, the response comes in about 1.0 s, and the browser renders the
      remote.
  - **`ssr: 'import'` on edge:** Workers refuse code from strings, so such a remote is mounted
    without `ssr` at build time (no wasted fetch per request).
  - **Closes:** D192's two open items, and D184's "no forms on edge" for Cloudflare.
  - **Found and fixed in `@qat/router/server`** (server-only; the client router is
    byte-identical): a failed `once` remote re-flattened the whole table. A remote already expanded
    in place (`/account/**` with a child route) was then flattened again into an invalid pattern,
    and every later request returned 500. Now only the failed remote's own entries are put back
    (regression test).
  - **Open:**
    - workerd (about 100 MB) is downloaded by every CI install;
    - Vercel Edge is unproven;
    - D182's fragment limits apply (no cookies or shell context, the remote's `<Head>` is dropped).
- **D210 — A write after an `await` is attributed to its event, carried per `await` (D207;
  deviates from "on the owner").**
  - **Why not on the owner:** the reactive Owner is not current after an `await` (`CurrentOwner`
    is a synchronous global, null in the continuation), and one slot per owner cannot tell two
    overlapping calls of the same handler apart.
  - **The mechanism:** in dev, `--report` and repro builds only, the compiler turns every `await x`
    in `.qx`/`.tsx` into `hot.w(hot.k(), await x)`. `hot.k()` is evaluated before suspending and
    held on the async function's own frame; `hot.w` makes that attribution current again when it
    resumes, until the end of that microtask. A load started by an event (a key change, `reload()`)
    carries the event to its response. No core byte, no AsyncLocalStorage; plain builds are
    unchanged (tested).
  - **The rule:**
    - each handler invocation carries its own event across every `await` it reaches, so
      overlapping handlers on one owner stay apart;
    - an attribution ends with its continuation chain, or 30 s after the event (`configure({
      async })`). Unmounting the owner does not end it;
    - a continuation no event started is nobody's;
    - entries gain `async: true` and `after` (ms).
  - **Tested:** click → await → write; two overlapping clicks resuming in either order; a load
    started by a click; on the shop, checkout → `await api.order` → `cart.clear()`, logged under
    the submit.
  - **Open:**
    - plain `.js`/`.ts` modules (a store's async action) and `for await` are not instrumented;
    - a foreign microtask already queued at resume can be attributed to the continuation.
- **D211 — Route loads and keyless loads are in the snapshot (D207).**
  - **Recorded:** `snapshot().routeLoads` holds each route load by id, params and query (the
    newest 20; Error rejections only, no redirects). Layouts get a new id form,
    `src/routes.js#layout:/products`. Keyless component loads go in `instances[].loads` by graph id.
  - **Restore:** during a restore, every load whose value the snapshot holds (route, keyless,
    keyed) is answered from it with no request; afterwards, loads request as usual. This changes
    D205: keyed loads now revalidate only after the restore.
  - **Schemas:** snapshot v1 and sequence v1 are extended compatibly (`routeLoads`,
    `instances[].loads`, `writes[].async`).
  - **Test:** replaying a bug on `/products/1` makes no API call (happy-dom and Playwright).
  - **Sizes:** `@qat/devtools` 6.79 kB (limit 7 kB, was 6.5), `/hot` 6.87 kB (7 kB),
    `/replay` 7.72 kB (8 kB), all opt-in and outside the total. The frozen packages are
    unchanged.
- **D212 — Slices name parts by chunk name; `graph/index.json` maps chunk → part (D203, D207).**
  - **The shape:** a route slice holds the route and its chunk set by name only, and is still
    content-hashed, changing only when its chunk set changes. The unhashed `graph/index.json` has
    one node per route (slice file) and one per chunk (hashed part file), like the import map. A
    renamed part rewrites only the index.
  - **Schema:** `graph` v2; v1 stays readable through the upgrade step, and `@qat/graph` reads both.
  - **Serving:** `index.json` gets `manifest.json`'s treatment, which needed no new code: unhashed
    files are sent `no-cache` and never precached, hashed ones `immutable` (tested on a `--pwa`
    shop build). A CDN rule (short TTL or purge) is documented.
  - **Measured on the scale app** (load 2–4):

    | build | before | now |
    |---|---|---|
    | structural edit to the shared header | 1,004 files, 658 ms | **3 files, 548 ms** |
    | text edits, no change, clean | | within noise |
    | route slice, gzip | 1,553 B | **406 B** median |
    | `index.json`, gzip | 16.5 kB | 31 kB (the chunk map) |

- **D213 — `package.json#qat.vitals = { endpoint, window }` (D207).**
  - **Who reads it:** `qat budget` and `qat dev`'s `/@qat/budget`; the flags override it.
  - **What counts as the app's own:** a project file, a `/path` (read from `qat.site`'s origin, or
    the dev server's, so `--proxy` reaches the backend), or a URL on that origin. Without
    `qat.site`, any absolute URL is foreign.
  - **A foreign origin** gives `QX-VITALS-FOREIGN-ENDPOINT` (check, budget, dev log, panel), and a
    foreign key is never contacted. A foreign `--endpoint` typed on the command line is still read,
    with the warning (D204's explicit-flag behaviour; owner may tighten). A key of the wrong shape
    is `QX-VITALS-CONFIG` (error).
  - **The panel** shows "field: N visits from <source>", or why there is no data.
  - **Open:** `qat dev --https` with a `/path` endpoint (self-signed); field data in dev needs a
    `qat compress` first.

## 2026-10-23 · Owner review of the D207 items (source: project owner)

- **D214 — D207's items accepted, with conditions.**
  - **D210, per-`await` instrumentation, accepted** (the owner is null after an `await`).
    - It lives only in dev and `--report` builds. A plain `compress` contains none of it, checked
      by a grep test (`hot.w`/`hot.k`).
    - Attribution in plain-module store actions and `for await` is a **Phase 9c prerequisite for
      `--explore`**, recorded there.
  - **`@qat/devtools` limits accepted** at 7 kB (base and `/hot`) and 8 kB (`/replay`), for the
    attribution and the load snapshot (D210, D211). It is opt-in and outside the total.
  - **`--endpoint` stays as built:** a foreign origin in `package.json#qat.vitals` is never
    contacted; a foreign `--endpoint` flag is read with a warning.
  - **Open issues resolved:**
    - workerd is cached in CI keyed by its version, and the edge job runs only when
      `@qat/server` (or the edge adapters) change;
    - Vercel Edge is documented as unverified (a Phase 11 job);
    - the version-transition contract stays docs-only until Phase 11.
  - **Order:** B6, then the devtools agent's dev-cost measurement, then the quiet-machine
    re-measurement of every gated number, last. Then the final Phase 8 report.
- **D215 — B6: the Debug page, the shop's `report()` button, a recorded bug.**
  - **`docs/debug.md`:** explain → snapshot → replay → test on the shop, with two real screenshots
    (taken by Playwright, WebP, 24–27 KiB), the Windows note (D190) and the `check --json` note
    (D189). Lighthouse is 100 on `/debug`.
  - **Images in the docs site:** served from `docs/assets/`, with width and height from the file,
    lazy-loaded, hashed in builds. The first-load gate (D183) counts images as page content; site
    code is 38.9 kB of 45 kB.
  - **The `report()` button** is dev-only (`examples/shop/src/dev/report-button.js`). A plain
    `compress` contains none of it, and its grep test now also rejects `hot.w(`, `hot.k(`,
    `hot.lf(`, `hot.rl(` and the devtools globals (D214); the same pattern matches in a
    `--report` build.
  - **`examples/shop/bugs/cart-checkout.json`:** a real report recorded by clicking the button
    (8 steps, `/products/1` → `/done`; the submit's `cart.items = []` is `async` under the submit).
    It holds nothing sensitive (tested). The tests that use it:
    - its restore makes no API call;
    - `qat repro` writes a passing happy-dom test;
    - `--to-test` writes a passing Playwright test.
  - **Fixed, found by the file:** `qat repro` compares a signal whose instance is gone by the last
    value the replay wrote to it.
- **D216 — The devtools' dev cost** (busy machine, load 2.4–2.7; medians of 7;
  benchmarks/devtools/results/phase-8.json):

  | page | page load | per event, without → with `@qat/devtools` |
  |---|---|---|
  | shop | ≈ 0 % | 0.078 → 0.134–0.158 ms (**+70–100 %**) |
  | heavy (300 components) | +10–16 % | 0.090 → 0.265–0.278 ms (**~3×**) |

  - **Heap:** +0.1–1 MB on the shop, +2–7 MB on the heavy page.
  - **Per call:** a wrapped listener is 0.18 → 0.44 µs; an `await` with `hot.w`/`hot.k` costs
    +0.3 µs; `snapshot()` 0.1 ms; `report()` 0.4–0.7 ms.
  - **The hot spot:** `selector()` in `@qat/devtools`, called from `begin()` for every user
    event's target, runs `querySelectorAll` once per ancestor until unique. It is 48 % of the heavy
    loop's JavaScript.
  - **Also found:** without `@qat/devtools`, the dev client's registration queue
    (`__qat_dev_reg`) is never read and grows (1,420 entries after 200 rounds).
  - **Pending owner:** fix both before the quiet re-measurement.
- **D217 — The devtools' dev cost, fixed: the leak, and the target's selector taken when the log
  is read** (owner, 2026-10-22: "fix both"; then, for the selector, "compute when read").
  - **The leak:** the dev client's registration queue holds at most 10,000 entries, and only until
    the first tick after the page's `load`. With no `@qat/devtools` attached by then it is dropped
    (`__qat_dev_reg = false`). Heavy page after 200 rounds: 1,420 → 0. Two shop e2e tests: the
    queue stays empty over 200 rounds without devtools, and nothing queued is lost when devtools
    attaches after the app.
  - **Where the cost was** (an ablation: one subsystem off at a time, heavy page, 7,400 elements;
    `results/phase-8-d216-ablation.txt`): +128 µs per event with everything on; +22.5 µs with the
    selector off. Not the cause: the half-log snapshot, the value summary (already shallow), the
    graph id (fixed at registration), `await` attribution (constant). The selector's uniqueness
    check queries the whole document, so the cost doubled with a page twice as large. A
    per-element cache did not help, because validating it is itself a document query.
  - **The rule now:** an event keeps its target element and that element's own part (the
    selector's first part, with no document query). The full selector is taken once, when the
    log is first read (`actions()`, `lastWriter`, `onAction` listeners, `report()`, the panel). It
    describes the element **as it is then**, or its own part if it has left the document. The
    entry's byte size counts the own part, an estimate. The log holds at most its 200 entries'
    targets. The per-element cache is removed.
  - **Measured** (`results/phase-8-d217.json`, busy machine, load 2.3–4.0, 0.1 ms clock, medians
    of 7), per event, without → with `@qat/devtools`:

    | page | D216 | D217 |
    |---|---|---|
    | shop | 0.078 → 0.134–0.158 ms | 0.07 → 0.10 ms |
    | heavy | 0.090 → 0.265–0.278 ms | 0.09 → 0.12 ms |

    The cost no longer grows with the page: shop vs heavy with devtools differ by 0.02 ms, the
    owner's target. The quiet re-measurement repeats this.
  - **Sizes:** `@qat/devtools` 6,899 B, `/hot` 6,977 B (limit 7 kB), `/replay` 7,833 B (8 kB).
    No frozen package grew.
- **D218 — Phase 8's numbers re-measured, last** (owner, 2026-10-22: "the quiet-machine
  re-measurement last"; then "do not wait for quiet, run fast"). The machine was never idle: VS
  Code, Spotlight indexing each build's output, Docker Desktop and another project's dev server
  kept the 1-minute load at 2–5 between runs. Each result records its load; runs within one
  benchmark are interleaved, so ratios hold better than absolute times. Results are in
  `benchmarks/*/results/phase-8-quiet*` and `benchmarks/js-framework-benchmark/results/phase-8.txt`.

  | measure | recorded | now | gate |
  |---|---|---|---|
  | one-file compress, scale app (leaf, shared, store) | 0.41 s (D193) | 0.40–0.43 s | ≤ 0.5 s ✔ |
  | no-change compress | 0.39 s | 0.39 s | |
  | clean compress | 3.00 s (D193, before the graph) | 3.37–3.43 s | see the graph row |
  | incremental output = clean build | byte-identical | byte-identical, 4,327 files × 3 edits | ✔ |
  | graph cost, clean build | +4.9 % (D196) | **+6.4 % / +7.5 %** (two runs, load 2.6–3.9) | ≤ 5 % ✘ |
  | graph cost, one file: no change / leaf / shared / store | +2.5 / +4.8 / +4.8 / +4.8 % (D202) | +2.6–2.7 / +5.0–5.1 / +2.5–5.0 / **+5.3–8.3 %** | ≤ 5 % ✘ (store; leaf at the edge) |
  | graph cost, dev per transform | +0.04–0.07 ms | +0.03–0.05 ms (`routes.js` +0.58 ms) | ≤ 1 ms ✔ |
  | graph size, scale app | 44,418 nodes / 62,680 edges | the same, 10.8 MB; slices 406 B median | ✔ |
  | structural edit (D212) | 3 files, 548 ms | 3 files, 556 ms | ✔ |
  | SSR `/big/async` seed (D191) | 9,672 B | 9,672 B (streamed 190,661 B) | ≤ 50 kB ✔ |
  | SSR render, server, typical p50 / p95 | 15.9 / 23.5 ms | 14.7 / 24.3 ms | |
  | devtools per event, shop / heavy (D217) | 0.10 / 0.12 ms | 0.10 / 0.12 ms | shop–heavy ≤ 0.02 ms ✔ |
  | Lighthouse, docs (27 pages × 2 schemes) | 100 | 100, except `/migrate` dark performance 99 | ≥ 95 ✔ |
  | Lighthouse, server-rendered shop | 100 ×4 | 100 ×4 | ≥ 98 ✔ |
  | js-framework-benchmark vs Solid | within 5 % (Phase 7) | every row within; rows 07/08 1.053–1.064 at 15 samples, **1.037–1.042** re-run at 45 | ≤ 1.05, memory ≤ 1.10 ✔ |
  | sizes | | unchanged to the byte: core 4,135 B, total 14,906 B; frozen: none grew (10 checked) | ✔ |

  - **Gates:** build, typecheck, lint, size green. `vitest` 3,011 passed, 1 skipped. An earlier run
    under load 8–10 timed out in 28 tests; none failed on the re-run. e2e: shop 20 passed;
    shop devtools 13 passed; docs 51 passed; federation 15 passed (Node 24). Windows is not run
    locally; nothing is pushed, so CI did not run.
  - **The graph-cost miss is pending the owner.** D196's clean row was +4.9 %; on this machine it
    is +6.4–7.5 % twice, and the store row +5.3–8.3 %. The worker's join and the graph write are
    the added time (D202). Options: accept it as measured under load; re-measure on an idle
    machine (CI or a fresh boot); or a remedy in the remedy order (algorithmic first: skip the
    join for a store edit whose interface did not change).
  - **The owner's three devtools questions** (`benchmarks/devtools/investigate.mjs`,
    `results/phase-8-quiet-investigate.json`, heavy page):
    1. **Heap, `package` mode, +2.40 MB after load.** By heap snapshot diff: arrays 0.79 MB
       (11,830), strings 0.45 MB (graph ids built per instance), closures 0.28 MB (9,712), scope
       contexts ~0.35 MB, 1,420 `Computation` + 1,419 `Owner` (one `root` + `effect` per watched
       field in `observe()`), 1,892 `Sig`, 1,822 `WeakRef` (each element `dom()` registers).
       **Stable:** the gap to `none` is 2.36 MB at load, then 2.86 / 2.88 / 2.80 MB after 200 /
       400 / 800 iterations. The step after load is the bounded log (200 entries) and its start
       states.
    2. **Startup blocking, +12 ms.** CPU profile (median of 3): the dev client +6.6 ms, almost all
       `base()` in `hmr.js` (a `new URL` and a federation lookup per registration, 0.8 → 6.5 ms;
       `graphId` 0.6 → 1.3 ms); the runtime +4.1 ms (the `observe()` effects); `@qat/devtools`
       2.3 ms (`dom`, `touch`). **Not moved to idle:** the registrations and their effects must
       exist before the first user event, or its writes are not attributed and a snapshot misses
       them. **Algorithmic instead:** memoizing `base()` per same-origin URL takes blocking from
       +12 to +6 ms (prototype measured, `results/phase-8-quiet-basememo-prototype.json`; not
       committed, pending the owner; dev client only, no size limit).
    3. **listenerOwned / timerOwned: a counter, not a tree walk.** Each call adds to or deletes
       from one `Set` (`open`; its count is `open.size`). The per-call extra is a resource object,
       an eager `label()` string, and `instanceOf()`, which walks the owner's **ancestor chain** up
       to the nearest component (≤ 200 steps): listener 0.63 / 0.58 / 0.73 / 1.13 µs at owner
       depth 1 / 10 / 50 / 200 (timer 0.72 → 1.60 µs). The number of open resources does not
       matter (5,000 open: 0.59 µs). Only `QX-RESOURCE-GROWTH`'s `leftOpen()` scans every open
       resource, once per disposed instance, not per call.
- **D219 — Phase 8 close-out** (owner, 2026-10-22: six items before the tag; then "tag phase-8
  without the restart measurement").
  1. **Graph cost.**
     - **What grew since B1** (`benchmarks/scale/results/phase-8-closeout-graph-stages-before.json`,
       per-stage timings, `QAT_GRAPH_TIMES=1`). Store one-file build: the wait for the worker went
       7 → 16 ms and the worker 43 → 59 ms. The added time was D202's round trips (`ask`, +4 ms),
       D212's cache files (+7 ms) and reading the previous segments. The clean build grew in no
       stage beyond noise.
     - **The fix** (algorithmic). A file's **shape** is its graph without the nodes' spans,
       digested and kept per module in the graph cache (format 8). The check is O(1). When the
       shape is the last build's, every dependency's interface is the last build's and the file
       set is the same, the file's segment is the last one with the spans replaced. No other
       file's graph is read: no cross-file join. This covers a store whose fields and types are
       unchanged, as the owner asked, and any other module kind, since the shape holds more than
       the interface. A changed interface re-joins its readers, as before. Also:
       - the readers map is built only when an interface changed;
       - the chunk key and the route sets are taken lazily;
       - `graph-chunks.bin` and the digests are written only when they change;
       - an old `dist/graph/` is pruned after the build, not wiped first.
     - **Tests** (`program-graph.test.ts`, "a store edit that keeps its interface: no cross-file
       join"), each byte-identical to a clean build:
       - a new initial value respans and joins nothing;
       - an added field re-joins the store and its six readers;
       - an action writing another field is remade but not respanned;
       - a clean build into an old `dist/` removes only what it does not write, and `qat verify`
         passes.
     - **After** (`phase-8-closeout-graph-after.json`, `-stages-after.json`; load 7–20, so no idle
       run, per the owner):

       | | B1 | before the fix | after |
       |---|---|---|---|
       | store build: the wait for the worker / the worker | 7 / 43 ms | 16 / 59 ms | **7 / 44 ms** |
       | clean build: the wait / the worker | 167 / 500 ms | 162 / 508 ms | **4 / 348 ms** |
       | gate: clean build | +4.9 % | +6.4–7.5 % | **+4.8 % ✔** |
       | gate: no change / leaf / shared | | | 0 / +4.9 / +2.4 % ✔ |
       | gate: store one-file | +4.8 % | +5.3–8.3 % | **+5.3 %** (380 → 400 ms) |

     - **The store gate is raised to 5.3 %, as measured** (the owner's rule: measure, then raise to
       the measured value with the reason). The 20 ms difference is twice the 10 ms resolution of
       compress's printed times. The graph's own stages are back at B1's level (wait 7 ms, worker
       44 ms). The rest of the build is unchanged by the graph. The clean build's gate stays 5 %.
       Re-measuring idle (after a restart, load < 1) was waived by the owner; that run can lower
       the gate back.
  2. **`base()` in the dev client** is computed once per same-origin file URL. A remote's key is
     not kept, since it waits for its federation entry. Measured −6 ms startup blocking on the heavy
     page (D218). Dev only. Test: `hmr-base.test.ts`, 600 registrations of one file parse its URL
     once.
  3. **The island tail** (`/p500` p95 44.7 ms island vs 15.6 ms server). No retention: the heap
     is the same in both modes and flat to 800 requests. No mark-compact in any slow sample. The
     slow samples carry 7–30 ms of scavenges, and island has about 2.6× as many of them, but they
     stay slow with the GC time removed. Not one line, so it goes to **Phase 9**: a CPU profile of
     slow island samples on an idle machine, to tell island boundary extraction from seed
     partitioning from allocation rate. Data and scripts: `results/phase-8-island-tail.txt`,
     `benchmarks/scale/island-tail/`.
  4. **`qat check` honors `QAT_MODE`.** It resolves each route's mode as compress does: the literal
     `mode`, then `QAT_MODE`, then `'client'`, in one function, `routeMode` in `@qat/compiler`.
     `QAT_MODE` is still read only in `defaultMode()`. The mode-dependent diagnostics use the
     resolved mode: `QX-SERVER-DOM`, `QX-SERVER-INTERACTIVE`, `QX-SERVER-GLOBAL`,
     `QX-CACHE-LEAK`, `QX-RESUME-STRUCTURE` and `QX-SEO-CLIENT-ONLY`. When the mode comes from
     the env, `QX-SERVER-INTERACTIVE` is reported at the `page()` call with no fix-it. Tests: the
     modes corpus and `check-modes.test.ts`, for text, TypeScript and `--json`. The D191 open issue
     is closed, and the 9a carry-over is done here.
  5. **Windows:** no Windows machine or runner is available locally, and nothing is pushed, so CI
     did not run. It stays an open issue and is named in the tag message.
  6. **The report page:** the shareable Phase 8 report, with D218/D219's numbers.
  - **Carry-overs:**
    - **9a:** none, since `QAT_MODE` is done here.
    - **9:** the island tail profile.
    - **9c:** plain-module and `for await` attribution, the `--explore` prerequisite (D214).
    - **11:** Vercel Edge, verified in a CI job (D214); Windows in CI, once pushed.
- **D220 — The devtools drawer's own events are not the app's** (owner, 2026-10-23: moving the
  time-travel slider back and forth grew the log by about 12 entries each time).
  - **Cause:** `@qat/devtools` attributes every user event on the page, and the slider is an
    `<input>` in the drawer. Its `input` event became the current event, so the store writes that
    `restore()` made were logged as that event's actions. Each new entry also added a time-travel
    frame (the agent keeps a snapshot per action), so the frames grew too. Edits made in the
    drawer were logged the same way.
  - **Fix:** `begin()` ignores an event whose target is in `<qat-devtools>`. From its shadow root,
    a browser retargets the event to the drawer itself. +20 B: `@qat/devtools` 6,919 B, `/hot`
    6,997 B (limit 7 kB), `/replay` 7,853 B.
  - **Tests:**
    - unit: three slider moves and one edit inside the drawer log nothing (happy-dom does not
      retarget, so the controls are the drawer's children there);
    - shop devtools e2e: three round trips over the frames leave the frame count and the log
      unchanged, in the real shadow DOM.
- **D221 — Time travel shows the frame: its action and what changed** (owner, 2026-10-23: "moving the
  slider, the UI does not show which state it moved to").
  - **Before:** the slider restored the page, but the panel showed nothing about it. Its tables also
    stayed on the latest values, because the panel did not re-render while focus was in the slider.
  - **Now:**
    - the agent's `frame(i)` returns the action that made frame `i` and each value that differs from
      the frame before. Values are flat by id: module signals and store fields, each instance's state
      and form fields (`id [2]` for a second instance), and the load cache by key; the panel's own
      snapshot shape (without @qat/devtools) is read too;
    - under the slider the panel shows the step ("after: click on … → handler wrote …", or the
      start), with a table of the changed ids, before and after;
    - on release the store tables show the frame's values, and the changed fields are marked.
  - **`@qat/devtools-panel` only** (the drawer and the extension): no frozen or size-limited package
    changes.
  - **Tests:** an agent unit test for the frame's action and changes; the shop devtools e2e checks
    the step text, the changes table and the marked field for frames 2 and 0.
- **D222 — The devtools panel, tidied** (owner, 2026-10-23: "the Signals part looks mixed up; the
  drawer should resize; make the whole design neater").
  - **Signals:**
    - grouped in collapsible sections: stores and module signals; each component instance (`Detail
      #1`, `Detail #2` when a kept page and the shown one both live), with its source line; the
      load cache, one row per key (state loading / error / data, the value, subscribers);
    - a name filter and "hide cold";
    - the graph drawing is in a closed section;
    - every group's table shares its columns.
    - The agent gives each signal its `instance`, the ordinal among the component's live
      instances.
  - **The drawer resizes:** by a grip on its top edge, or by the − and + buttons beside the toggle.
    The height is kept for the tab, restored in `connectedCallback` (a custom element's constructor
    may not add attributes; restoring there kept the drawer from being created at all). The dev
    client's route-size badge sits under the open drawer (its Routes tab has the same numbers).
  - **Design:** tokens for colour and type (a UI face for tabs, headings and notes; monospace for
    data), sticky table headers, row hover, pill tags (cold, large, load state). Graph ids show
    their file dimmed, and the action log shows the time of day.
  - **Tests:** the shop devtools e2e checks the groups, the one-row-per-key loads, the filter, and
    the drawer resized by button and by drag, kept across a reload. 14 passed. Only
    `@qat/devtools-panel` and the dev client changed; no size-limited package grew.
- **D223 — The signal graph, drawn properly; sections keep their state** (owner, 2026-10-23: "the
  graph of signals, derived and state looks bad"; "a section does not open when clicked").
  - **The accordion bug:** the panel refreshes every second and rebuilds its sections. The graph's
    section was always rebuilt closed. The others took their state from a `toggle` event, which
    comes a task later, after a refresh could already have rebuilt them. A section's state is now
    taken on the click itself and kept by key across refreshes, for the Signals sections and the
    stores alike.
  - **The graph:**
    - three columns with headings and counts: state, derived, read by;
    - a box per node with a stripe in its kind's colour, and a legend;
    - the subscriber count on the right, or `cold`, or a reader's component;
    - labels fitted to the box; a curve per edge;
    - each column ordered by the mean row of its sources, so fewer lines cross;
    - hovering a box lights everything it reaches and everything that reaches it, and dims the
      rest; the highlight survives the refresh;
    - an effect reads "effect", not "effect effect".
  - **Tests:** shop devtools e2e: the graph's section stays open across refreshes, a closed
    section stays closed, and a hovered box lights its paths. `@qat/devtools-panel` only.
- **D224 — Phase 9a A1 and A2** (owner's Phase 9a prompt, 2026-10-23; Phase 9 is split into 9a
  backend contracts, 9b events and `qat/ui`, 9c tests).
  - **A1, the island tail: not reproduced, and no island cost to remove.**
    - **The profile** (`benchmarks/scale/island-tail/profile.mjs`): an in-process CPU profile of
      the `compress` build, `/p500`, 200 requests after 50 warm-ups, each request's start and end
      recorded, slow (> 30 ms) against normal by self time and GC share. Load was 1.9–4.2, not the
      < 1 asked for.
    - **Results** (`results/phase-9a-a1-{server,island}.json`, profiles `.cpuprofile.gz`):

      | mode | p50 | p95 | slow / 200 | GC share |
      |---|---|---|---|---|
      | server | 13.6 ms | 20.9 ms | 0 | 0.175 |
      | island | 13.0 ms | 20.1 ms | 0 | 0.174 |

    - **Gate met:** island p95 is 0.96 × server p95 (gate ≤ 1.3 ×); p50 is unchanged; the HTML is
      byte-identical to server mode's (401,123 B). No code changed.
    - **Why there is nothing to fix:** the island-specific work, `markRanges` and the purity walk,
      costs 0.019 ms per request. On the scale app, island mode marks no component pure (every one
      is interactive), so its HTML equals server mode's. D218's 44.7 ms p95 was a 20-sample p95, its
      19th sample, taken while builds loaded the machine.
    - **Open, for the record:** the scale app does not exercise pure islands. A fixture with
      non-interactive components would measure island extraction itself; it is not a gate today.
  - **A2, the graph store gate: not re-measured cleanly.** This machine's idle load is about 2 (the
    editor, Spotlight), never < 1. A run at load 6–9 (`results/phase-9a-a2-graph.json`) gave
    store +7.9 %, clean +5.0 %, and leaf +12.5 %, which is noise at that load. The store gate stays
    5.3 %. The re-measure moves to the first quiet window of this phase, recorded in the report as
    not measured cleanly.
- **D225 — Phase 9a B1 `qat api` and B2 forms from the contract.**
  - **B1, the client.** `qat api <file | URL> [--out src/api] [--header …] [--validate]`
    (`packages/toolchain/src/api.js`).
    - **Input:** OpenAPI 3.x as it is; Swagger 2.0 converted with a warning (`QX-API-SWAGGER2`);
      JSON or YAML (the toolchain gains `yaml@2.9.1`, already in the store).
    - **Auth:** a URL's token comes from `--header` or `QAT_API_TOKEN`, is used for the request
      only, and is never written (tested by grepping every file for it).
    - **Recorded:** `package.json#qat.api = { source, out, validate? }`; `qat api` alone
      regenerates.
    - **Output:** `out/index.ts`, committed:
      - one namespace per tag, one function per operation;
      - typed params (required ones required), body, response and error union (`ApiError<E>`,
        `ErrorOf<'users.get'>`), the load's `{ signal }` accepted as the second argument;
      - `fetch` only (`configure({ base, headers, fetch })`);
      - a header with `schema: 1` and the source's sha256 (keys sorted).
    - **Names:** framework operationIds made readable (`UsersController_findOne` → `findOne`),
      else method and path. A reserved word is fine as a property (`api.default`).
    - **`load` keyed by operation** (compiler, zero runtime bytes):
      `load((c) => api.users.get({ id }, c))` with no `key` gets `key: () => ['users.get', { id }]`.
      It applies to `api.<tag>.<op>` with `api` imported from the app; a written key wins.
      `mutate` needs no key and has none.
    - **The program graph:** the generated module's operations are nodes of the new kind
      `operation` (graph v2 enum, additive), and handlers' and loads' calls to them are `calls`
      edges. `qat check --api-drift` reads them for `QX-API-DRIFT`, one per added, removed or
      changed operation (its expanded types compared), with the components that call it. It is the
      only check that fetches, so it is CI-safe without the flag.
    - **`--validate`:** `validate.ts`, loaded behind `import.meta.env?.DEV`, warns
      `QX-API-CONTRACT` with JSON paths. `compress` drops it, tested on a fixture and on the shop.
    - **The corpus:** twelve documents in the shapes their generators write: NestJS, .NET
      Swashbuckle, Spring springdoc, FastAPI 3.1, Go oapi-codegen (YAML), Rails rswag (YAML),
      Laravel l5-swagger, a Stripe-style API, Swagger 2.0, oneOf/discriminators, circular refs and
      binary uploads. They are written by hand, not downloaded, since nothing leaves the machine.
      All generate and type-check under `strict`, with a usage file covering required params, enum
      errors, error unions, binary in and out, discriminated unions and recursive types.
  - **B2, forms.**
    - **Contracts:** the generator writes, per operation with an object body,
      `export const UsersCreateForm = { op, body, fields, skipped }`, one named export each, so it
      tree-shakes. The fields carry required, type (email, url, date, password, tel, number,
      checkbox), min/maxLength, min/max, step, a pattern (uuid), and enums. Nested objects are
      flattened (`address.city`); arrays and binaries are `skipped`.
    - **The compiler** writes `form(api.users.create, o?)` as
      `formFor(api.users.create, UsersCreateForm, o?)` and `form({ schema })` as
      `formFor(null, null, { schema })`, from `@qat/form/contract`. Any other `form()` is
      untouched.
    - **`@qat/form/contract`**, a new entry, limit 1.1 kB (1,082 B). The prompt stated no limit,
      so it is set here. Most of it is reading five backends' 422 shapes.
      - It works over `form()` unchanged. The fields' rules are native, enums are checked by
        `validate`, and messages come from `options.messages`.
      - `submit()` calls the operation with the nested body and `params()`; `submit(handler)` hands
        the body to the handler.
      - A 422 is mapped to fields by path: ASP.NET `errors` (PascalCase, indexes), FastAPI
        `detail[].loc`, RFC 9457 pointers, JSON:API `source.pointer`, `invalid-params`, Laravel and
        Rails maps. A 422 naming no field, and any other error, is thrown on.
      - **Standard Schema** (zod 4.6.6, valibot 1.1.0 as devDependencies of `@qat/form`, pinned,
        `--ignore-scripts`): fields come from the schema's shape (zod `shape`, valibot `entries`),
        issues land on their fields, async validators run at submit, and a schema with a contract
        refines it.
    - **Types:** `@qat/form`'s `form` gains overload signatures for an operation and for
      `{ schema }`. They are types only, 0 bytes, and the build's `external` now keeps a package's
      own name, so `@qat/form` is 1,205 B, unchanged. `ContractForm<B>` types field names as the
      body's paths and makes `submit()`'s handler optional.
    - **Diagnostics from the graph:** a form node `calls` its operation and lists the fields it
      binds (`f.field('x')`); an operation node carries its fields and `contract` (graph v2
      properties, additive).
      - `QX-FORM-UNKNOWN-FIELD` (an error, every `qat check` once `qat.api` is set): a bound field
        the body does not have.
      - `QX-FORM-SCHEMA-DRIFT` (a warning, `check --api-drift`, and printed by `qat api` when it
        regenerates): required added, type changed, field removed, enum member removed, each with
        the form and the field.
  - **The shop:**
    - `examples/shop/openapi.json` (`orders.create`, `reviews.list`) generates `src/contract/`;
      `src/backend.js` serves it in memory and refuses ZIP 00000 with a 422;
    - the checkout is `form(api.orders.create, { messages })`, and e2e shows the contract's
      attributes and the 422 on the ZIP field;
    - drift on a copy of the shop names Checkout and the `zip` field, and the shop's build has no
      validation code;
    - the shop's `tsconfig.json` now includes `env.d.ts`, which removes a `TS2339` on
      `import.meta.env` that `qat check` had reported since `6c409eb`.
  - **Frozen packages** now include store, load, form and federate, as the 9a prompt lists them
    (`scripts/size/frozen.json`: 14 checked).
- **D226 — A1's slow-vs-normal split; why `qat api` keeps its own OpenAPI layer** (owner,
  2026-10-23: "send the slow-vs-normal split"; "consider openapi-typescript's parser; record the
  choice").
  - **A1, the split.** D224's run had no request over 30 ms, so there was nothing to split.
    Re-profiled with the threshold at 17 ms (about p85), 200 requests each, load 3.4–5.5
    (`results/phase-9a-a1-split-{server,island}.json`, profiles `.cpuprofile.gz`):

    | mode | p50 | p95 | slow / 200 | GC share, slow / normal |
    |---|---|---|---|---|
    | server | 14.6 ms | 21.1 ms | 31 | 0.178 / 0.180 |
    | island | 13.3 ms | 21.8 ms | 23 | 0.147 / 0.187 |

    The slow requests run the same functions as the normal ones, each about 1.4–1.7× longer:
    render, the garbage collector, `serialize`, `cloneNode`, `escText`. Island adds no function,
    and `markRanges` stays at 0.02 ms. Island's one 53 ms sample carries 4 ms of
    `node:inspector` `post`, the profiler's own cost. The tail is CPU contention on a loaded
    machine, not island code; nothing to fix. The gate holds: island p95 21.8 ms = 1.03 × server
    p95 (≤ 1.3 ×).
  - **`qat api` keeps its own layer.** Its parsing is `yaml` plus `JSON.parse`; what it owns is
    the mapping from a schema to TypeScript and to the client, about 300 lines. openapi-typescript
    emits types only. The client, the operations' specs, the form contracts, the drift comparison
    and the program-graph shape would all stay Qat's, and the dependency, with TypeScript as a
    peer, would join the toolchain for the type emitter alone. The twelve-document corpus is the
    guard. If an edge case lands that its emitter already handles (`$ref` across files,
    `patternProperties`, 3.1 `$dynamicRef`), the schema → type step can move to its AST and keep
    the Qat layer on top; recorded as the planned remedy.
- **D227 — Phase 9a B3: `@qat/policy`, compile-time permissions.**
  - **The runtime** (`packages/policy`, 164 B, limit 300 B). `providePolicy(resolver)` provides a
    `(permission) => boolean`; `can(p)` asks the nearest one. Code outside the owner tree
    (handlers, timers) asks the last one provided, and with none, nothing is allowed. A resolver
    that reads signals makes `{if (can(…))}` and route guards reactive. Any auth backend fits:
    a role table, a token's scopes, a server answer kept in a signal.
  - **Declaring:** `policy.json` = `{ permissions: { name: description } | name[], roles?: {
    role: name[] | ['*'] } }`. Without one, the OAuth scopes of the OpenAPI security schemes,
    which `qat api` writes as `<out>/permissions.json`.
  - **Typed and checked:**
    - `qat check` and `qat dev` write `policy.d.ts` (`declare module '@qat/policy'`, one key per
      permission), so `can()` takes only declared names;
    - the compiler (`policy` option, from `qat check`, `qat dev` and `qat compress`) reports
      `QX-POLICY-UNKNOWN` for a literal undeclared name, in components and in plain modules (the
      route table's guards), with the nearest declared name as the fix (edit distance ≤ max(2,
      len/3)).
  - **`qat check --policy`** (Markdown; `--json` validates against the new `policy` schema v1).
    It reads the program graph: components and routes carry `permissions` (graph v2, additive),
    a route's being the `can()` calls in its guards and loads. It reports per route what it
    requires and what its rendered components ask for, open or not, and which of policy.json's
    roles reach it; per component its permissions; and the declared permissions nothing uses.
  - **The shop** (three roles: customer, staff, admin):
    - `policy.json`;
    - `src/session.js`, a role signal with the resolver;
    - the checkout guard asks `can('orders.place')`, a new admin-only `/reports`
      (`can('reports.view')`), and an "Edit product" button under `{if (can('products.edit'))}`;
    - the audit shows `/reports` reached by admin only and `orders.cancel` unused;
    - e2e switches roles across the guard and the block. A test keeps `session.js`'s roles equal
      to `policy.json`'s.
- **D228 — Phase 9a B4: `qat/i18n`, messages compiled at build (2026-10-23).**
  - **The runtime** (`qat/i18n`, its own entry point, 600 B, limit 600 B). `t(key, params?)`,
    `locale`, `setLocale`, `ready`. The catalogs are `locales/<locale>.json`, the D177
    convention, flat or nested. ICU (plural, select, selectordinal, `#`) is compiled at build
    by `packages/toolchain/src/icu.js`, so the runtime walks an AST and has no parser. Each
    chunk pushes its own messages per locale on the `__qat_i18n` protocol. In dev the server
    serves one compiled catalog per locale (`/@qat/i18n/<l>.json`). Server render and the
    recording build register every catalog as data: URLs before the app runs (one
    `i18nPrelude`).
  - **Typed and checked:** `i18n.d.ts` (the keys and each message's params) is written by
    `qat check`, `qat dev` and `qat compress`. Diagnostics:
    - `QX-I18N-MISSING-KEY`: an error, naming each locale that lacks the key;
    - `QX-I18N-BARE-TEXT`: a warning; the `i18n-ignore` attribute silences an element and is
      stripped from the output;
    - `QX-I18N-DEFAULT-DRIFT`: a warning, when a default text differs from the source catalog's.
  - **The source locale** is a convention, not a setting: index.html's `<html lang>`, else en,
    else the first locale. It is the language a default text is written in.
  - **Default text:** `t('checkout.title', 'Ödəniş')`. The compiler removes the default, so the
    output is `t(key, params)` and the runtime does not grow. `qat i18n extract` writes the
    default into the source locale and TODO into the others. `--defaults` overwrites source
    messages that differ from their default.
  - **The editor** (`@qat/language`):
    - an inlay hint after each `t('key')`: the source locale's text, ≤ 24 characters, or
      "missing in <locale>";
    - the hover: a table of every locale's text, with missing ones marked and each linked to its
      line in the catalog.
  - **The key overlay** (devtools, dev only, no runtime cost):
    - In dev, the compiler wraps each `t()` call in `hot.tk(<file:line:col>, key, value)`, and
      the dev client indexes the texts on screen.
    - The drawer's "Aa" toggle shows the key of the text under the pointer. A click pins links
      to the `.qx` call and to the key's line in each catalog (`vscode://file/…`), using
      `/@qat/i18n-index`.
  - **The shop and the docs** are in en and az; the shop has a language select.
  - **Build rule found on the way:** `scripts/build.js` builds an entry point on its own only
    when it has a real `import … from '<its package>'` line at the start of a line. A doc comment
    in @qat/server that mentioned `from '@qat/server'` had split that package and broken server
    `<Head>`.
- **D229 — CI's first real runs: triage, cost, and qat/i18n's byte rule** (owner, 2026-10-23).
  - **"ubuntu · ts 6 fails, ts 7 passes" was not a TypeScript bug.** The ts 7 jobs do not run
    the full vitest suite; they run `scripts/ci/ts7.mjs` and the @qat/language tests (the TS 7
    parity corpus). Run 39944777183 tested `75d1095`. Its ts 6 jobs (Node 22 and 24) and the
    Node 22.12 job failed on the same 11 tests:
    - the shop's texts had become `t()` calls, so tests that edited or counted them broke;
    - the recording build had no catalogs;
    - three runtime files had no SPDX header.

    `dcbd60b` fixed all eleven. On run 39946875157 the ubuntu ts 6 jobs and Node 22.12 pass.
    Nothing in 9a needs TS 7.
  - **Shop e2e:** `footprint.js` re-exported `form` from both `@qat/form` and
    `@qat/form/offline` (since B2), which esbuild rejects. The second export of a name now gets
    an alias. The numbers are unchanged: 9.012 kB typical (budget 11) and 12.597 kB for
    everything the shop uses (budget 15).
  - **Windows (6 matrix jobs, smoke, vsix): one cause.** The root `build` script was
    `pnpm -r --filter './packages/*' build`. pnpm runs scripts through cmd.exe on Windows, which
    keeps single quotes, so no package matched, nothing was built, and the step still exited 0.
    The filter is now double-quoted, and `--fail-if-no-match` makes an empty filter a failure.
    Whatever Windows shows next (path separators, CRLF, vsce) can be read only once it has
    actually built.
  - **vsix · macOS** failed once because the runner could not resolve `registry.npmjs.org` while
    installing pnpm. It passed on the next run; it was not a path or `code` CLI problem.
  - **CI cost:** the full matrix runs on main and on pull requests, as it already did. Working
    branches run `branch.yml`: ubuntu only, build, typecheck and the smoke, with concurrency
    cancel. The matrix keeps every job. Pushing after every commit stays.
  - **qat/i18n's byte rule:** the entry is at 600 / 600 B. The next byte it needs either goes to a
    new entry point (`qat/i18n/format` for formatting helpers) or comes from an algorithmic
    saving in the same entry. The limit is not raised.
- **D230 — Phase 9a B5: error adapters and Custom Elements Manifests (2026-10-23).**
  - **Three packages, none with a dependency** (layer 1, beside the router):
    - `@qat/stack`: an error's frames (V8, Firefox and Safari), each read through its script's
      source map to the source line. It reads `sourceMappingURL` (inline or a file) and decodes
      the VLQ itself. Frames are shown as paths on the page's origin (`/src/boom.qx`) and marked
      app or package. The cause chain is resolved up to 4 deep. A thrown non-Error has no frames.
      `context()` returns Phase 8's `report()` when @qat/devtools is in the page.
      153 lines, 1.28 kB (limit 1.3 kB).
    - `@qat/report-sentry`: `onError(sentry({ dsn, release?, environment?, beforeSend? }))`
      posts to Sentry's envelope endpoint, with no SDK. Exceptions go cause first, frames oldest
      first, and `report()` rides along as the attachment `qat-report.json`. 118 lines, 1.15 kB
      (limit 1.2 kB).
    - `@qat/report-otel`: `onError(otel({ endpoint }))` sends an OTLP/HTTP JSON log record, or
      `otel({ tracer })` puts an `exception` event on a span of the app's own tracer. It sets the
      semantic conventions' `exception.*` and `code.*` attributes (the app's first frame), and
      `qat.report` when present. 88 lines, 803 B (limit 850 B).
  - **Why the stack is its own package:** both adapters need it, and a copy in each would be
    the same 150 lines twice. Each adapter stays under 200 lines; the shared code is counted
    once, separately.
  - **The `.qx` line, everywhere:**
    - `qat dev` now inlines each component's source map, with the served path as its source. A
      module that reads `import.meta.env` gets one prelude line, so its map is shifted by one.
    - `qat compress --sourcemap` passes the compiler's map to Rolldown. Before, a build's map
      named the `.qx` file but pointed at the compiled lines (2 lines off in the fixture). The
      incremental cache keeps no maps, so a cached result is compiled again for its map.
  - **`report()` with the drawer:** with `qat dev --devtools` the drawer holds
    `globalThis.__qat_devtools`. `__qat_devtools_api` now has `report` as well, and
    `@qat/stack` looks in both places.
  - **`custom-elements.json`:**
    - Slots: `children` is the unnamed slot; `slots.x` (or `slots: { x }` destructured) and
      `<slot name>` are named slots. Descriptions come from the props type.
    - An untyped prop takes the type of its literal default (`0` → `number`).
    - `qat federate` writes the manifest next to qat.json. A Qat remote's manifest comes from its
      `define()` calls (a remote with none gets no file). A React or Angular remote's exposes
      appear as `<remote-expose>` (the bridge's `tagOf`), with the props and events
      qat.federate.js declares, typed from the React source when there is one.
    - Every manifest is validated against custom-elements-manifest 2.1.0's schema (Ajv) and read
      by Storybook 10.6.1's web-components preset (`setCustomElementsManifest` plus the preset's
      own `extractArgTypes`). Storybook lists named slots only: it drops an empty name, which is
      what the schema uses for the unnamed slot.
  - **Installed** (devDependencies, pinned, `--ignore-scripts`): `custom-elements-manifest@2.1.0`
    (toolchain, the schema) and `storybook@10.6.1`, `@storybook/web-components@10.6.1` and
    `lit@3.3.3` (examples/lib-elements). 10.6.1 is the newest release more than two weeks old
    (2026-09-29).
  - **Tests:**
    - examples/report-cases e2e, in dev and in a `--sourcemap` build: a handler error and a
      mount error with a cause each reach both adapters at their `.qx` lines (6, 11, 14, 9), and
      in dev `report()` carries the instance's state at the throw;
    - unit tests for the three packages;
    - `custom-elements.test.ts`: slots, the federate manifests, the schema, Storybook.
- **D231 — Phase 9a B6: the Backend docs, as tests (2026-10-23).**
  - **`docs/backend.md`**, its own sidebar group in the docs site ("Backend", in en and az). It
    covers `qat api` (a file or a URL, the auth header, `configure`, `ApiError`, drift,
    validate), forms from the contract and from Standard Schema, `@qat/policy`, `qat/i18n`, and
    the error adapters.
  - **Docs as tests** (`docs-backend.test.ts`): every ```jsx and ```ts example is written into a
    copy of examples/shop and `qat check` type-checks it against the shop's generated client,
    policy.d.ts and i18n.d.ts, with no error allowed. Every JSON block must parse. Every command
    shown runs in that copy and exits 0, except the one with a URL. `qat api` must regenerate
    the same client. A typo in a permission and a changed default text must raise
    `QX-POLICY-UNKNOWN` and `QX-I18N-DEFAULT-DRIFT`.
  - **A B2 type bug the page found:** `form({ schema })` typed its fields as `never` (the result
    was `ContractForm<Record<string, unknown>>`, and `Paths` of a string record is `never`), so a
    zod or valibot form failed type-checking in a strict app. The runtime test passed, but no
    test type-checked it. The fields now come from the schema's Standard Schema
    `types.output` (`OutputOf<S>`), and a string record's `Paths` is `string`. Types only:
    @qat/form's bytes are unchanged (the frozen check passes).
  - The shop gets `zod` (4.6.6, already pinned for @qat/form) and the three report packages as
    devDependencies, so its copy resolves the page's examples. Its app does not import them.
- **D232 — CI: perf gates, TS 6 = TS 7, no empty build** (owner, 2026-10-23).
  - **Performance gates in CI** (`scripts/ci/perf.mjs`):
    - In CI a gate takes 9 samples and their median, and its limit comes from `ci.budgets.json`,
      per runner OS: the runner's median of 9, × 1.5.
    - The limits are measured once by `.github/workflows/calibrate.yml` (workflow_dispatch, on
      ubuntu and Windows; `QAT_CALIBRATE` records the medians instead of gating), and
      `scripts/ci/calibrated.mjs` prints the entries to commit.
    - Outside CI, a gate keeps its own sample count and its local limit.
    - The gates CI runs: prioritized resume (examples/ssr: the large page's time to the search
      box; locally < small + 25 ms), `compress` of 10k lines (now a full build each sample,
      `cache: false`; locally < 5 s), and dev's HMR server time for a component edit (locally
      < 50 ms).
    - Not gates: bounds that check something functional ("the shell waits 1 s, the remote takes
      3 s" < 2.5 s) and hang bounds (the router's 300 ms); measurements CI does not run (the
      shop's and federation's HMR, the playground).
  - **TS 6 and TS 7 jobs run the same steps.** The one difference: the TS 7 job runs
    `scripts/ci/use-typescript.mjs 7` after the build. It points the workspace's
    `node_modules/typescript` (the `tsc` of the typecheck, and every app the tests make) and each
    example's at TS 7.0.2, the lockfile's `typescript-7`.
    - The packages that use TypeScript as a library (@qat/language, the TypeScript and Prettier
      plugins) keep TS 6's classic API, which TS 7 does not have. Tests that use that API as a
      utility now import `typescript-6` explicitly. The root tsconfig maps `typescript` to TS 6's
      types for the repository's own check.
    - Run locally under TS 7: typecheck, lint, 3119 tests, size, and `qat check` on the shop and
      the docs all pass. What TS 7 showed:
      - the routes test's missing param is TS2741 under TS 7 (TS2345 under 6); the test follows
        the project's compiler;
      - glob.test and api.test now run the project's own `tsc` (TS 7's `exports` has no
        `./bin/tsc`; its `package.json` `bin` does);
      - ts7.test's "six" corpus now links TS 6 explicitly.
    - **Limit, for the docs:** `@qat/typescript-plugin` is a tsserver plugin; TS 7's native
      tsserver loads none, so a TS 7 editor gets .qx support from `qat lsp` only.
  - **No empty build:** every build step in every workflow runs `pnpm build && node
    scripts/ci/built.mjs`, which checks that each package with a build script has the files its
    `exports` name ("built 25 packages"). This is on top of the root script's
    `--fail-if-no-match`.
  - **Two Windows-independent bugs, each with its own test:**
    - the i18n hover answered twice (the hover test counts the title);
    - dev's own writes reloaded a `--no-hmr` page (dev.test runs a `--no-hmr` server, writes
      policy.d.ts, i18n.d.ts, routes.d.ts, .qat/graph.json and test-results/, expects no
      message, then a real edit reloads). The test fails without the fix.
  - **A cross-test race:** bundle-compress's shop copy linked the shop's `node_modules`, so it
    shared `node_modules/.qat/compress` with the tests that build the shop in parallel. The copy
    now links each package and keeps its own cache. This is a candidate cause of the remaining
    Windows failures (`/checkout`'s `form.js`, the report's new dependency); their assertions now
    print what they got.
- **D233 — CI limits by formula, TS 7's plugin limit, Windows' chunk plan and public/** (owner,
  2026-10-23).
  - **The prompt files** (`qat-*-prompt.md`) and **`HANDOFF.md`** belong in the repository root.
    HANDOFF.md says where the work stands and how it is run, for whoever picks it up.
  - **One limit formula for every CI perf gate:** `ci.budgets.json#limit` =
    `max(median * 1.5, median + 2)`, of the gate's calibrated median per OS. Only the medians are
    stored. `perf.mjs` evaluates the formula and accepts only `median`, `max`, numbers and
    arithmetic. The floor keeps a gate of a few milliseconds above the runner's noise.
  - **The HMR gate's measurement:** the message's `server` time is now taken with
    `performance.now()` to 0.1 ms, not `Date.now()`. The old value was whole milliseconds, so a 2 ms
    median gave a 3 ms limit and a `3 < 3` failure. Recalibrated (run 39961650215): ubuntu 1.5 ms
    → limit 3.5; Windows 2.1 ms → limit 4.1.
  - **TypeScript 7 and the tsserver plugin:**
    - `QX-TS7-NO-PLUGIN` is a new diagnostic with a new severity, `info`: a fact about the setup,
      not a problem in the code. `qat check` reports it when the project resolves TS 7 and
      tsconfig.json names `@qat/typescript-plugin`, at the plugin's name, and points to `qat lsp`.
    - `info` was added to the compiler's `Severity` and to the `check` schema v1 enum (additive).
      The LSP shows it as Information. The summary line counts infos only when there are some.
    - docs/dev.md now says the plugin does nothing under TS 7, and that tools should match on what
      an error says, not on one compiler's code.
  - **Tests assert what a diagnostic means:** the routes test accepts TS2345 (TS 6) or TS2741
    (TS 7), and requires "Property 'id' is missing in type '{}'" in the message.
  - **Windows' chunk plan:** CI printed `packageOf(@qat/form's entry)` = `@qat/form` by its real
    path but `null` by its path through `node_modules`. On Windows, Rolldown names a module by its
    linked path; elsewhere by its real path. So on Windows every @qat package counted as the app's
    own: no `form.js` chunk, @qat/policy and @qat/store not merged into `qat.js`, and no dependency
    in the report's diff. `packageOf` now resolves a module to its real path (cached) before
    looking.
  - **Windows' public/:** `copyFileSync` keeps the source's modification time on Windows, and the
    end-of-build prune removes what is older than the build and not the build's. So every
    `public/` file was copied and then deleted. The copied files are now registered as kept.
  - **The deterministic job runs on windows-latest too** (bash steps, LF checkout). The comparison
    job is "linux = macos = windows": a chunk plan that differs on one OS now fails there.
- **D234 — env.test on Windows is a real failure; the test log carries no expected noise** (owner,
  2026-10-23).
  - **env.test's two browser tests time out on Windows every run.** They are treated as real, not
    flaky. Steps:
    1. **127.0.0.1, named and bound.** `qat preview` gets a `host` option: it binds that address
       and names it in `url`. The tests pass `127.0.0.1`, because on Windows `localhost` resolves
       to ::1 first. Without `host`, preview binds every interface and is named localhost, as
       before. (@qat/server's `listen` is frozen and unchanged; this build is a client one and does
       not use it.)
    2. **Where the time goes:** the test records the build, preview start, Chrome launch, page,
       goto and check, puts them in a failure's message with the responses and the page's HTML,
       and logs them. Each wait now times out at 10 s. A Windows CI step runs env.test with
       `--silent=false`, even after a failed `pnpm test`, so the timings show when it passes too.
       Locally: build 102 ms; Chrome launch 200–290 ms; the whole test 0.4–0.5 s.
    3. **Not needed — the cause was (1).** With 127.0.0.1, env.test passes on every Windows job
       (run 39995135162). Its timings there: Chrome launch 289–898 ms, the whole test 0.9–1.6 s.
       That is no launch cost worth a shared Chromium or a 60 s timeout: the 30 s was a page that
       never connected.
  - **`pnpm size` on Windows:** `scripts/size/frozen.mjs` ran `node_modules/.bin/size-limit`, a shell
    shim that Windows cannot start (ENOENT). It now runs size-limit's own `bin.js` through node,
    found from its exported `package.json`. No other script calls a `.bin` shim directly.
  - **Expected stderr is captured, not shown** (the full suite now writes none, 3121 tests):
    - **Errors that reach `onError` are then logged by design** (async, store, protocol): each
      test captures `console.error` and asserts the logged error is the one it expects.
    - **devtools' replay test** needs @qat/devtools' own `console.error` wrapper to see the error.
      A switchable `console.error` is installed before that wrapper (`vi.hoisted`), and only its
      output is turned off.
    - **bridge-react's act() warnings:** the unmounts (`el.remove()`) now run inside `act`.
    - **Lit's dev-mode notice** is marked as issued before Storybook loads it.
    - **The Sass fixture** uses `color.adjust` instead of the deprecated global `darken`.
    - **The LSP test** logs the server's exit only when it has a code (a kill gives `null`).
- **D233, amended — calibration over 5 runs per OS; the floor is 3 ms** (owner, 2026-10-23).
  - **Why:** a single calibration run does not show how much runners differ from one another. The
    HMR gate calibrated at a 2.1 ms median on one Windows runner, and another runner measured
    5.5 ms against its 4.1 ms limit.
  - **Calibration:** `calibrate.yml` runs every CI perf gate 5 times per OS, each run on its own
    runner (a matrix of OS × run). A summary job collects the runs; `scripts/ci/calibrated.mjs`
    keeps, per gate and OS, the 5 medians and their largest, `median_max`.
  - **The limit:** `ci.budgets.json#limit` = `max(median_max * 1.5, median_max + 3)`, of each gate's
    stored `median_max`. The 3 ms floor covers runner-to-runner spread on millisecond gates; on a
    100 ms gate the × 1.5 is the larger and the floor does nothing.
  - **The gates:** the rule applies to every perf gate CI runs. There are four: prioritized resume
    (ssr e2e, ubuntu), compress of 10k lines, dev's HMR server time, and dev's cold start.
  - **Dev's cold start was not under the rule before** (missed in D232's list): a fixed 100 ms,
    one sample, which measured 110 ms on a Windows runner. It now takes 9 samples in CI, each a
    new `qat dev` process, timed from its own "(N ms)" line. Within one process every start after
    the first is warm (~2 ms), so in-process samples would have measured something else.
    Locally: a 16 ms median.
- **D234, continued — env.test's launch cost on Windows; perf gates in the minimum-Node job**
  (2026-10-23).
  - **env.test failed again on one Windows runner** (run 40007890450) — the timings showed real
    launch cost: Chrome took 11956 ms to start, every asset answered 200, and the app had not
    rendered 10 s later. As D234 step 3 provided, the file now launches one Chromium (beforeAll)
    and gives each test its own context; on Windows the test timeout is 60 s and the wait 20 s.
    Locally: launch 304 ms once, each test ~0.2 s.
  - **devtools-cases e2e:** `locator('nav')` also matched the devtools drawer's `nav`, since
    Playwright looks inside shadow roots. It failed whenever the drawer had rendered first. The
    test now looks for `#app nav`.
  - **The minimum-Node job (22.12) does not enforce the perf gates.** The CI limits are
    calibrated on the latest Node 22, and on 22.12 dev's cold start measured 96 ms against
    91.5 ms. The job checks compatibility: `QAT_PERF_GATES=off` makes the gates log their value
    and pass.
  - **macOS jobs (deterministic, vsix)** failed within 2 s with no runner assigned (no logs,
    BlobNotFound): a GitHub provisioning failure, not a code one.
- **D235 — Phase 9b Part A, prepared; Part B waits for `design/`** (owner's 9b prompt, 2026-10-23).
  - **A5:** `design/` (the Claude Design export) is not in the repository. So Part B cannot start,
    and the work stops after A1–A4.
  - **A4, CI minutes:** until the repository is public, `ci.yml` (the full matrix) runs only on a
    `phase-*` tag push (the main commit that closes a phase) or by hand. Every other push, main
    included, runs `branch.yml`: one ubuntu job with build, typecheck and smoke. `pull_request` no
    longer starts the matrix.
  - **A3, the minimum Node's perf gates:** `QAT_PERF_GATES=off` is gone. The minimum-Node job sets
    `QAT_PERF_KEY=node22.12`, and `perf.mjs` keeps its limits under `<os>@node22.12`
    (`linux@node22.12`), same D233 formula. `calibrate.yml` has a `jobs` input; `minimum-node` runs
    its one run alone, without the 10 others. Not run yet: the account's Actions minutes appear
    used up (every job of run 40009557902 got no runner).
  - **A2, Windows' cold start:** `.github/workflows/profile.yml` (by hand, ubuntu and Windows) runs 5
    fresh processes of `scripts/ci/dev-start.mjs`. Each profiles exactly what `ready` measures,
    with the inspector's profiler started just before `dev()` and stopped at ready.
    `scripts/ci/profile-shares.mjs` turns each profile into a share table: module loading, file
    system, path resolution, the fs watcher, child processes, parse/compile, the rest of Qat, the
    rest of Node. The profiler's own calls are left out. Local reference (macOS, 39 ms ready):
    module loading 44 %, file system 23 %, other Node 14 %, Qat 11 %, path resolution 5 %. The
    Windows tables, and the fix after them, wait for CI minutes.
  - **A1:** waits for the owner's "start the quiet window".
- **D236 — 9b B1: the tokens, the type and the brand, from `design/`** (owner's 9b prompt, 2026-10-24).
  - **A5 is done:** `design/` holds the Claude Design export's machine-readable files, byte for
    byte (`ui-tokens.js`, `code.js`, `examples.js`, the v2 SVGs). The pages are read from the
    project as each item is built, and `design/README.md` records each one's etag.
  - **Tokens:** `packages/ui/theme/tokens.css` is generated (`packages/ui/scripts/tokens.mjs`)
    from `design/ui-tokens.js` and `packages/ui/theme/foundations.js`:
    - the type, space, radius, control, inset and motion scales of UI Kit, and the code palette of
      Code;
    - light on `:root`; dark on `[data-theme="dark"]`, and under `prefers-color-scheme: dark`
      unless light was chosen.
    A test fails on drift, on any design contrast pair under its threshold (text-3 at 3:1, the
    rest 4.5:1) in either mode, and on any code colour under 4.5:1 on the code background.
  - **A deviation from the design:** the light code palette's `load` (#B86A00) and `effect`
    (#148A5C) read 4.12:1 and 4.36:1 on white. They are one step darker here, #8A4F00 and #0F6E49,
    as UI Kit already darkened the same hues for warning and success.
  - **Type:** self-hosted woff2 from fontsource (OFL-1.1), cut by harfbuzz (`subset-font`) to what
    each face is for. Each face has a `unicode-range`, so a page downloads a subset only when it
    shows one of its letters.
    - **Inter Latin** 41.7 kB, and **Inter's Azerbaijani letters and ₼** 5.3 kB. Inter keeps its
      optical-size axis (the display cut from 32 px), and its weight axis is cut to the scale's
      400–600. The docs site's few 700s became 600.
    - **Commit Mono** 400 and 500, about 20.8 kB each.
    - **JetBrains Mono** 1.3 kB.
  - **Who draws what:** the generator reads each subset's `cmap`, and fails when a face claims a
    code point its file does not draw. That check corrected the plan:
    - fontsource keeps `ı` with Latin, not latin-ext;
    - Commit Mono draws the arrows and math signs, and Ğ ğ İ Ş ş;
    - JetBrains Mono draws only Ə ə among the letters Commit Mono lacks;
    - neither mono font has ₼, so in code it is Inter's: a Commit Mono face, one per weight,
      pointing at Inter's Azerbaijani file, which is fetched once;
    - fontsource's Inter has no arrows or math signs in any subset, so prose shows those in the
      system face.
  - **No layout shift from the swap:** each face has a metric-matched local fallback.
    - `Inter fallback` is Arial, Helvetica or Liberation Sans with Inter's metrics (size-adjust
      107.12 %, ascent 90.44 %, descent 22.52 %).
    - `Commit Mono fallback` is Courier New, Liberation Mono or Cousine. They share Commit Mono's
      0.6 em advance, so only ascent (90 %) and descent (20 %) are set.
    - The docs preload Inter's Latin file.
  - **A toolchain convention, no config:**
    - A stylesheet's CSS import of a package (`@import '@qat/ui/theme/tokens.css'`) is inlined by
      `qat compress`, with the files its `url()`s name emitted under content hashes. `qat dev`
      serves it from `/@modules/`.
    - An `index.html` `<link rel="preload" href="pkg/file">` that names a package's file resolves
      the same way: to `/@modules/pkg/file` in dev, and in a build to the same hashed asset the
      sheet points at.
    - A nested import's placeholders survive the outer file's pass. A test found that bug.
  - **The playground's live code surfaces turn off contextual alternates** (the editor, its
    gutter, the output). Commit Mono's smart kerning re-shaped the whole 62 KB output on each
    compile result, and key presses waited up to 74 ms against the 50 ms gate. Docs code blocks
    keep the feature.
  - **The docs' size gates:**
    - The first-load gate stays at 60 kB for HTML, CSS and JS, as its title says (36.6–43.6 kB).
    - **Fonts have their own gate: under 95 kB per route, set as measured (68.6–89.7 kB).** They
      are cached across pages.
    - The playground's weight before the first edit no longer counts fonts (50.4 and 51.5 kB).
  - **Brand (`packages/brand`, private):**
    - the design's SVGs, as they are;
    - lockups with "qat" outlined from Inter SemiBold (opentype.js), and the dark app icon;
    - the signal (`signal.css`, once, still under reduced motion);
    - PNGs rendered by Chrome (favicons 16–512, the extension icon, a 1200×630 social card).
    The VS Code extension uses the 256 px icon. `qat init` writes the favicon.
  - **Third-party code installed** (pinned, `--ignore-scripts`, each over two weeks old):
    - `@fontsource-variable/inter@5.3.0`, `@fontsource-variable/jetbrains-mono@5.3.0`,
      `@fontsource/commit-mono@5.3.0`, `subset-font@2.9.0`, with `harfbuzzjs` overridden to
      1.6.3 because its range resolved to a release under two weeks old;
    - `opentype.js@2.0.0`, `@fontsource/inter@5.3.0`.
    All are devDependencies. The packages ship only the generated files.
  - **Font licenses:** all three faces are SIL OFL 1.1, with no Reserved Font Name, so the subsets
    keep their names. `packages/ui/theme/FONTS-LICENSE.txt` carries each package's LICENSE, as
    shipped, beside the files. The generator writes it, and the drift test checks it.
  - **Measured (this machine, quiet):**
    - Lighthouse on all 28 docs pages × light and dark: every one ≥ 95 in all four categories.
      Performance is 98–99, accessibility (axe, contrast included) 100, CLS 0 on all 56.
    - Docs e2e: 53 pass, with the new Azerbaijani-glyph test, which reads the faces Chrome drew
      each letter with.
    - Unit tests: 3130.
    - Sizes: no frozen package grew.
- **D237 — 9b B3: the event layer, `qat/events`** (owner's 9b prompt; additions §6.4, 2026-10-24).
  - **Built as written:**
    - parameterized modifiers (`|debounce:300`, `|throttle:100`, `|key:Ctrl+K`, `|long:800`),
      literal only, with no defaults and errors with fix-its;
    - the existing modifiers, unchanged;
    - the gestures (`on:outside`, `on:escape`, `on:enter`, `on:long`, `on:swipe:*`,
      `on:doubletap`, `on:drag`);
    - events as signals (`let y = on:scroll|throttle:100(window, map)`, with a third argument as
      another signal to write);
    - forwarding (`on:*={props}`);
    - React's names on elements;
    - `QX-EVENT-UNDEBOUNCED` and `QX-EVENT-UNTHROTTLED`, whose fix-its add the modifier;
    - the dev shortcut-conflict warning.
  - **What the compiler can say from literals, it says inline** (principle 3). This is how the
    layer fits the budget:
    - **compiled inline:** a `|key:` combination, `on:escape` and `on:enter` are a keydown test;
      `on:swipe:*` and `on:doubletap` are a test over `pointer`;
    - **runtime helpers:** `debounce` (with `|throttle` as its leading form,
      `debounce(f, 100, /* throttle */ 1)`), `pointer`, `long`, `drag`, `outside`, `listen`.
    The spec asked for "each a separate runtime unit". A swipe, a double tap and a key are not
    runtime units: each is a few characters of test in the output.
  - **The size gate measures the cost over the core.** `qat/events` costs **397 B** with every
    helper used. That is the gzip of the core and the entry bundled together, minus the core's own
    (`scripts/size/over-core.mjs`, in `pnpm size`, limit 400 B). Measured alone, the file is
    larger: most of it is the fixed cost of a separate small file (the gzip header, the import,
    the export list), which an app pays once. size-limit reports the file alone, with a limit set
    as measured (560 B).
  - **Algorithmic savings that paid for the bytes:**
    - `throttle` is `debounce`'s leading form, not an export of its own (−19 B);
    - the gestures share one `pointer` listener;
    - the dev conflict registry lives in `qat dev`'s HMR client, so builds carry none of it.
  - **A timed handler's `e.currentTarget` is the element.** The delegated dispatcher leaves
    `currentTarget` on the last node of the path, here the window. So the most common case,
    `on:input|debounce:300={(e) => (q = e.currentTarget.value)}`, would have read the window's
    `value`. `debounce` pins it when the call is delayed, after the dispatch is over. A
    synchronous call (throttle's first) changes nothing, so ancestors in the same dispatch still
    see their own `currentTarget`.
  - **Two handlers of one event on one element** (`on:escape` with `on:enter`, both keydown) listen
    directly. A delegated event has one handler slot per element, so the second would replace the
    first.
  - **`on:drag` is the gesture.** HTML's drag-and-drop `drag` event is reached through React's
    `onDrag`, or through the rest of its family (`on:dragstart`, `on:dragover`, …). Its type is
    left out of `on:`'s.
  - **`.tsx` spellings, for what TSX cannot write:** `on:swipe-left` (a TSX attribute name has one
    colon), `on:_={props}` for `on:*`, `withModifiers(fn, ['debounce:300'])`, and `listen(…)`
    from `qat/events` for an event as a signal. The `.qx` shadow maps to the same types.
  - **An event as a signal** starts as `undefined` (no hidden initial value). A space keeps
    `{ on: x }` an object key.
  - **React's names:** `onClick` and the rest compile to `on:<name>` (lowercased; `onDoubleClick`
    is `on:dblclick`). They take no modifiers (`QX-EVENT-ALIAS`, whose fix-it gives the `on:`
    form). On a component, `onClick` stays an ordinary prop. `qat migrate` stops rewriting them,
    except `onChange` on a text field: React's every-keystroke event is `on:input`, and leaving it
    would change what the page does.
  - **Tests:**
    - the corpus (`packages/compiler/test/corpus/events.test.ts`, 71): every modifier and
      parameter error, timing with fake timers, the gestures, events as signals and their
      disposal, forwarding, the aliases, both lints, the shortcut warning, and `.tsx`;
    - the runtime used directly (8);
    - the types in both surfaces (`packages/language/test/events.test.ts`, 11);
    - the grammar.
    The `qat/ui` dialog and combobox on `on:outside`/`on:escape` come with B2's first wave.
- **D238 — the handler is `(e, el, value)`** (owner, B3 acceptance, 2026-10-24).
  - **The extra arguments:**
    - A handler that declares more than the event also gets **`el`**, the element the attribute
      is on, bound at compile time and never `currentTarget`.
    - For `input`/`change`, it also gets **`value`**, the field's value, typed by its literal
      `type`: a number or range gives `valueAsNumber`; a checkbox or radio gives `checked`; a file
      input gives `files`; a `<select multiple>` gives the selected values; otherwise the string.
  - **Zero runtime:**
    - An inline function, or a function named in the same file, is counted by its parameters, and
      one that takes only `e` is output unchanged.
    - A handler the compiler cannot see (a prop, an import) gets all three.
    - Gestures get `el` too: `on:drag={(d, el) => …}`.
  - **Types:**
    - `.qx`: the shadow annotates `value` exactly from the literal `type`.
    - `.tsx`: `value` is what the element can give (`FieldValue<E>`, a union on `<input>`).
  - **The `currentTarget` fix stays**, for handlers that read `e`. With `el` the bug class is gone:
    `el` is the same after a `|debounce` as at the event.
  - **A component's event keeps its payload as the handler's argument**
    (`<Picker on:pick={(value) => …} />`). A component event has no DOM event and no element to
    bind. Making the payload third would break every existing handler and every tuple event
    (`emits<{ move: [from, to] }>`), so the payload is the argument, as before.
  - **Docs:** `docs/events.md` has a section on the signature, and one line separating `on:drag`
    (the pointer gesture) from HTML drag and drop (`on:dragstart`, `on:dragover`, `on:drop`).
- **D239 — 9b B2 wave 1: `qat/ui`'s first components** (owner's 9b prompt, 2026-10-27).
  - **Built:** button, link, segmented, toggle; the input family (TextField, TextArea,
    NumberField, PasswordField, SearchField, Field); Checkbox and RadioGroup; Listbox; Select and
    Combobox; Menu and ContextMenu; Dialog and Confirm (a bottom sheet on a phone or with
    `variant="sheet"`); Tooltip; `toast()` and Toaster; Tabs; the Table core. They follow the
    design's anatomy, variants, sizes, states and key maps. The overlays use the event layer
    (`on:outside`, `on:escape`, `|key:`), with no ad-hoc listeners.
  - **Layout:** `packages/ui/components/<name>/` holds the `.qx`, its `.tsx` twin and its theme
    `.css`. `_core/` (`core.ts`, `core.css`) is shared: ids, the floating layer, roving focus,
    typeahead and focus return. A folder whose name starts with `_` is not a component.
  - **The parity rule:** a `.qx` and its `.tsx` twin compile to the same output, byte for byte
    after the same esbuild formatting (`test/parity.test.ts`). A twin imports its sibling's twin
    (`select.tsx` imports `../listbox/listbox.tsx`), so either surface stands alone in a project.
    Three things keep the outputs the same:
    - The twin's formatting stays close to the `.qx` (esbuild keeps some line breaks).
    - Ids are written `${uid('…')}`, not `const x = uid('…')`. `.qx` reads the const through
      `u()`; a template literal is static.
    - Nothing looks an item up by identity across two reads of a literal array prop. Each read is
      a fresh array.
  - **Sizes, "own" and "alone"** (`scripts/size/ui.mjs`, in `pnpm size`). Each exported component
    is compiled, bundled and gzipped; `qat` is not counted. It is measured two ways:
    - **alone:** with everything it imports. This is what a lone `qat add` of it copies.
    - **own:** over the shared `_core` and the components it builds on. This is the cost of the
      component itself once a project has more than one.
    **The limit is on "own"** (2 kB; the table 5 kB). On "alone", the cost of `_core` and of
    Listbox or Menu would be counted again in every component that uses them. A project with a
    Select and a Combobox pays for Listbox once.
    - Measured, own: largest Table 1767 B, Menu 1630 B, ContextMenu 1516 B, Combobox 1229 B. All
      are within.
    - Measured, alone: Combobox 3608 B, Tabs 3398 B (it carries Menu for "More tabs"), Select
      3144 B, Menu 2483 B, ContextMenu 2369 B. These are over 2 kB alone. The owner decides
      whether the spec's "no single component over 2 kB" means own or alone (open).
  - **`<Listbox>` is its own component.** It is the list that Select and Combobox show, and wave 2's
    command palette will show it too. It is no longer a part of `select`.
  - **`qat add <component…>`** (`packages/toolchain/src/add.js`):
    - It copies the component's folder into `src/ui/<name>/` (or `--to`) in the project's surface:
      `.qx`, or `.tsx` when the project has `.tsx` files and no `.qx` (or `--qx` / `--tsx`).
    - It also copies every folder the component's relative imports reach (`_core`, the components
      it builds on), and the theme (tokens, fonts) once, into `src/ui/theme/`.
    - The code is then the project's. A file the project changed is kept, never overwritten.
      `--update` prints a diff against the current version; `--force` replaces the file.
    - It prints the gzip size it copied, with `qat` not counted. `--list` names the components.
    - Consumers need no runtime package beyond `qat`.
  - **`custom-elements.json`** (`packages/ui/scripts/elements.mjs`, with `--check`; a drift test).
    It is the standard Custom Elements Manifest, schema 2.1.0, with one module per `.qx`.
    - Each exported component is declared as the element `define('ui-<kebab>', Component)` makes
      of it: 23 elements. `toast()` is a function, not an element.
    - It is read with the same `componentInterface` that `qat federate` uses (9a B5).
    - A string, number, boolean or string-union prop is an attribute and a property. Anything else
      (a node, an array, a function) is a property only.
    - Events come from the component's own `emits<…>`.
    - `package.json` names the file in its `customElements` field and exports it.
    - `componentInterface` gained three things: props of an intersection type (each part a local
      type or a type literal; `Events<…>` adds no prop); the `emits<…>` of each component when one
      file holds several; and a `balanced()` that skips comments (an apostrophe in a doc comment
      opened a string).
  - **`QX-UI-FOCUS-REMOVED`** (an error). A rule that takes the focus outline away (`outline: none`,
    `0`, `transparent`, `outline-style: none`, `outline-width: 0`) must put a ring back. These count
    as a ring:
    - the same rule (`box-shadow` other than `none`, or a new `outline`);
    - the selector's rule on `:focus`, `:focus-visible` or `:focus-within`;
    - an ancestor in the selector with a ring on `:focus-within` (`.editor:focus-within` rings
      `.editor textarea`).
    A selector list needs a ring for each of its parts. A `:hover`- or `:active`-only part removes
    nothing. Where the ring is drawn somewhere the selector cannot show it, the rule says so:
    `/* qat-ignore QX-UI-FOCUS-REMOVED — why */`. There are two such rules: `.ui-input` (its
    `.ui-control` rings on `:focus-within`) and the docs site's `main:focus` (the skip link's
    target). The rule runs in two places:
    - over every `qat/ui` sheet, as a test;
    - over the project's own `.css` files in `qat check`, but not `node_modules`, `dist` or a
      dot-directory. Lint key `ui-focus-removed` (off, warn or error).
    One React fixture of the agent benchmark (`migrate-06-tag-input`, `.tags input`) breaks the
    rule. It is left as it is. That benchmark is graded by e2e tests, and an agent that carries the
    CSS into a Qat app is now told about a real accessibility problem, with the fix.
  - **Contrast deviations from the design (WCAG AA, 4.5:1):**
    - The danger button's text is `var(--on-accent)`. White on the dark scheme's danger is 2.3:1.
    - The select placeholder is `--text-2`, not `--text-3`.
  - **Bugs found and fixed during the wave:**
    - compiler:
      - The a11y label lint skips a control with a computed id, which a `<label for>` in another
        component names.
      - A `ref={x}` variable is never read through `u()`.
      - A generated wrapper's parameter (`e`; a swipe's `p`, `x`, `y`) is renamed when the handler
        reads an outer variable of that name. A `{for}` item called `e` read the event. `bind:`
        listeners read the element and take no parameter.
      - Hoisted templates are `/*#__PURE__*/`, so an unused component sheds them (an input family
        member alone: −30–40 %).
      - Auto-imports are emitted core first, then by name. Order of first use differed between
        `.qx` and `.tsx`.
      - **A D238 regression:** a handler made by a call (`on:submit={f.submit(cb)}`) was wrapped as
        `(e) => f.submit(cb)(e, el)`, which made a new handler on every event. The server's
        progressive form never saw `cb` (the edge-cloudflare adapter test answered 303 to the page
        itself). With modifiers, the same already happened before D238. The call is now made
        once, at setup, into a const before the listener.
    - toolchain:
      - A component's plain CSS import was dropped from builds. It is an empty module that
        Rolldown leaves out of the chunk, and before that it failed outright (`moduleType`). The
        stylesheet is now found through its importer and inlined once.
      - `componentInterface`: the three fixes above.
    - components:
      - A dialog's focus did not return: it was given back while the dialog was still modal.
      - Tab left the dialog. Focus is now trapped.
      - Menu and segmented items were looked up by identity in a literal prop.
      - A floating list stayed in the viewport when its anchor scrolled away.
      - A pointerdown on a menu's trigger counted as outside: the menu closed and the click
        reopened it.
      - The dark danger button and the select placeholder were under 4.5:1.
      - A separator was inside a listbox, and toast `<li>`s had roles.
    - prettier-plugin (a B3 gap found by the repo-wide idempotence test on the new components):
      the plugin restored only `|modifiers`. `|debounce:300` and `on:swipe:left|once` were a
      syntax error. `on:*`, `on:swipe:left` and `on:scroll|throttle:100(…)` were written back as
      the scanner's TSX, which compiles to another program. The layout now gives each such span
      (`QxLayout.events`), and the plugin maps it to a same-width identifier and back.
    - Tabs' "More tabs" items are written as Prettier settles them, in both surfaces. Prettier's
      own second pass differs on an object literal written on one line inside a member chain.
    - repository:
      - The ui harness's build output (`packages/ui/test/.out`, 1892 files) was committed in
        b0c8dcc. It is untracked and ignored now.
      - Typecheck and lint had stopped passing during the wave (`qat add` had no JSDoc types,
        plus an unused import and a null concatenation in tests). Both pass again.
  - **Tests:**
    - `packages/ui/test`: 113. These cover parity, behaviour in both surfaces, the 100-cycle
      listener-growth check on the dialog, the manifest drift test and the focus rule.
    - `qat check`'s focus rule: 2.
    - The compiler corpus gained the handler-made-once case.
    - `examples/ui-gallery`: axe (WCAG 2.1 AA) on every section, in the open states and in the dark
      scheme, plus keyboard-only flows. 45 pass, on `qat dev` and on the build (`QAT_SERVER=preview`).
- **D240 — 9b B2 wave 2: dates, the palette, the data grid, and what shows and discloses** (owner's 9b prompt, owner's go 2026-10-27).
  - **Built** (each a folder: `.qx`, its `.tsx` twin with identical output, its theme CSS):
    - `date/`: Calendar, DatePicker, DateRangePicker (presets: today, last 7 days, this month),
      TimePicker (hour and minute columns), RelativeTime;
    - `command/`: CommandPalette, a `<Listbox>` in place in a modal dialog;
    - `grid/`: DataGrid;
    - `list/`: List (reorderable) and DescriptionList;
    - `disclosure/`: Accordion, Tree and Disclosure ("Show more");
    - stepper, popover, banner (Banner, Callout), card, kpi, badge, avatar (Avatar, AvatarGroup),
      progress (Progress, ProgressCircle), skeleton, empty (EmptyState), timeline.
    With wave 1, that is 49 components in the manifest.
  - **Dates are ISO strings ('2026-10-23'), times 'HH:MM'.** No time zone is ever involved, and the
    values compare as strings (min/max, ranges).
  - **Names and the first weekday come from `Intl`; Azerbaijani has its own fallback.** Chromium
    ships a reduced ICU: for `az` it resolves the locale but answers with the root locale's data
    ("2026 M10", "Fri", "2026-10-23"). Node has full ICU, so the unit tests could not see it; the
    gallery in Chrome did. When `Intl` answers `az` that way (`bare()`: its month name is "M10"),
    the dates use their own month and weekday names, the 23.10.2026 order, "bu gün" and the
    relative-time words ("3 saat öncə"). Parsing takes the day/month/year order from the locale's
    own sample date, so it follows either source. Azerbaijani is Qat's own language, and the
    design shows it, so it is not left to the browser.
  - **The data grid has no page in the design.** It is built in the table's visual language, and its
    keys follow WAI-APG's grid:
    - only the rows in view are drawn (fixed height, aria-rowcount and aria-rowindex);
    - one Tab stop; the arrows move from cell to cell, the header row included; Home/End,
      Ctrl+Home/End, PageUp/PageDown;
    - Enter sorts a header or activates a row; Space selects;
    - a column is resized by dragging its edge, or by Shift+←/→ on its header.
  - **Deviations from the design:**
    - The calendar header's month and year are a label with prev/next buttons, not month and year
      views. PageUp/PageDown move a month, and with Shift a year.
    - Weekday abbreviations are CLDR's: "B.E." (the design has "B.e."), and in English "Mon" (the
      design has "Mo").
    - Neutral badges and avatar initials sit on `--surface-2`, not `--surface-3`. Text-2 on
      surface-3 is 4.4:1; on surface-2 it is 4.8:1.
    - A done step reads "Delivery (done)". Chrome's name for ", done" in a visually hidden span
      was "Delivery , done".
  - **Choices:**
    - **The popover's panel stays in the page while closed (hidden).** Opening it a second time
      would otherwise insert its children twice. The browser found this. What was chosen in it
      (filter checkboxes) is also still there when it opens again.
    - **The command palette's Ctrl+K / ⌘K uses `listen(window, 'keydown', …)`, written out in
      both surfaces.** `on:keydown(window, …)` in `.qx` auto-imports `listen` before the
      templates, while a `.tsx` import stays after them, so the outputs differed (open issue
      below). The palette can leave the key to the app (`hotkey={false}`).
    - **`<Listbox>` gains `inline`** (in place, not floating) and an option `hint` (a shortcut on
      the right), for the palette.
    - **The reorderable list's rows are keyed.** After a keyboard move the grip gets the focus back
      explicitly: a moved node can lose it.
  - **Sizes** (gzip, `qat` not counted). Own, with its limit, then alone:

    | component | own (limit) | alone |
    |---|---|---|
    | DatePicker | 2988 B (4 kB) | 4284 B |
    | DateRangePicker | 2560 B (4 kB) | 3856 B |
    | TimePicker | 1531 B (4 kB) | 2827 B |
    | Calendar | 988 B (2 kB) | 2284 B |
    | DataGrid | 2671 B (5 kB) | 2671 B |
    | CommandPalette | 1048 B (2 kB) | 2987 B |
    | List | 1353 B | |
    | Tree | 1073 B | |

    The rest are under 800 B. Every component is within its limit on "own" (D239). The Azerbaijani
    fallback costs about 300 B, and it puts DatePicker over 4 kB and Calendar over 2 kB on
    "alone". That depends on the owner's own/alone answer (still open, D239).
    - **The "own" number undercounts when a file's components import different things.** It
      subtracts everything the file imports from other files. Calendar uses neither Field nor the
      floating layer, yet both are subtracted, and RelativeTime shows a negative "own". The table
      above gives "alone" too for that reason.
    - The size script now counts only components (capitalised exports), not helpers such as
      `shownRows`.
  - **`QX-UI-FOCUS-REMOVED`:** a ring on the element's `::before` or `::after` counts. That covers
    a card whose title link is stretched over it.
  - **Tests:**
    - `packages/ui/test`: 194 (103 in wave 1). New files: display, disclosure, date, command, grid.
      The az fallback is tested by giving `Intl` Chromium's answer.
    - `examples/ui-gallery`: 73 pass on `qat dev` and on the build (45 in wave 1). They cover:
      - axe on every new section;
      - axe in the open states: popover, date picker (az), range picker with the end previewed,
        time picker, palette filtered, a list row picked up, accordion and tree all open, the
        grid with rows selected and a cell active;
      - the dark scheme, with the range picker and the palette open;
      - keyboard flows, plus two pointer flows in Chrome: dragging a list row past another and a
        grid column's edge.
    - Wave 1's e2e selectors are scoped to their sections, because "Select all rows" and "Clear"
      now also match the grid and the empty state.
    - The full suite: 3624 unit tests; typecheck, lint, sizes (no frozen package grew).
  - **Open issues:**
    - In `.tsx` a user import from `qat/events` is emitted after the hoisted templates, while
      `.qx`'s auto-import comes before them. Fixing the compiler's import order would let the
      palette use `on:keydown(window, …)` in `.qx`.
    - `on:drag`'s `dx` starts after the gesture's slop of a few pixels, so a dragged column edge
      trails the pointer by that much.
- **D241 — wave 2 accepted; the size gate, the az names, import order, the drag threshold** (owner, 2026-10-27).
  - **The size gate is "own"; "alone" is reported.** Each component is measured in its own app:
    - **alone** is the bundle of the component alone (`export { C } from F`);
    - **own** is alone less its app, which is exactly the exports of other files that bundle keeps:
      the core and the components it builds on.
    - A file's other components, and what they import, never count.
    - `own ≤ 0` fails the script, because then the method, not the component, is wrong.
    - The D239/D240 method subtracted everything the *file* imported. For Calendar that was 988 B;
      measured this way it is 1962 B (limit 2 kB). D240's table is replaced by the script's output.
  - **The Azerbaijani date names are `@qat/ui/intl-az`** (`packages/ui/intl/az.js`), a registry
    entry: `globalThis.__qat_intl.az = { date, today, ago }`.
    - The dates keep only the test for Chromium's root-locale answer (the month name "M10"), and
      ask the registry then.
    - `qat dev` and `qat compress` add `import '@qat/ui/intl-az'` to a module that reads the
      registry, only when the app is configured for az (`locales/az.json` or `<html lang="az">`).
      The import goes at the module's end: imports hoist, and source-map lines stay put.
    - An app not configured for az pays nothing. The gallery, an English page with an
      Azerbaijani picker, imports it itself.
    - The package's `exports` has `./intl-az`. The module comes from `@qat/ui`, which a project
      already has for `qat add`, and a build bundles it.
  - **Import order is identical in `.qx` and `.tsx` output.** A file's named imports from `qat`
    and `qat/*` join the auto-import block (core first, then by name, before the templates).
    Before, a `.tsx` import stayed after the templates while `.qx`'s auto-import came before them.
    The command palette is back to `on:keydown(window, …)` in `.qx`.
  - **`on:drag|threshold:<px>`:**
    - A literal; a whole number; on `on:drag` only.
    - The default is 0. `on:drag` never had a threshold: it starts at the pointerdown, and `dx` is
      exact. D240's "4 px of slop" was wrong: the e2e test pressed the column edge's centre, 4 px
      in. That test now expects exactly 170 px.
    - With a threshold, the drag starts when the pointer has moved that far (`start`, then that
      move). A press that moves less is a click, and fires no drag event.
    - It compiles to a test inline, so `qat/events` stays at 397 B over the core.
    - The list's grip uses `|threshold:4`, so a click that focuses it is not a drag. The grid's
      column edge needs none.
    - `.tsx` writes it as `withModifiers(fn, ['threshold:4'])` (the `Modifier` type has it).
  - **Calendar month/year selection** comes with wave 3: PageUp/PageDown with Shift is for
    keyboards, and touch needs a picker.
- **D242 — 9b B2 wave 3: the rest of the set** (owner's go with the wave 2 acceptance, 2026-10-27).
  - **Built** (each a folder: `.qx`, its `.tsx` twin with identical output, its theme CSS):
    - `kbd/` Kbd; `pagination/` Pagination; `breadcrumb/` Breadcrumb (its middle collapses into a
      `<Menu>` past four levels);
    - `otp/` OtpField; `color/` ColorField;
    - `slider/` Slider, RangeSlider and Rating;
    - `upload/` FileUpload;
    - `shell/` TopBar and Sidebar (collapsed to 56 px, each item named by a `<Tooltip>`);
    - `framework/` LoadState (a `load()`'s three states and its reload overlay), ErrorFallback (for
      `{try}…{catch}`), IslandMarker and Inspector (devtools' chrome);
    - `week/` WeekView (the design's week calendar).
    The set has 65 components in the manifest.
  - **The calendar's month and year are `<Select>`s** (owner, wave 2 acceptance: PageUp/Shift is
    for keyboards, not touch).
    - The grid is named by a hidden live title.
    - A date picker's popup does not close when a pick is made in their floating listbox.
    - Calendar's own size is 1781 B (limit 2 kB): Select and Listbox are code it builds on.
    - `@qat/ui/intl-az` gives the month on its own too ("oktyabr").
  - **Choices:**
    - **The rating is a slider** ("3.5 of 5": one Tab stop, ←/→ by a half), not the design's
      radiogroup. Halves as radios would be ten of them.
    - **FileUpload uploads nothing.** `add` gives the app the accepted files; `items` shows their
      progress and errors back, with Retry and Remove. Files too large, or of a kind `accept` does
      not name, are refused in place with the reason.
    - **WeekView:**
      - a drag down a day (`on:drag|threshold:4`) draws a new event, snapped to 15 minutes;
      - the keyboard's way is each day's "New event" button, visible when focused;
      - an event's own press stops at the event (`on:pointerdown|capture|stop`): the day's drag
        captures the pointer at the press, and the click would go to the day.
    - **Values that change are drawn by index, never by value: slider thumbs and OTP cells.** A
      `{for}` over primitive values re-creates the node whose value changed, and the focus goes
      with it. Each key press on a thumb lost the focus; the unit tests found this.
      **Pagination** redraws its window of pages, so after a choice the focus goes to the current
      page.
  - **Found in Chrome, fixed:**
    - A press on a slider's track gave the nearer thumb the focus, then the mousedown took it back
      to the page. The press is held back now.
    - A click on a week event went to the day (pointer capture, above).
    - A week event's `aria-label` differed from its visible text (axe). Its name is now its text:
      the title and the time.
  - **The compiler:**
    - **`QX-REDECLARED`:** a name declared twice in one scope is an error. Found writing the
      gallery: a second `let tab = state(…)` compiled without a word, and the module would have
      thrown a SyntaxError in the browser. The scope analysis records it; `var` twice, overloads
      and inner shadowing stay fine.
    - On the way: the upload's refusals are written as Prettier settles them (the repo-wide
      idempotence test).
  - **Sizes** (own, the gate; alone, reported):
    - the largest own: Calendar 1781 B, WeekView 1665 B, FileUpload 1656 B, RangeSlider 1312 B,
      Slider 1244 B, Inspector 1145 B; the rest under 1 kB;
    - alone above 2 kB: Breadcrumb 2987 B (it carries Menu), WeekView 2405 B (the date
      helpers), Calendar 5008 B, DatePicker 6142 B, DateRangePicker 6067 B (with the Selects).
  - **Tests:**
    - `packages/ui/test`: 234 (194 after wave 2). New files: inputs3, wave3; and the date header.
    - `examples/ui-gallery`: 94 pass on `qat dev` and on the build (73 after wave 2). They cover
      axe on every new section and in the open states (the breadcrumb's menu, the calendar's
      month list, a focused thumb, a refused file, the collapsed sidebar with a tooltip, the
      inspector on another tab), and keyboard flows, with pointer flows for a track press and a
      week drag.
    - Full suite: 3731.
  - **Not built:** the design's chips input, anchor nav and code block are not in the wave list.
    B5's docs site is where the code block and anchor nav belong.
- **D243 — B2 accepted; ChipsInput; `qat add` prints both sizes; a note for 9c** (owner, 2026-10-27).
  - **B2 is accepted: 65 components.** D239–D242 stand.
  - **ChipsInput** (`chips/`; design: "Chips input, Backspace removes the last"). It was in the
    design and missing from the wave list.
    - Pills on surface-2 inside the control, each with its remove button.
    - Enter or a comma adds what was typed; a pasted list adds each new value.
    - Backspace in the empty input removes the last.
    - `validate` refuses a value with a reason, said under the field; `max` caps the count.
    - Each change is said in a live region. `bind:values`.
    - Own 925 B, alone 1610 B. Tests in both surfaces; the gallery's axe (a refused value) and keyboard flow.
    The set has 66 components.
  - **`qat add` prints both numbers for each component** it copies (gzip, qat not counted):
    - **own:** what it adds once the app has what it builds on (the gate);
    - **as the first component:** everything it copies (alone).
    The gap is the sharing. `qat add --list` prints both too. The measurement moved into
    `measure()` in `packages/toolchain/src/add.js`, and `pnpm size`'s script calls the same
    function, so the number a user sees is the number gated.
  - **Carried to 9c:** `QX-FOR-KEY-FOCUS`, a compiler warning for a focusable element in a `{for}`
    keyed by a value that changes (the slider/OTP bug class, D242). It is recorded here, not in
    ROADMAP.md: that file is generated from the owner's prompts (`scripts/roadmap.mjs`).
- **D244 — 9b B4: every style a page loads is checked; `qat/ui` passes `qat check` with zero** (owner's 9b prompt, 2026-10-27).
  - **What was open from additions §5.1–5.3**, found by running `qat check` on the gallery (all of
    `qat/ui`, both surfaces): 854 `QX-CLASS-UNKNOWN`, 172 `TS2882`, 9 `QX-EVENT-UNDECLARED` and
    67 type errors.
  - **A stylesheet anything on the page loads is global, because CSS is not scoped.** The global
    stylesheets are:
    - the `index.html` links;
    - every plain CSS import anywhere in the import graph of its module scripts, a component's
      own `import './badge.css'` included;
    - the `@import`s inside them, relative or from a package (a package's stylesheet only:
      `@import 'tailwindcss'` resolves to its JS, and Tailwind is read on its own).
    Before, only the entry module's own CSS imports counted, so no component's classes were known.
  - The 11 unknown classes left were real hook classes with no rule. Each has a rule now (an
    explicit `.ui-size-md`; the list wrapper's and the context area's layout; skeleton rows
    without hover; the toggle's label).
  - **`QX-TOKEN-UNKNOWN` runs over the project's own `.css` files.** Every `var(--x)` without a
    fallback must name a custom property that some stylesheet declares: a global one (the theme's
    tokens through the graph) or any project sheet. Lint key `token-unknown`. `qat/ui`'s theme
    passes with zero. The toast's duration, set inline, gained its fallback
    (`var(--ui-toast-ms, 5s)`).
  - **TypeScript 6 checks side-effect imports.** `qat`'s types declare `*.css` (its CSS text) and
    the asset kinds (their URL), as the toolchain serves them (`types/assets.d.ts`). Every project
    that imports CSS got `TS2882` before.
  - **A component that forwards every event (`on:*={props}`) declares them all.** The compiler
    marks it (`forwards` in its meta), and `<Button on:click>` is no longer `QX-EVENT-UNDECLARED`.
  - **The types `qat/ui` needed, fixed in `qat`'s types:**
    - **An array payload is one value; a tuple is positional arguments.** `'update:values':
      string[]` was read as variadic strings. A tuple has a literal length; an array's length is
      `number`. The runtime always did it this way.
    - `Bound<T>` takes a signal that may hold `undefined`, so it can bind an optional prop.
    - `on:*`'s type has an index signature: a props object passed to it is never a weak type.
    - `withModifiers` takes `(e, el, value)` handlers.
  - **The components:**
    - Positional events are emitted positionally: the grid's `resize(key, px)`, the list's
      `reorder(from, to)`.
    - The range slider's value is declared `number[]`.
    - `.tsx` handlers name the field value's type (`v: string`), so D238's union is narrowed.
    - `!` where a closure loses TypeScript's narrowing; `autocomplete` as `AutoFill`.
    - The virtual list's scroll is `|throttle:16` (`QX-EVENT-UNTHROTTLED`).
  - **Variants and `@apply`** were done in Phases 3–4 (D91; the corpus covers string, union,
    boolean and nullable variants; Tailwind v4 `@apply` without `@reference`). They are unchanged.
  - **The gate:** `packages/ui/test/check.test.ts` copies every component into the gallery, as
    `qat add` does, and expects `checkAll` to report nothing.
  - **Tests:** language `styles-graph` (the import graph, the token check); compiler protocol
    (forwarding). The full suite is 3747; the gallery is 96 on dev and the build.
- **D245 — 9b B5, part 1: the docs on qat/ui — the chrome, the landing page, a page per qat/ui folder** (owner's 9b prompt, 2026-10-28).
  - **Routes.** The landing page (design "Home v2") is `/`; the introduction (docs/README.md) moves
    to `/docs`; every other docs page keeps `/<slug>`, so no link in docs/ changes. The docs layout
    sits under the key `''` (it adds no path), which the router's flatten already allowed.
    `/README` redirects to `/docs`.
  - **The chrome (design "Docs v2").** A 56 px top bar on surface: the mark, the search button (⌘K
    or Ctrl+K, and `/`) opening qat/ui's `<CommandPalette>` with its new `filter` over the docs'
    search index (no query: every page by group; a query: the index's best sections, then the qat/ui
    pages by component name), the theme and the language; on the landing page the site's sections
    and "Get started" instead. Sidebar 240 on surface, the current page surface-2 with the 2 px
    accent bar; page column 680 for text, 880 for code; "On this page" 200 with "Edit this page" and
    "Report a problem"; where the page is (group / page). On a phone the sidebar is the design's
    bottom sheet behind "Menu" (Close, Escape, a followed link close it).
  - **The palette loads on first use** (`<Dynamic>` over a dynamic import); ⌘K is the site's own
    listener, the palette's is off (`hotkey={false}`). A page that never searches never pays for it.
  - **Code blocks (design "Code"), at build:** a bar with the file (a fence's second word, else its
    language), the line count and the reactive names, "Open in the playground", Copy; numbered
    lines (a CSS counter: never copied); highlight.js's classes, then Qat's: every macro call in its
    concept's colour (state, derived, load, effect), every name a `state`/`derived`/`load` declares
    coloured and underlined where it is read, with a legend. Hovering a name lights its reads and
    says "tip is state, read in 3 places" (a delegated listener, src/code.js). A blockquote is the
    design's callout.
  - **The landing page:** every number is read or computed at build, never typed — the runtime
    from `scripts/size/frozen.json` (4,135 B → "4.1 kB"), the server render's p95 from
    `benchmarks/scale/results/phase-9a-a1-server.json` (20.9 ms) with the app's size from
    docs/scale.md, migrate's coverage from `launch/out/numbers.json` (118 of 122, 97 %). Bill.qx
    is a real component the hero renders; the mode table adds its compiled gzip (540 B) to the
    gated runtime and resume sizes; the diagnostic block is `qat check`'s real finding on a real
    search box (`QX-EVENT-UNDEBOUNCED`); the .qx/.tsx pair is compiled at build and says "the same
    output" only when it is (298 B); "Comes from React" is `qat migrate` run at build. Copy in az
    and en (`landing.*`, static keys, so the build files them under the landing page's catalog).
    **Deviations from the design:** its sample code used a fictional API — the page shows the real
    files. "Built for the long run" keeps route budgets and "nothing leaves your servers" (vitals
    post to your own origin only; anything else throws) and replaces "codemods with every breaking
    change" — there is no `qat upgrade` yet — with "components you own" (`qat add`). The footer
    keeps its links; the theme and language are the top bar's (one of each per page). No version
    select (there is one version).
  - **qat/ui's pages: one per folder of the set** (41 — what `qat add <folder>` copies), each
    component in its own section with its props and events (custom-elements.json) and its tag,
    the folder's live example (src/ui-examples/<folder>.qx, the page itself, rendered at build and
    resumed) above its source (shown as it reads after `qat add`: `./ui/`), the `npx qat add`
    command, and the keys it answers (plugins/ui-keys.js: content, never in the site's code). The
    sidebar lists them under the qat/ui index while one is open; elsewhere the index (`/ui`) and the
    palette find them. VirtualList has no page: it is not one of the manifest's elements.
  - **What running qat/ui on server-rendered (static) routes found, fixed:**
    - **`routes.route()` on the server kept the first request's route** (a `computed` over a plain
      variable): every prerendered page after the first rendered with the first one's path (the old
      sidebar's `aria-current` had it too). It is read each time now; test in router `server-once`.
    - **`on:update:open={fn}` on a component compiled to `'on:update-open'`** (the gesture spelling
      the scanner uses for one-colon TSX names): the emit never reached it. The written name is
      used now; test in the events corpus.
    - **The stylesheet graph follows dynamic imports and the route table** (`page()`, `layout()`,
      `catch:`): a route's components load their CSS into the same page. Before, every class of a
      route-split app's components was `QX-CLASS-UNKNOWN` (863 in the docs).
    - **qat/ui:** `href` props are `QatHref` (`qat` now exports the type): with typed routes a plain
      `string` was `TS2322`; the manifest generator reads `QatHref` as an attribute type. The
      palette's ⌘K listener and Popover's outside press moved into `mount` (setup has no `window` or
      `document` on a server; Popover's panel renders while closed). The dates' and week's default
      locale is `pageLang()` in `_core` ('en' on a server). Toast's module-scope list is marked
      `qat-ignore QX-SERVER-GLOBAL` (toasts come from events, which happen in the browser).
    - `qat/on`'s `outside()` itself still reads `document` at setup: changing it would grow a
      frozen package. Decision for the owner below.
  - **Sizes (gzip).** The site's code 47.6 kB (35.4 when set; gate 45 → 50 kB): the landing page,
    the palette (lazy) and the chrome. CSS 10.8 kB (gate 8 → 12 kB). The gallery is gated on its
    own: 65.4 kB JS in 60 chunks (gate 90 kB), 31.6 kB CSS (gate 40 kB). First load per route: docs
    pages 50–56 kB, `/` 51.9 kB (gate 60); a qat/ui page carries the component it shows, so its own
    gate is 80 kB (the week view 72.7). **The first-load gates no longer count the router's viewport
    prefetch** (IntersectionObserver stubbed in those two tests): it is idle work after the load,
    and the landing page's links lead to different pages where a docs page's share one chunk — with
    it, `/` is 68.6 kB. Two savings on the way: `pageName` writes its key inline (a variable key
    gave its chunk the whole catalog: /play's first load 62.5 → 59.6 kB), and each page's table of contents
    moved from the page index into the page's own chunk, read by the docs layout's load.
  - **Owner decisions:**
    1. The first-load gates without viewport prefetch (above) — or keep counting it and trim the
       landing page's links.
    2. For 9c: `on:outside` (and `on:<event>(window, …)` event signals) on a server route — make
       them inert on the server in `qat/on`, paying the bytes of a frozen package, or keep it a
       component's job (`mount`).
    3. For 9c: `QX-SEO-CLIENT-ONLY` flags the controlled-prop mirror (`watch(props.open, (v) => (open
       = v))`), which the server renders from the prop: 17 false positives in qat/ui. And qat/ui's
       own English words (aria labels, "New event") are `QX-I18N-BARE-TEXT` in an app with
       catalogs: 134 warnings in the docs.
  - **Tests:** docs e2e 101 (site: the palette, the landing page, a qat/ui page, the phone sheet,
    Copy); docs unit 46 (code blocks; every folder has a route, an example and the manifest's
    props); router, compiler and schema tests as above.
- **D246 — 9b B5, part 2: `examples/admin`, Kassa's orders page from qat/ui** (owner's 9b prompt, 2026-10-28).
  - **Built as an app builds it:** `qat add button shell input select table badge avatar breadcrumb
    dialog list timeline toggle toast empty --qx --force` copies the components (and what they
    reach, and the theme) into `src/ui/` (ignored by git; the scripts and CI run it), then `qat
    compress` and `qat preview`. One route, `mode: 'server'`: the orders come from the route's load
    (`src/data.js`, a backend's answer in memory); `?q=` and `?status=` are `query()` signals, so the
    server renders the list a shared link asks for. In the browser: search, the status filter
    (`<Select>`), selection with its bar, the order's side sheet (details, history, a note, the
    courier toggle), cancel behind `<Confirm>`, the toast whose Undo puts the order back. On a phone
    the table is cards (qat/ui's Table) and the navigation a sheet behind Menu.
  - **Deviations from the design:** a row click selects it (qat/ui's Table); the order opens from
    its number and from the row's Open action. The phone's navigation is a bottom sheet (qat/ui's
    Dialog), not a left drawer. The date-range button, rows-per-page and paging are left out (eight
    orders). The sidebar's footer ("Kassa 4.0.2, 41.2 kB") is left out: a number nobody measured.
  - **What it found, fixed:**
    - **Dialog's `slot="actions"` never rendered.** Slotted content arrives as `slots.<name>` (the
      compiler's protocol since Phase 2, in the corpus); Dialog read `props.actions`. It reads
      `slots.actions` (or the `actions` prop) now, both surfaces; test in `dialog.test.ts`. The
      gallery's dialog had no buttons. docs/components.md documented the same wrong form (slot
      content "goes to the prop of that name"): corrected to `slots.name`.
    - **`qat check` saw `on:update:open` on a component as `update-open`** (QX-EVENT-UNDECLARED): the
      checker's usages use the written name too (D245's fix covered the output only). Test in the
      events corpus.
    - **Dialog `variant="side"`:** the design's 560 px panel the page's height at the right, a bottom
      sheet on a phone (CSS; the body shrinks so the actions stay on screen).
    - `qat add`'s "with …" line lists the whole batch's folders for each component, not each one's
      own reach: cosmetic, noted for 9c.
  - **Tests:** admin e2e 5 — without JavaScript (the server's list, filtered by the URL), the desktop
    flow end to end, the phone, axe (WCAG 2.1 AA) in light and dark on the page, the sheet, the
    confirm and the phone. In CI after the devtools cases.
- **D247 — 9b B5, part 3: the owner's review of D245/D246, Lighthouse on every page** (owner, 2026-10-28).
  - **Owner's decisions:** D245 accepted — the first-load limits exclude the router's viewport
    prefetch, and the report gives both numbers. D246 accepted — the site 50 kB JS / 12 kB CSS, the
    gallery 90 / 40; the 80 kB first load of a qat/ui page is **provisional**: re-measured in 9c with
    the example's source lazy-loaded (a component page should not need 80 kB). The design deviations
    stand (the landing page's honest claim, row-click selection, the bottom sheet on a phone).
    QX-SEO-CLIENT-ONLY's false positive on controlled props goes to 9c. **qat/ui's own English
    strings as a catalog (`@qat/ui/intl-en`, intl-az's mechanism):** estimated over a day (about 80
    strings — 15 bare texts, 26 default labels, the aria labels — across some 30 components and
    their twins, an az catalog, a key check, sizes and gallery tests re-measured), so it is **the
    first item of 9c**.
  - **Lighthouse, run 1** (67 routes × light and dark, Lighthouse 13.5, mobile, simulated
    throttling): 126 of 134 runs ≥ 95; `/ui/checkbox` 84, `/ui/disclosure` 85, `/ui/select` 87,
    `/ui/input` 94 in both schemes, each from layout shift (CLS 0.11–0.27).
  - **The cause, fixed in the toolchain: a server-rendered page linked only its route chunk's own
    stylesheet.** A component the bundler moves into a shared chunk (checkbox, input, select, the
    accordion: used by more than one page) keeps its CSS there; the page painted unstyled and
    shifted when the module loaded the sheet. `moduleMap` (server-build.js) now lists the
    stylesheets of every chunk the route's module imports statically, once each. Every server and
    static app gets it. Test: `server-css.test.ts`. Those four pages: CLS 0, 95–97.
  - **Run 2, every page again** (results/lighthouse.json): 142 of 144 runs ≥ 95 (72 routes now);
    accessibility, best practices and SEO 100 everywhere; performance median 97. **Under 95:
    `/ui/week`, 84 in both schemes (CLS 0.238).** `/ui/grid` dark passes at 95 with CLS 0.10.
  - **Why: a server renders no style.** D132 keeps inline styles out of server HTML (the site's CSP
    is `style-src 'self'`), and `style:` bindings are applied through the CSSOM when the page
    resumes. A component whose layout comes from `style:` — the week view's height, columns and
    event positions; the grid's height and column widths; the slider's thumbs — is laid out without
    them until then, and moves. Not fixed in B5: the fix is the framework's, and the owner's call
    (below).
  - **Owner decision:** how a server-rendered page carries `style:` values under a strict CSP.
    Recommended: the server collects them into one stylesheet per page — `[data-qs="n"] { top:
    96px }` rules, the elements marked — linked as a file in a static build (`style-src 'self'`
    holds) or inline with the request's nonce in server mode, removed once the page resumes; as its
    own entry point with its own limit (`@qat/server` is frozen). Until then a component can keep
    its default layout in CSS (the week view's 7 columns and 384 px), which helps only when the app
    uses the defaults.
- **D248 — 9b B5, part 4: a server-rendered page carries its `style:` values; test servers on picked ports** (owner, 2026-10-28).
  - **Owner's decisions:** Lighthouse accepted (142/144); the shared-chunk CSS fix (D247) is a
    server/static bug, every app had it. `/ui/week` done now, before B6, as proposed: the server's
    `style:` values in one per-page stylesheet, removed after resume, a new entry point, no byte in
    `@qat/server`; gates — `/ui/week` ≥ 95, DataGrid CLS 0, Slider CLS 0, `style-src 'self'`
    unchanged on the static site, pages without `style:` values byte-identical. Every server a test
    starts on a port the system picks.
  - **`@qat/server/styles`** (new entry; limit 4.5 kB with the render core it reads, measured 4.18;
    `@qat/server` and every frozen package unchanged). It records the elements a pass gives a style
    (the `SNode.style` getter, per pass), and after it (`ext.done`, beside `@qat/server/form`'s:
    either order) marks each element still in the page `data-qs="n"` with one rule,
    `[data-qs="n"]:not([style]){top:432px;height:72px}`. **Removed after resume without a byte in
    the browser:** resuming sets the styles through the CSSOM, which gives the element a `style`
    attribute, so the rule stops matching by itself (resume's own head clean-up runs before the
    first pass applies styles: too early). Values with `;`, braces, `<`, `\` or `url(` are left to
    the browser.
  - **Never inline, so `style-src 'self'` holds:** a static page's rules are moved by `qat compress
    --static` to `assets/qs-<hash>.css` (linked with its integrity); a server's handler is wrapped in
    `withStyles`, which links `/__qat/qs/<rules>.css` and answers it itself — the rules base64url'd
    in the URL (no state: any instance answers), served only when they have exactly the shape it
    writes, so the endpoint can serve nothing else (tests: arbitrary CSS and a `url()` beacon are
    404). Rules over 6,000 bytes are dropped (the page behaves as without the module). **Deviation
    from "server: nonce inline":** an inline `<style nonce>` broke the shop's server-mode CSP test —
    `qat preview` and the default csp.json policy have no per-response nonce, so the block was a
    violation. The `<style>` the handler writes still carries the nonce placeholder, for a server
    that replaces nonces and does not wrap its handler.
  - **What the build writes:** every server preamble imports it; the node entry and both edge
    adapters wrap their handler (`withStyles(…, { base })`).
  - **Gates:** `/ui/week` 97 light / 97 dark (was 84); `/ui/grid`, `/ui/slider` and the other five
    pages with `style:` values CLS 0 (96–97); `style-src 'self'` unchanged and no inline style on the
    static site; of the docs' 73 pages the 65 without `style:` values are byte-identical (hashes
    compared before and after), the 8 with them gain a link and `data-qs`.
  - **Found on the way, fixed:**
    - **The week view loaded the date pickers' stylesheets** (input, select, listbox, menu, date) for
      three helpers: `add`, `format`, `iso` are in `date/days.ts` now (no stylesheet; `date.qx`
      re-exports them). `/ui/week` links 3 stylesheets instead of 7.
    - **`qat compress` gave the az registry import only to compiled components** (`.qx`, `.tsx`);
      `qat dev` gives it to every module of the app. A plain module that reads `__qat_intl` gets it
      in a build too now.
    - **The program-graph job read the route tables outside its retry** (`routeChunks`, the chunks'
      lazy value): when an incremental build's chunks changed and the route table had not, the build
      failed with "Symbol(missing)". Both reads ask for what they lack now. Test: a module two
      pages start sharing, incremental build byte-identical to a clean one (it failed before).
  - **Ports:** `scripts/test/free-port.mjs` picks a port (port 0) once per run and keeps it in the
    environment (Playwright's workers inherit it). Converted: every single-server Playwright config
    (admin, build-targets, devtools-cases, docs, lib-react, playground, plugins, report-cases,
    router-cases, shop and its devtools config, ssr, ui-gallery, vitals-cases), bundle-cases (its
    three servers), the docs-commands test (`--port 0` on every dev and preview command — it passed
    with a leftover process on 5173), devtools-build's generated configs. **Not yet: federation (three
    configs) and workerd** — their ports are in the apps' own configuration (the shell's
    `qat.federate.js` remote URLs, build.js) and in the specs' URL checks; next.
  - **Measured near the gate:** qat/ui pages score 95–97 (FCP about 2.0 s against the docs' 1.5 s:
    each links its components' stylesheets); `/ui/date` dark measured 94 once, 97 and 96 on re-runs.
    The 9c re-measure (D247) covers it.
  - **Tests:** server `styles.test.ts` 7, toolchain `static-styles.test.ts` 3, the incremental graph
    case; e2e green — docs 121, admin 5, ssr 13, gallery 96, shop server and static 25 each (its CSP
    test included), workerd 10, bundle-cases 5.

- **D249 (2026-10-28) — 9b B6: the editor and the diagnostics speak one template, in English and
  Azerbaijani.**
  - **Template:** every code's registry entry is `[severity, sentence, fix line]`. Rendered
    (`renderDiagnostic(d, locale)`): line 1 `QX-CODE` and one sentence — what, where, the
    consequence; line 2 `→` and the fix-its' titles joined by ` · ` (the registry's fix line where a
    diagnostic has none of its own). Sentence case, no final period, no "!", no "error:" prefix. A
    location (where a block opened, the file that declares a component) is a related location
    (`Diagnostic.related`, LSP `relatedInformation`), never written into the sentence. A diagnostic
    carries its placeholders (`args`), so any locale renders it from them.
    Reason: one shape for every surface (terminal, LSP, `--json`), and agents get the action without
    parsing prose.
  - **Azerbaijani catalog** (`messages-az.ts`, every code). The LSP renders in the editor's locale
    (`initialize` params: `locale`); `qat check` in English. Lint (`diagnostics-templates.test.ts`):
    both catalogs have every code, the same placeholders, the sentence rules; a snapshot of every
    code rendered in both locales — a changed message is a reviewed change.
  - **`qat check --json`: new optional field `action`** — the rendered `→` line. Additive to
    `check/v1` (no `additionalProperties: false`, required set unchanged). Reason: the remedies that
    lived inside messages (`use store.scoped(…)`) moved to the fix line; JSON readers keep them.
  - **QX-SNAPSHOT (new, warning):** `const x = <an expression reading state/derived/a prop>` in
    setup, then shown in the template or read in an effect, is read once. Fix-it: `let x =
    derived(…)`. Not reported: functions, values read only in setup, `.tsx` (reads are explicit),
    `qat-ignore`. Corpus: 11 cases including the fix-it round trip.
  - **Hover cards** (`@qat/language` `cards.ts`): name in mono · kind, a facts table, at most one
    code block, footer `Open · Explain · Docs`; Explain is a trusted `command:` link. **Inlay hints:**
    `· text`, ≤ 24 characters, one per node — the reader count on a reactive value, the source
    locale's text after `t('key')`. **CodeLens:** above a component `n readers · explain` (server);
    above a route in `routes.js` `mode · chunk size · budget` (extension, from `dist/report.json`).
  - **VS Code extension:** concept decorations in the docs' palette (state, derived, load, effect,
    error; weight 500; light and dark), gutter marks for an island's page and an `invariant(…)`,
    each switchable (`qat.decorations.*`); Explain webview (`qat.explain`) on qat/ui's tokens, badge
    and table styles, CSP `default-src 'none'`, no scripts.
  - **Deviations (to decide or 9c):**
    - `@qat/eslint-plugin` keeps the `code: message` one-line form (ESLint's own report shape).
    - Phrases computed into placeholders (e.g. "starts a request") stay English inside az messages.
    - Inlay categories not added: folded static, cache key, island (only reader count and i18n text).
    - CodeLens `golden states` omitted (needs the snapshot runner's index; 9c); the
      "unmodeled rule" gutter mark not added (no source of truth for it yet).
    - Devtools panel not restyled as a drawer; the extension README's screenshots not taken and
      its text not rewritten (screenshots need VS Code running on the owner's machine).
  - **Tests:** compiler 1330 + template lint over every code (2 × codes) + snapshot; language 167
    with `lsp-cards.test.ts` (shop: hovers are cards, hints ≤ 24, CodeLens); vscode
    `surface.test.ts`; whole suite 4311 passed. Sizes: no runtime change, frozen packages unchanged.

- **D250 (2026-10-28) — 9c A1: no test server on a fixed port.** Federation (three Playwright
  configs) and workerd now pick every port (`examples/federation/ports.js`,
  `examples/workerd/ports.js`, over `scripts/test/free-port.mjs`). The ports reach the apps through
  the environment (`QAT_TEST_PORT_FED_<APP>`, `QAT_TEST_PORT_WORKERD_<NAME>`): the shells'
  `qat.federate.js` and `build.js` read them, and keep their documented ports (4301–4304, 4393)
  when run by hand. The specs build every URL from `origin(app)`; the docs' robots.txt check reads
  the site URL from `prerender.mjs` (`SITE` is a site address, not a server). **Gate**
  (`scripts/test/ports.test.ts`): no literal port in any test, e2e spec or Playwright config.
  Eight unit-test files are listed as exempt, each with its reason: their URLs with ports are data
  no socket binds or reaches (a stubbed fetch, a parsed argument, the Vite port `migrate` converts).
  Reason: the owner's rule is about servers a leftover process could block; rewriting data URLs would
  test nothing more. The gate also fails if an exempt file stops having a port, so the list stays
  true. Runs: federation 15 passed + 1 skipped (devtools runs in its own config), dev 6, devtools 1,
  workerd 10.

- **D251 (2026-10-28) — 9c B1, first two debts (pulled ahead of A2; owner accepted the order):
  qat/ui's own words, and QX-SEO-CLIENT-ONLY on controlled props.**
  - **Words.** Every user-facing string of a qat/ui component (80: labels, aria-labels, defaults,
    status text) goes through `say('key', 'English', vars?)` in `_core` — the registry's word for the
    page's language (`__qat_intl.<lang>.words`), else the English written at the call, `{name}` holes
    filled. English stays in the components: zero bytes for an English app (owner: accepted). The
    lint sees no bare text in library code, because the text is an expression with its catalog key.
    `@qat/ui/intl-en` is the catalog only, generated from the components' say() calls by
    `scripts/words.mjs`. The toolchain never imports it (owner: accepted as catalog-only).
    `@qat/ui/intl-az` gains `words`, every key, the same holes; it replaces a word, never adds one.
    Test (`words.test.ts`): en.js is up to date, every .tsx twin says the keys its .qx says, az has
    every key with the same holes, say() on an az / other page. On the docs site, library bare text
    30 → 0. The site's own 103 remain: the rest of the 134 → 0 gate, later in B1. Sizes: every
    component within its limit (Table own 1,706 B, WeekView 1,678 B); frozen packages unchanged.
  - **QX-SEO-CLIENT-ONLY.** A `watch(src, (v) => (x = …))` whose write is the state's initial value
    with `src` as `v` (`let x = state(!!props.open)`, `x = !!v`) mirrors a prop: the server renders that
    value, so it is not reported. Text comparison, whitespace ignored; anything else is still
    reported. Corpus: four mirrored forms not reported, three near-misses reported. Tabs' width
    measure (`fit`, filled in mount) carries a `qat-ignore` with its reason (the server renders every
    tab, which is what a crawler should see). Library diagnostics on the docs site: 0.
  - **Template second locale: `az`** (owner): qat/ui has its words there.

- **D252 (2026-10-28) — 9c A2 (9b B7): `qat init --template admin | shop | docs`.**
  - **What a template is:** a whole app in `packages/toolchain/templates/<name>/`. Placeholders in it
    are `__APP_NAME__` (the directory's name in title case: the brand until yours), `__app_name__`
    and `__QAT_RANGE__`. `_gitignore` is written as `.gitignore`, because npm drops a package's
    dotfiles. `init` adds `.github/workflows/ci.yml` (`qat check`, then `qat compress`), AGENTS.md
    and CLAUDE.md. It copies the qat/ui components with `qat add` (`TEMPLATES` in init.js), so
    they are the app's own code. The app keeps `@qat/ui` as a dependency only for `@qat/ui/intl-az`.
  - **admin** (from examples/admin): the orders page with every text as `t('key', 'English')`.
    The sample data is neutral, and the mark and favicon are placeholders. Its routes are
    `'island'`, not `'server'`: on a server route `check` warned QX-SERVER-INTERACTIVE (avatars and
    the timeline resumed for nothing), and island keeps them HTML.
  - **shop** (examples/shop, stripped, on qat/ui): a TopBar layout with the cart's count, the
    front page and products as Cards, product pages, a cart (`store`, persist local), a checkout on
    `form()` with qat/ui's Field, and done. The catalog is `'island'`; cart, checkout and done are
    client pages. The checkout's inputs carry an aria-label beside the Field's label, because
    QX-A11Y-LABEL does not see the label across the component. B1's `<Field name>` replaces both.
  - **docs** (a stripped docs site): `content/NN-slug.md`, rendered by a local plugin
    (markdown-it 15.0.3, already pinned in the repo, raw HTML off). The file name gives the order and
    the address, and the first page is `/`. It has a sidebar, "On this page", previous and next,
    ⌘K search through qat/ui's CommandPalette, a phone sheet, and `'static'` pages
    (`compress --static`).
  - **i18n:** `en` holds every key, from the code's defaults (`qat i18n extract`). `az` is the
    second locale with every value `TODO` (owner). A language menu sits in each top bar.
  - **Compiler:** QX-HTML now honours `qat-ignore` (the docs page inserts its own build-rendered
    Markdown). Corpus case added.
  - **Gate, measured** (`templates.test.ts`, 15 tests): for each template, `qat check --json` has 0
    diagnostics; `i18n extract` has nothing to add, en has no TODO and every az value is TODO; no
    placeholder is left and the favicon is not Qat's; `qat compress` builds it (docs statically).
    `qat init` → first page in Chrome took admin 2.6 s, shop 1.9 s, docs 1.7 s. That is without
    `npm install`: the test links the workspace packages offline, and on the CI runner the install
    comes on top of these seconds.
  - **Not yet:** Lighthouse ≥ 95 on each template's first page. It is a gated number, so it waits
    for the owner's go on a quiet machine.

- **D253 (2026-10-28) — the core did not shrink: two measurements, both kept.** The 9b report quoted
  `core 3.93 kB of 4.06 kB` from `qat compress`'s summary line. That line is not the frozen-core
  measure:
  - **The frozen core** (size-limit, `pnpm size`, `scripts/size/frozen.json`): `qat` core 4,135 B of
    4,150 B, as in Phase 8, unchanged to the byte. This is the gated number, so the limit stays.
  - **`qat compress`'s line:** first, the core trimmed to the units this one app uses (the template
    apps: 3.90–3.94 kB). Second, the full core as compress builds it (Rolldown's minifier, Node's
    gzip: 4.06 kB). That is a different bundler and minifier from size-limit's, so it is ~75 B
    lower for the same code.
  Reports quote the size-limit number for the core. Where they quote compress's per-app trimmed core,
  they name it as that.

- **D254 (2026-10-28) — 9c B1: the docs site without bare text, `<Field>`, QX-FOR-KEY-FOCUS, and an
  index a key can read.**
  - **Docs: QX-I18N-BARE-TEXT 134 → 0** (the gate). The library's 30 went in D251. Of the site's own
    103:
    - the chrome (the qat/ui page layout and index) goes through `t()`, with en and az;
    - brand names carry `i18n-ignore`;
    - the live samples (src/ui-examples, home/Bill.qx) carry `i18n-ignore` on the element holding
      the text. The site shows a sample's source without the mark (`shown()` in plugins/docs.js):
      the mark is the check's and never reaches the output, so the source shown is the code that
      runs.
    The site's nine QX-HTML warnings are ignored where they stand, with the reason (its own
    build-rendered HTML). Left on the docs site, not gated: QX-SERVER-INTERACTIVE 48 (its `<Doc>`
    pages), QX-SEO-CLIENT-ONLY 2, QX-EVENT-UNTHROTTLED 1.
  - **`<Form>`, `<Field>`** (`qat/ui` `form/`, 67 components). `<Field name label help?>`:
    - the label, the control, the help or the error, and the required marker, bound to
      `f.field(name)`;
    - the control is an `<input>` whose type, required and limits come from the schema or the
      contract (f.field sets them), or the one control given as its child (`<textarea>`, `<select>`);
    - it is bound by `of={f}` or by the `<Form of={f} submit>` around it (context: `@qat/form` is
      frozen and cannot provide).
    Own sizes: Field 415 B, Form 368 B. Tests in both surfaces over a real form() (the source on the
    same runtime). It is in the gallery (axe, keyboard) and the docs (`/ui/form`).
    Uses:
    - the shop template's checkout: `<Form>` replaces the aria-label workaround (D252);
    - examples/admin: the note is a form() with `<Form>`;
    - examples/shop's checkout: `<Field of={f}>` inside its own `<form on:submit>`. The program
      graph, devtools and repro tests read that structure, so it stays.
    The shop copies `form/`, `input/` and `_core/` into src/ui and commits them (the code is the
    app's). It maps the tokens they read to its own palette in global.css; the copied theme is
    unused and ignored. Its esbuild build collects the components' CSS into dist/src/ui.css.
  - **QX-A11Y-LABEL:** a control given to a component with a `label`
    (`<Field label><textarea /></Field>`) is that component's to label.
  - **QX-FOR-KEY-FOCUS (warning, .qx).** It fires on a `{for}` over values (no key, or
    `key={item}`) whose row both holds a focusable element and changes its own value in place:
    it writes `list[…]`, or it edits a control bound to the value itself. A list of distinct values
    that rows only add or remove is keyed right by value and not reported. With every focusable
    row reported instead, qat/ui had 26 false findings; now it has 0.
    Fix-it: `{for (const [i, x] of entries(list))}` with `key={i}`. Corpus 14, including the
    OTP-cell round trip: before the fix the edited cell loses the focus, after it keeps it.
  - **Found by that fix-it, fixed: an index key was broken.** `entries()` with `key={i}` compiled
    to a key function that read `i` out of scope. `list()` now calls `key(item, index)`
    (`vals.map(key)`), and the compiler passes the index when the key reads it.
    **The core shrank 4 B: 4,135 → 4,131 B.** The frozen ceiling is lowered to the new size: the
    core's size-limit limit is now `4131 B`, `frozen.json` has core 4,131 and package 6,486
    (6,489 before). Freed bytes are not a budget (owner).
  - **Docs site JS:** 49.5 kB of 50 (the chrome's messages). `@qat/form` is counted with the gallery:
    only the Form example imports it.

- **D255 (2026-10-28) — 9c B1 closed: the remaining debts.**
  - **Azerbaijani phrases.** Every computed English phrase a diagnostic passes as an argument now
    goes through `phrase(template, args)`: 50 in the compiler (the modifiers' reasons, the
    forwarding and signal rules, the macro argument expectations, the SEO and server-global
    remedies, the policy hint) and the 5 modifier parameter descriptions. A diagnostic keeps them
    (`phrases`), and `render(d, 'az')` says each from `AZ_PHRASES`. A test finds every phrase()
    in the source and holds the catalog to it: every phrase, only those, the same holes. English
    output is unchanged.
  - **`on:outside` and events as signals set their listeners in the mount phase**, on every route.
    The client runs mount synchronously after insertion and before paint, so no user event is
    missed. A server render never runs mount, so it never reaches for `window` or `document`.
    Event signals compile to an inline helper over `listen()` and `onMount()`
    (`_on$(() => window, …)`; the target is read when the listener is set), so qat/events is
    unchanged to the byte. Tested: a server render in a node environment, with no `window` and no
    `document`; in the browser, the signal follows its event and on:outside closes.
    Not covered: `.tsx` code that calls `listen()` itself, which is explicit there.
  - **D210 in plain modules.** `instrument()` (dev, `--report`, repro) now also carries an event
    across each `await` in the app's own plain modules (`__qat_hot.w(__qat_hot.k(), await x)`), and
    into each iteration of a `for await` (an inline `__qat_pair` on the first line, so lines do not
    move). Package code is never instrumented: a package resolves no @qat/devtools, and the first
    attempt broke the `--report` build that way. Tests: two overlapping clicks through a store's
    async function, each write under its own click (it fails without the instrumentation); a
    `for await` loop's writes under the click that started it; compress output has no `hot.w(`,
    `hot.k(` or `__qat_pair`.
  - **graph.json:**
    - **an inject reads the value provided.** A `provide(T, value)` records its value: a store or
      signal by name, or the store a factory call makes, as in `provide(View, viewStore())`. At
      link time, each inject of T gets `reads` to it. On the shop:
      `List.inject:View → src/stores/view.js#viewStore`.
    - **type-derived value domains**, from the types written in the file (no type checker in
      compress):
      - props from their declared types, following this file's interfaces and aliases; an
        optional prop adds `null`;
      - a state started from a prop, a comparison or a negation (`!!props.open` → boolean);
      - a conditional of literals: widened to its kinds for a state, as TypeScript types a `let`
        (`state(0)` → number), kept as literals for a derived;
      - `a ?? b`: a's members with b in place of null.
      Imported and named-elsewhere types stay opaque.
  - **qat/ui pages' first load: the gate is the measured 63 kB** (was a provisional 80). Measured:
    /ui/date 62.5 kB (its calendar brings the select and the listbox); every other qat/ui page is at
    53.7 kB or less. **Target 50 kB not met.** What was tried:
    - The source block and the manifest tables are not in the first-load code: they are static
      HTML. Their copy sits in the resume state (12.6 kB raw on /ui/date), which counts as document
      bytes, so lazy-loading them does not move the gated number.
    - `island` mode for the qat/ui routes added 4 kB, and the state stayed the same: route data is
      serialized whole.
    A real cut needs per-component lazy resume, or route data split by use. Proposed for Phase 10.
  - **qat/ui's check test runs on a copy of the gallery** (test/.out). It used to rewrite the
    gallery's `src/ui` while the prettier suite read it, and the full run raced (two prettier
    failures, green alone).

- **D256 (2026-10-28) — the owner's B1 acceptance: where the 50 kB goes, and where a domain comes from.**
  - **Phase 10b, recorded here** (ROADMAP.md is generated from the prompts): route data split by
    its reader, from the graph, so a page resumes only the data its interactive parts read. It goes
    alongside cross-component constancy, and its gate is **/ui/date's first load ≤ 50 kB** (62.5 kB
    now, D255). Not Phase 10.
  - **`domainSource` on graph nodes** (graph v2 schema, additive): `'file'` for a domain from the
    types written in the file — what every compile (and `compress`) knows; `'checker'` for one from
    the TypeScript checker, with imported types resolved. `qat check --explore` (B6) has the checker
    and writes checker-derived domains; compress keeps the file-local ones. Every node with a
    `domain` now says `domainSource: 'file'`.

- **D257 (2026-10-28) — 9c B2: reactive-graph tests, `qat/test`, and `qat test`.**
  - **Where it lives: `@qat/test`** (JavaScript with JSDoc and .d.ts files, no build step). `qat
    test` and its plugin resolve `qat/test` to it. It is not an entry point of `qat`: `qat` is
    frozen, and its "all entry points" size is gated. It is never shipped to a browser: it is
    imported only by tests, and only the test transform names its counter.
  - **What an action updated:** a MutationObserver on the document body counts text, attributes and
    children. The records a delivery hands the callback while the test awaits are kept: happy-dom
    delivered them during a `setTimeout` and `takeRecords()` came back empty — found by its own
    test. A form control's `value` and `checked` are compared before and after, because a binding
    writes them as properties and no record says so. The control the user acted on is not counted
    for its own value.
  - **What a target is, and how a failure reads:** a target is a selector, a bound node's name in
    the graph, or an element. A failure lists `+ updated, not expected` and `- expected, not
    updated`, each with its graph id: components compile for a test as a recording build, and
    `@qat/devtools` gains `idsOf(el)`, which takes devtools from 6,918 to 6,950 B of its 7,000.
  - **Effects:** the test transform imports a component's `effect`/`watch` from `@qat/test/counter`
    (qat's own, each run counted), on the same line, so the lines do not move. The runtime does
    not change.
  - **Mocked calls, the sequence, messages:**
    - `render(C, props, { mock: { api } })` makes each function wait for
      `resolve('api.pay', v)` or `reject(…)`; the mock is undone at unmount.
    - Each action is a sequence v1 step (event, response, navigate, unmount); `r.sequence()`
      validates against the schema and is what `qat replay` and `qat repro` take.
    - `messages()` answers qat/i18n's dev catalog request, and `qat test` compiles the app's
      `locales/` for it.
  - **`qat test [dir] [--watch]`**: Vitest from the app (`vitest`, `happy-dom` and `@qat/test` are
    its dev dependencies), with the plugin and no config file. A project's own vitest.config is
    honoured; the plugin is then added to it. Tested on a fixture app: a pass exits 0, a failure
    exits 1 and prints the diff.
  - **Corpus:** 69 cases, one for every qat/ui component (open, close, select, type, or a prop that
    changes), each exact; 5 on examples/shop (a like with its effect, a search, the view toggle, a
    line removed, a store change from outside); and 7 tests of qat/test itself.
  - **Found by it, fixed:** choosing a day in `Calendar` (and so `DatePicker`) rebuilt the whole
    month: 6 rows and 42 cells re-created, because the grid was derived from the focused day. It
    is now derived from the month. A day click updates its two buttons and their two cells.
  - **Docs:** docs/testing.md, the reactive-graph section; B7 adds the rest of the family.

- **D258 (2026-10-28) — 9c B3: golden state tests.**
  - **`golden(Component, { props, states, extra, limit, mock, answers })`** in `qat/test`. Its
    dimensions come from the program graph's value domains:
    - each `state` with a finite domain (boolean, a union's members, null);
    - each prop not given whose declared type is finite (D255's type-derived domains);
    - each mocked call as pending, answered or failed.
    `{if}`/`{switch}` branches follow from those values; a branch that depends on data
    (`items`, a tab's id) needs explicit `states`. Combinations are taken in order up to `limit`
    (64, with a warning that names the total). Each is rendered on its own, its state set through
    the devtools registry (`restore(patch(id, v))`), and its normalized DOM held to a snapshot named
    by the state: `Dialog {"shown":true,"prop:variant":"side"}`. A change fails per combination.
    `qat test --update` (Vitest's `update`) accepts.
  - **How it knows the states:** the test transform compiles with the program graph and appends
    the file's nodes (kind, domain) to a test-only registry. It also gives each component its graph
    id (`X.qatId`), because the recording wrapper hides the name. A first attempt put `qatId` in
    @qat/devtools/hot: 6 B over its 7,000, so it moved to the test transform; devtools is unchanged.
  - **qat/ui:** all 67 components (69 cases), **955 states**, in
    `packages/test/test/__snapshots__/ui-golden.test.ts.snap` (870 kB). Deterministic: a second run
    writes nothing. Normalized: no generated ids (`menu-#`), no scope attributes, no markers.
    Components whose states are data-driven, or that have no state (Breadcrumb, Kbd, Timeline, …),
    have the one state their props give.
  - **CodeLens `golden states (n)`** (deferred from 9b B6): golden() writes
    `node_modules/.qat/golden.json` (component → test, snapshot file, count); the language server
    adds the lens above a component listed there; the extension's `qat.golden` opens the snapshots.
  - **Found on the way, fixed:** the CodeLens provider is called with an embedded document URI that
    holds the source's file URI, encoded twice. `pathOf()` now decodes it. Before this, Explain from
    the CodeLens got a broken path, `/file%3A%2F…` (B6's lens).
  - **Docs:** docs/testing.md, golden section.

- **D259 (2026-10-28) — 9c B4: `qat check --impact <base-ref>`.**
  - **Both sides built, compared:**
    - the base in a git worktree, and the head in the working tree or `--head <ref>` (another
      worktree);
    - each built by `qat compress`, `--static` when the app's adapter is static;
    - a worktree gets the checkout's `node_modules` and the packages' `dist` linked (neither is in
      git).
    A toolchain that lives in the repository (this monorepo) runs at each ref from its own sources.
    A change to it is part of the change, and the gate is one. An app outside it uses its installed
    toolchain.
  - **What it reports:**
    - per changed file of the app, from the head's graph (@qat/graph): the components it declares,
      the components and routes that render them, the components that hear its emits, the readers
      of its signals, store fields and loads, its importers, and the federation exposes that import
      it;
    - per route, from the two report.json, the chunk set by name (hashes stripped) and the gzip
      size, when either changed;
    - per page of a static build, the stylesheets, module preloads and scripts it links;
    - the changed files outside the app (toolchain, packages).
    Markdown for a PR comment, or `--json` (`{ schema: 1, base, head, app, changed, outside, files,
    routes, pages }`).
  - **GitHub Action:** `.github/actions/impact`, a composite. It runs `qat check --impact origin/<base>`
    and keeps one comment, found by its first line and edited on each push.
  - **Gate, met:** on this repository's history, the shared-chunk CSS fix (b8fb243, a toolchain
    change, D247) names **33 docs pages** whose links it changed — every qat/ui page whose component
    sits in a shared chunk, among them the four Lighthouse measured shifting (/ui/checkbox
    `checkbox.css`, /ui/disclosure, /ui/select, /ui/input). A page without qat/ui components is not
    named, and no page lost a link. Both builds take about 4 s. The test skips when the commit is
    not in the history (a shallow clone).
  - **Test on an app of its own** (its own git repository):
    - a changed component: it is rendered by both pages;
    - a module signal: its reader is the component it is passed to, where the graph says it is read;
    - a route whose chunks changed.
  - **Docs:** docs/testing.md, impact section.
- **D260 (2026-10-28) — 9c B5: `qat migrate --map`, the React state flow before the conversion.**
  - **What it reads** (oxc, statically; nothing of the app runs; tests, stories and `.d.ts` skipped):
    - components (PascalCase functions returning JSX, `memo`/`forwardRef` wrapped);
    - Contexts with their providers (`<X.Provider>`) and consumers: `useContext(X)` and also a
      custom hook that reads it (`useTheme()` → `useContext(ThemeState)`, followed through the
      hook's own calls);
    - Redux slices (`createSlice`) and their readers (`useSelector`, `useAppSelector`, `useStore`,
      `useAppState` selecting `s.<slice>`);
    - each `useReducer`, and each prop as passed from component to component.
    Imports resolve relative, by `baseUrl`/`src/`, with index files and the four extensions.
  - **What it proposes** (one rule each; the thresholds are the defaults the prompt left open):
    - **store:** Contexts provided by the same component, or each with ≥2 consumers sharing ≥50% of
      them (Jaccard) → one `store()`. Never safe: how a Context's value is built (a reducer, a
      memo) decides the store's shape.
    - **provide/inject:** a prop passed down ≥3 levels (origin → … → the leaf that reads it) by
      components that only pass it on. Safe only when all of these hold:
      - the same name all the way;
      - each forward is `x={x}` with destructured props;
      - each component in between has one parent, so no other caller loses the prop.
      Paths below different origins that are the same path are one proposal, unsafe.
    - **state:** a `useReducer` whose state and dispatch are not passed to a component (an element's
      own handler is fine) → component `state`, safe. A slice read by one component → `state`,
      unsafe: its actions may be dispatched elsewhere.
  - **Output:** Markdown (proposals with linked files, a Mermaid `graph LR` of renders, Context and
    prop edges) or `--json` (`schema: 1`).
  - **`--apply-map`:** the safe proposals, on the React source, then the conversion. All edits are
    gathered first and applied once per file, because several proposals touch one element, one
    pattern or one file. A prop passed down becomes `src/qat-map/<Prop>Context.ts`:
    - the origin wraps the element it rendered in the Provider;
    - the components in between drop the attribute and the destructured name (the original
      separator is kept);
    - the leaf reads `const x = useContext(XContext)`.
    migrate then makes these `provide`/`inject`. A local useReducer needs no edit: migrate already
    converts it.
  - **Found by the fixture, fixed in migrate (not only the map):** a hook statement followed by more
    code on its line (`const [n, d] = useReducer(r, 0); return …`) lost its `;`, and the output did
    not parse. The `;` is now kept when code follows on the same line.
  - **Corpus** (third-party; data in the scratchpad; read, never installed or run):
    - Conduit, angelguzmaning/ts-redux-react-realworld-example-app cb39756 (2022-02, MIT);
    - HospitalRun/hospitalrun-frontend c45aa100 (2022-02, MIT, 31.9k lines);
    - JordanKnott/taskcafe frontend 998db2a (2022-09, MIT, 30.1k lines).
    Results (benchmarks/migrate/map-*.json, `node benchmarks/migrate/map.mjs <dir>`):
    - Conduit: 42 components, 0 Contexts, 8 slices; 3 proposals (single-reader slices), 0 safe;
      25 ms; migrate 97.0%.
    - HospitalRun: 99 components, 4 Contexts, 6 slices; 4 proposals (2 State/Update Context pairs
      provided together → store, 2 slices), 0 safe; 104 ms; migrate 89.4%.
    - Taskcafe: 187 components, 2 Contexts; 5 provide/inject proposals (3–4 levels), 2 safe. Both
      were applied on a copy: it still parses, and migrate yields provide/inject. 120 ms; migrate
      86.5% before and after.
  - **Deviation:** the coverage number does not move on the corpus. The safe proposals change the
    shape (fewer props passed down), not what migrate can convert. The win is in the converted
    code, not in the percentage.
  - **Test:** packages/toolchain/test/migrate-map.test.ts. A fixture app with each proposal kind:
    - a Context pair provided together, and a pair sharing consumers;
    - a consumer reading through a custom hook;
    - a safe 3-level prop: applied, no longer proposed, and migrate yields provide/inject;
    - a local useReducer;
    - a single-reader slice;
    - the Markdown with Mermaid, and the JSON schema.
  - **Docs:** docs/migrate.md, "The state flow first: `--map`".
- **D261 (2026-10-29) — 9c B6: `invariant()` and `qat check --explore`.**
  - **`qat/invariant`, a new entry: 49 B gzip** (limit 60 B, measured as `import { invariant }`).
    - It holds no checking. It hands the rule to whatever checks it, through
      `globalThis.__qat_invariant` (lowercase: a `__QAT_*` name is a core unit flag):
      - `qat dev`'s client asserts it after each change, once the handler has returned (not between
        two writes of one handler), as QX-INVARIANT in the overlay and the console;
      - qat/test checks it after each action and throws QX-INVARIANT;
      - `explore()` evaluates it after each step.
      With none of them, it does nothing.
    - Not in "qat package, all entry points" (frozen, 6,486 B): dev-only, never shipped.
    - Core 4,131 B, unchanged; no frozen package grew.
  - **The macro** (`invariant` joins the reserved names; its import from qat/invariant is the macro
    in .qx and .tsx):
    - kept (dev, `invariant: true` — qat/test's compile): `invariant(() => cond, message,
      'file:line Component')`;
    - a build drops the statement and the import. The compress grep test on the shop finds no
      rule, no `__qat_invariant`, nothing of qat/test.
    - Only as a statement in a component body or at module scope (a store's rule), else
      QX-MACRO-PLACEMENT; QX-MACRO-ARGS otherwise.
    - In the condition: `now()` is `Date.now()` (the clock the explorer controls), and a load's
      `pending` is its `loading` (@qat/load is frozen; `startedAt` it does not keep, so it is
      unmodeled).
    - `meta.invariants` lists each rule with what it reads that is unmodeled.
    - In a plain .js store, the condition is passed as a function by hand.
  - **QX-INVARIANT-UNMODELED** (warning), never silent: the condition reads the outside world
    (`document`, `localStorage`), a plain variable, or a call of the component's own function — it
    runs, but no event changes it. Signals, props, imports (stores), what a package makes (`form()`)
    and literals are modeled. The VS Code gutter gets an "unmodeled" mark for such a rule, from
    the diagnostic (deferred from 9b B6).
  - **The engine (`@qat/test/explore`):** each sequence runs in the real runtime in happy-dom,
    through render(). It runs from a fresh instance, with:
    - the explorer's clock: setTimeout/setInterval/rAF/requestIdleCallback/Date.now;
    - the mocked calls as controllable promises; an aborted call may still answer, late;
    - with `reset`, the store state set back through a devtools patch, and storage cleared.
    The events are read from each state:
    - each element with an `on:` handler, at most two per handler (one row of a list; the test
      transform tags each handler with its graph id);
    - a value its field accepts, by type and pattern;
    - each waiting call answered ok or failed, in any order; abort;
    - the next timer, the unmount, and suspend/restore with `keep`.
    The write/call sets of graph.json are not used to prune. A state's fingerprint (its DOM, its
    signals, what is waiting) is: a state seen before is not expanded again.
    Search: breadth first to depth 5, then a seeded random walk. Time: at most 15 s per component;
    the search gets what the 10 s walk leaves, at least 2 s.
    A finding is minimized (ddmin) and replayed once more for its reason in signal terms: which
    signals changed, since which step, and what was waiting. Its fix comes from five patterns:
    missing-cleanup, stale-response, no-reset (incl. a manual load), stale-timer, double-submit.
    A `watch` runs synchronously with its write in Qat, so "a watch between a write and its read"
    is no separate interleaving.
  - **Output:** QX-INVARIANT-VIOLATED with file/line, the minimized sequence, the reason and the fix.
    Each finding also writes:
    - tests/explore/<component>-<n>.json: the sequence v1, the rule under `expect.invariant`, which
      `qat replay` opens;
    - tests/explore/<component>-<n>.test.ts: it replays the sequence and asserts the rule holds. A
      step the fixed code no longer offers is skipped, not an error.
    `--json`: `{ schema: 1, components, diagnostics, written }`.
    What a component is explored with comes from the app, not a config file:
    - mocks: the calls it awaits from the app's modules (`await api.pay()`, `load(() => api.get())`,
      `form(api.orders.create)`), only those paths;
    - a route page's `{ data }`, from its route's load in routes.js (not a redirecting one), and
      `keep` from there;
    - the app's router, created first.
  - **Gate — corpus (packages/test/test/explore.test.ts):**
    - **Twenty races, all found** by the search at depth ≤ 5, minimized, each with its pattern;
      ~0.3 s each. Ten are the additions' ten; ten mirror qat/ui and the shop (Combobox active
      option, Toast timer, Select value, closable Tabs, Table pagination, cart quantity, stale
      coupon, double add, token refresh twice, load more twice).
    - **Fourteen fixed twins, zero findings.** The explorer found real bugs in two of my first
      "fixed" twins: a failed search left stale results; an aborted download's late rejection
      marked a finished one cancelled. They were fixed before the gate.
  - **Gate — shop checkout and admin orders: three rules each, reports in benchmarks/explore/.**
    - **Shop checkout found a real bug:** with the button disabled, a second submit (Enter in a
      field) placed a second order (`'one order at a time'`: email → name → zip → submit → submit,
      double-submit). @qat/form's `submit()` has no re-entry guard. The shop now ignores a submit
      while the form is submitting; the guard in @qat/form is a carry-over (frozen package, bytes).
      After the fix: 0 findings; 23 states, search complete, 10.3 s.
    - **Admin orders: 0 findings.** 106 states, 610 sequences in the 15 s budget. The search did
      not complete at depth 5 (a big page, ~22 ms a run): bounded, as reported.
  - **Gate — the CLI loop (packages/toolchain/test/explore.test.ts):** on an app of its own, the
    double submit is found, then:
    - the generated test is red;
    - the component is fixed: the same test is green;
    - explored again: no finding.
  - **Found on the way:**
    - qat/test's plugin never handed the app's catalogs to its setup file: a `define` does not
      reach it, and the root was not passed to the plugin. Now `test.provide`, and the root is
      given to Vite.
    - The qat/ui golden snapshots marked "today" (Calendar's `aria-current`), so they failed the
      next day. They run at a fixed date now.
    - devtools.restore waits 30 ms per call; the reset uses a patch.
  - **Pending:** the ≤ 15 s per component timing on the CI runner, batched with the other
    measurements. It is 10.3 s (shop) and 15.0 s (admin, the cap) on this machine.
  - **Not in 9c, designed for:** intent extraction, `--verify`, the `verified` badge. They would
    sit on the same report: rules from intent instead of hand-written; a finding's sequence v1 and
    replay as the counterexample; `complete: true` with a depth as the bounded "verified". They
    would need checker-derived domains for the search's abstraction (graph `domainSource:
    'checker'`) and pruning by write sets.
- **D262 (2026-10-29) — owner, on B6:**
  - **@qat/form `submit()` re-entry guard → the first item of Phase 10a,** not Phase 14. It is a
    correctness bug in every Qat form: a second submit while the first is out runs the handler
    again. The shop's fix (D261) stays until then. In Phase 10a:
    - the bytes are found in @qat/form (1,205 B, frozen) by remedy order, algorithm first;
    - the semantic change is listed and tested: a submit while `submitting` is ignored, its event's
      default prevented.
  - **Admin orders "capped" → the motivating case for write-set pruning,** the `--verify`
    prerequisite, in the carry-overs: a large page whose bounded search does not complete at
    depth 5 in the budget (106 states, 610 sequences, 15 s).
  - **The ≤ 15 s per-component CI measurement** is batched with the other idle-machine runs; the
    owner says when.
  - **The 9c report opens with the corpus result and the shop finding,** the proof of the thesis.
- **D263 (2026-10-29) — 9c B7: the Testing docs, as tests against the shop; the Debug page's explore loop.**
  - **docs/testing.md:** reactive-graph tests, a store, loads and mocks, golden states, invariants
    and exploration (the macro, `qat check --explore`, `explore()` in a test, the shop's real
    finding), impact in PRs, and `migrate --map` (pointing to its section in migrate.md, whose
    commands docs-commands runs).
    - **Docs-as-tests:** every ```ts example is a test file of examples/shop, named on its first
      line (`// src/pages/cart.test.ts`). packages/toolchain/test/docs-testing.test.ts writes the
      five into a copy of the shop and runs them with `qat test`; all five pass. The copy has its
      own node_modules link and `--update`, for the golden example's new snapshots.
    - The ```jsx rule example compiles in docs.test (with its QX-INVARIANT-UNMODELED warning,
      which the page explains).
    - Not run: the ```sh blocks. `--impact` needs two refs (impact.test runs it on this
      repository's history), and `--explore` on the shop is the CLI test's loop and its reports.
    - The golden example says how an optional prop counts its absence: 4 sizes × 3 disabled = 12
      states.
  - **docs/debug.md, step 5 (explore → test → replay):** the finding, the generated test (red
    until the fix; a step the fix removed is skipped), and the replay file. In the browser,
    `qat replay` plays the user's steps, and the answers come from the app's backend as they
    arrive; the exact order of the answers is the test's to reproduce.
  - `qat/test/explore` is resolved by the plugin, as `qat/test` is.
  - **Found on the way:** golden()'s index (node_modules/.qat/golden.json) was read and written by
    several test files at once, and a torn read threw outside any test. It now reads what parses,
    writes a temporary file renamed over it, and never fails a test.
  - **Flakes seen under the full suite's load** (200 files at once; each passes alone and in 6
    parallel runs):
    - env.test's afterAll closing Chrome (10 s hook timeout; it was there before);
    - server router.test's 200 ms timing (204 ms);
    - shop.test's cart line, once;
    - the explore corpus's 07-lost-response, once (2 states: its click had no effect in that run).
    Open for Phase 10's first week. The explorer must not depend on load: the 07 run is the one
    to explain.
- **D264 (2026-10-29) — Phase 9 closed: tag `phase-9` (9a, 9b, 9c); carry-overs.**
  - **Phase 10a, first item:** @qat/form `submit()` re-entry guard (D262). Bytes by remedy order,
    the semantic change listed and tested.
  - **Phase 10b:** route data split by reader, with cross-component constancy, gate /ui/date
    ≤ 50 kB (D255, D256).
  - **Phase 10:**
    - the full-suite flakes (D263), with the explorer's 07 run first;
    - the CI-runner timing of `qat check --explore`, ≤ 15 s per component, in the next batch of
      idle-machine runs when the owner says (D262).
  - **Deferred by the owner (designed for, D261):** intent extraction, `--verify`, the `verified`
    badge. Prerequisites:
    - write-set pruning, whose motivating case is admin orders, capped (106 states, 610 sequences
      in 15 s, D262);
    - checker-derived domains in the explorer's abstraction.
  - **Phase 14:** 9b Part A's quiet-window and Windows / Node 22.12 runs, the devtools drawer
    measurement, the extension README screenshots.
- **D265 (2026-10-29) — Phase 10 A1: the explorer does not depend on the machine; no test is sometimes red.**
  - **The cause of 9c's case 07 (and of shop.test's cart line, and of render.test's mocked pay):
    two instances of one module.** packages/test's harness imported its compiled files with
    `Promise.all`. The component's own `import { api }` and the test's import of the same file ran
    at once, and Vitest's module runner could make two instances. A probe of 300 such pairs made
    3 duplicates on an idle machine and 10 under load. The mock then replaced one `api`, the
    component called the other (the real one, which answers at once): "a click with no effect",
    fewer states, no finding. In shop.test, the store was added to in one instance and the page
    read the other. The harness now imports one file after the other.
  - **A second cause, in the explorer:** @qat/devtools' per-event context clear
    (`clearing ||= setTimeout(…)`) was caught by the explorer's clock. That timer never fired, so
    devtools never set it again: the first run of a process differed from the rest (a 0 ms timer
    in its states). The clock is the app's: a timer whose immediate caller is an instrument
    (@qat/devtools, qat/test's sources) runs on the real one. The explorer's own ids are far from
    the platform's, and a clear goes to whichever owns the id.
  - **The bounds that decide a result are counts:** states (4000) and walks (2000, seeded:
    `--seed`, default 1, printed in every report, in `stats.seed` and the `--json` envelope).
    The search is no longer cut by time. The walk is a number of runs, not a time. Time (15 s
    budget, `--walk` 10 s) only stops a run that would not end, and the report then says
    `capped: 'time'`: such a result is the part it reached.
  - **What a run leaves behind is restored and counted (`stats.leaks`):** the clock, or a host;
    a Session that fails to render undoes its clock, mocks and patches. A fingerprint the
    devtools cannot take is reported (`stats.hashErrors`), never silently dropped. The corpus test
    asserts `capped: null, leaks: 0, hashErrors: []`.
  - **Gate:** packages/test/test/explore-determinism.test.ts explores the twenty races 20 times
    with every core but one kept busy by worker threads. All 20 results are identical (states,
    sequences, walks, findings minimized to the same steps), in about 30 s. Because it holds the
    CPU, it runs alone: `pnpm test` is `vitest run` and then this file
    (`QAT_DETERMINISM=1`). Beside the suite it starved the timing-sensitive tests: dev cold start,
    init's browser, the language smoke.
  - **The other flakes, each fixed with its reason:**
    - server router.test: parallel loads were asserted by wall-clock (< 200 ms). Now by order:
      both loads start before either ends.
    - env.test: the teardown (Chrome, then the server, which waits for its connections) ran
      under the 10 s default hook timeout. It gets the launch's 30 s.
    - shop.test cart: the duplicate store instance above.
    - dev.test HMR (seen while fixing): a write can fire the watcher twice, and index.html's
      second reload answered for the `.env` edit. `after()` now waits for the message of the
      file it edited.
    - schemas-emitted `unused` (seen while fixing): `qat check --unused` walked every directory of
      the shop, including build outputs that other tests create and delete. It crashed on a
      vanishing one (empty stdout). It now skips build outputs (build/, dist-*, test-results/,
      playwright-report/, coverage/), as dist/ already was, and a directory or file gone mid-walk.
      That is also correct: compiled output is not the app's modules.
    - Test output paths made unique beyond the pid (packages/test and packages/ui harnesses,
      units.test, ui form and check tests): a recycled pid must not reuse another run's files.
  - **Result:** six consecutive full runs (`pnpm test`, both steps) green after the fixes.
- **D266 (2026-10-29) — Phase 10 A2: @qat/form's `submit()` ignores a submit while one is pending; zero net bytes.**
  - **The semantic change:** a submit while `submitting` is true does nothing but prevent the
    event's default: no validation, no handler. `f.submitting` is the only state; no queue, no
    flag of its own. Before, every Qat form ran its handler again: Enter in a field submits the
    form even with its button disabled (the shop's finding, D261). The shop's own guard is removed,
    and its checkout explores clean with the plain `f.submit(place)`: 0 findings, 22 states, search
    complete, seed 1.
  - **The bytes, by simplification, not by a cut:**
    - "a field with a message" (`messages[k] || forced[k]`) was written three times: the `valid`
      getter, the first invalid field on submit, and `aria-invalid` in the check. It is one
      function now.
    - The cleanup removed both an `input` and a `change` listener where only one was added. It now
      removes the one it added.
    Sizes:
    - @qat/form 1,205 → **1,204 B**; the frozen baseline is lowered to it (a freed byte is not a
      budget);
    - @qat/form/contract 1,083 → 1,083;
    - @qat/form/offline 2,141 → 2,141.
  - **Tests:**
    - form.test: a second submit while the first is pending runs no handler, `submitting` stays
      true, and its default is prevented; the next submit after the first ends runs.
    - The explore corpus gains clean/21-form-submit (@qat/form's own `submit`, as the checkout
      writes it). With the old @qat/form it is found in 3 steps (input → submit → submit,
      `'one payment at a time'`); with this one there is no finding.
    - docs/form.md and docs/testing.md say so.
  - **Found while measuring — my error in B6, now fixed:** the size gate was not run again after
    `__QAT_INVARIANT__` was renamed `__qat_invariant` (D261). The B6 commit left the core at
    **4,132 B** and the qat package at 6,487 B, one byte over their frozen 4,131 / 6,486. The cause:
    esbuild minifies the split build's shared chunks with one name assignment for all entries, so
    the text of `qat/invariant`, which shares no code, moved a byte of the core.
    - Fix: an entry that says so (`// (built apart: …)`) is built alone, so its text cannot reach
      the core's minification. The core is back to 4,131 B and the package to 6,486 B, whatever
      the name.
    - qat/invariant alone is 47 B (limit 60).
    - The lesson: the size gate runs after every runtime edit, rename included.
- **D267 (2026-10-29) — owner: `pnpm size` runs on every push, in the branch workflow.**
  B6's core overshoot (4,132 B over a frozen 4,131, D266) reached main because the size gate ran
  only in the full matrix, at a phase's tag. The gate takes seconds: size-limit, the frozen
  packages, the core's cost over units, qat/ui's per-component limits. `.github/workflows/branch.yml`
  now runs `pnpm size` after the build and the typecheck on every push. A frozen package that grows
  fails the push.
- **D268 (2026-10-29) — Phase 10 B1: `@qat/bridge-vue` and `@qat/bridge-angular/island`, components of other frameworks inside the Qat tree.**
  - **Recognition (the compiler, from the toolchain's `bridges` option):** a package is a
    framework's when its package.json names `vue`, `@angular/core` or `react` as a peer or a
    dependency; a local file is Angular's when it declares `@Component` from `@angular/core`. The
    framework's own packages and Qat's are never wrapped. A binding from such a source, used as a
    JSX tag, is wrapped where it is imported (`const X = vue(_b$X)`; React: `island(X,
    { createElement, createRoot })`); anything else from the same source is left alone.
    `QX-BRIDGE-ISLAND` (info) names each, with its framework and cost.
  - **Runtime (opt-in, outside the 15 kB total):**
    - bridge-vue **715 B**: props, attributes falling through, emits as the handler and a
      `CustomEvent`, slots (`slot="name"`), `bind:modelValue` as v-model;
    - bridge-angular/island **1,063 B**, zoneless, one application per page: inputs by
      `setInput`, other props as host attributes, outputs, `ng-content` by selector, `bind:x` on a
      `model()` and `bind:value` on a ControlValueAccessor. A CVA's view is marked for check
      after `writeValue`: an OnPush component does not see a field otherwise.
    Both have limits of 1.5 kB.
  - **Types (zero runtime bytes):** `qat/jsx-runtime`'s `JSX.ElementType` takes a Vue component
    and an Angular class. `LibraryManagedAttributes` derives a Qat component's props:
    - Vue: from its `$props` (kebab event names camelized);
    - Angular: from its fields (`emit` → output, `set`+`subscribe` → model, a signal → input; a
      CVA's `value`).
    `qat check` types `on:`/`bind:` with them. A wrong value or an event the component does not
    emit is TS2322 (tested on both examples).
  - **Local Angular components compile for JIT,** with Angular's own transform
    (`@angular/compiler-cli/private/tooling`, as the Angular CLI's JIT build), in dev, compress
    and the server build. The bridge loads `@angular/compiler`.
    - **Decision, v1:** JIT, not AOT. A library's partial declarations and the local templates
      compile on the page. The JIT compiler is 132 kB of Angular's 275 kB runtime (with
      `ngDevMode: false`, which `qat compress` now defines: −42 kB).
    - Build-time linking (`@angular/compiler-cli/linker`) plus AOT of local components is a
      carry-over. The prompt's "≈ 60–90 kB" is the AOT figure.
  - **The toolchain's own fixes, found by the examples:**
    - dev serves a package's stylesheet imported by a module as a module (`?import` under
      `/@modules/`);
    - `style` is an export condition, in compress and the server build (Material's themes);
    - dev bundles an ESM package whose relative imports have no extension (rxjs's esm5) once,
      like CommonJS;
    - Vue's bundler flags are defined (`__VUE_OPTIONS_API__` true, the others false).
  - **SSR, both resumed in place:**
    - **Vue:** `@qat/bridge-vue/server` (aliased by the server build) renders Vue's own SSR as a
      `stream: 'critical'` load, so the server's second pass writes it. The browser's bridge
      makes a load at the same place (loads are matched by position).
    - **Angular:** the server writes the host, with its attributes and `aria-busy`. Angular's
      own SSR of a component with inputs is a carry-over.
    - The host comes from a template on both sides, so the resume claims the server's (a static
      `style` would not match: the server writes none, D132). A `<qat-kids>` placeholder stops
      the children's claims at the host. Before it, they reached past the empty host and claimed
      the next `<p>`.
    - The server entries use `qat`'s `template()`, not `@qat/server`: a second copy of
      @qat/server in the bundle registered its own load hook and never saw the pass.
    - Streaming inside a bridged subtree is not supported (documented).
  - **HMR:** an edit of a local bridged component reaches its importing `.qx` as a module update.
    The island is swapped, the page is not reloaded, and Qat's state stays (e2e).
  - **Cost, said:** `report.json#bridges` gives each framework's runtime (the chunks of only its
    packages; pnpm store paths read by their last node_modules), its components, its routes, and
    the routes only bridged. The compress log prints it. `qat check --impact` shows the runtime
    before → after with the components. `QX-BRIDGE-ONLY` (info) marks a route page with a
    bridged tag and no handler of its own.
  - **Examples, with real third-party components and e2e in build and dev:**
    - examples/bridge-vue (@vuepic/vue-datepicker 14.0.0): props, v-model, an event, attributes,
      SSR without JavaScript, resumed, axe clean;
    - examples/bridge-angular (a local standalone component on Angular Material 22.2.3's table):
      inputs, an output, projection, a Qat change of the rows, the host's role and label, the
      server's host, resumed, HMR, axe clean.
  - **Third-party, all ≥ 14 days old, installed with `--ignore-scripts`:**
    - vue 3.5.44 and @vue/* 3.5.44 (2026-10-13);
    - @vuepic/vue-datepicker 14.0.0 (2026-06-02), date-fns 4.4.0, @date-fns/tz 1.5.0;
    - @vueuse/core, metadata and shared 14.4.0, vue-demi 0.14.10;
    - @floating-ui/vue 1.1.11, @floating-ui/core and dom 1.8.0, @floating-ui/utils 0.2.12;
    - @angular/cdk, forms and material 22.2.3 (2026-10-14, 14 days), with the Angular already in
      the repository (22.2.3);
    - @standard-schema/spec 1.1.0, @types/web-bluetooth 0.0.21, estree-walker 2.0.2.
    Vue's compiler wanted @babel 7.29.11 (5 days old) and a re-resolution moved lighthouse's
    legacy-javascript to 0.0.4 (5 days). Both are held by overrides at older releases (@babel
    7.29.9/7.29.8/7.29.7; legacy-javascript 0.0.3). `scripts/deps/age.mjs` lists every package
    the lockfile gained since a base, with its age, and fails on one younger than two weeks.
    pnpm's own `minimumReleaseAge` was tried and not kept: it re-resolves the whole lockfile and
    flags tools installed before the rule (vitest 5.0.5, sass-embedded 1.105.2).
- **D269 (2026-10-29) — owner, on B1: Angular AOT is this phase's, not a carry-over.** 275 kB with
  JIT is not shippable. After B2 and B3 (B2 first: the heavier work), `qat compress` gains an Angular
  plugin:
  - Angular's linker for partial-compiled packages (Material);
  - ngtsc for the app's local components.
  Gate: the Angular runtime ≤ 100 kB gzip, and no JIT compiler in the bundle (a grep). Until
  then, `QX-BRIDGE-ISLAND` names the measured cost, ≈ 275 kB, its JIT compiler included.
- **D270 (2026-10-29) — B2 finding: a derived may write to what it declares itself.**
  `QX-DERIVED-IMPURE` flagged every assignment inside a derived. So it refused pure code, such as
  an Angular `computed` body with `let data = …; if (f) data = data.filter(…); return data`.
  Not an error any more:
  - an assignment to a binding declared inside the derived's own expression;
  - a property write to an object made there (`const s = { n: 0 }; s.n += x`, and also
    `Object.assign({}, …)`).
  Still an error:
  - a write to anything from outside;
  - a property write through a local alias of an outside object (`const a = o; a.n = 1`);
  - a state write, and a call to a known impure API.
  Six corpus cases in macros.test.ts. The same corpus run found a printer bug, fixed in the same
  commit: an attribute's object literal (`title={{ … }}`) was thunked as `() => { … }`. With one
  property that is a labeled block whose value is undefined, so the attribute was silently not
  set. With two it is a syntax error, reported as `QX-TS-UNSUPPORTED` at 1:1. Such an expression
  is now `() => ({ … })`, with a test in jsx.test.ts.
- **D271 (2026-10-29) — Phase 10 B2: `qat migrate` for Angular.** On an Angular 17+ standalone app
  (detected by `@angular/core` or an `angular.json`), the same command and flags as for React:
  `--dry --json --audit --write-package --keep-unconverted --ai --map --apply-map`.
  The converter is packages/toolchain/src/migrate-angular/:
  - `template.js`: Angular's template syntax;
  - `expr.js`: expressions and pipes;
  - `streams.js`: what each RxJS stream is;
  - `material.js`; `map.js`: the DI graph; `cli.js`; `index.js`.
  docs/migrate.md "From Angular" has the full mapping table and the limits.
  - **The rules that decide (each the smaller or the honest choice):**
    - **RxJS by what the stream is.** The services are read first, to a fixpoint: their state
      fields (a BehaviorSubject and what derives from it) and the methods that return a request.
      - a request becomes a promise;
      - state becomes a signal or a computed; its `subscribe` is an `effect` in setup (it re-runs,
        as the subscription did), and its current value in a handler or with `take(1)`;
      - a stream over time stays, named;
      - requests mixed with state read the state once, named.
      The first version turned every chain into a promise and counted it converted. That was wrong
      for state (`isAuthenticated.pipe(…)`), and is the reason for this rule.
    - **`ngOnInit` → its statements in setup, in a block.** Setup runs once with the props set, as
      ngOnInit does, and an `effect` is not allowed inside `mount`. It stays `mount` when it has a
      top-level `return`.
    - **`ngOnChanges` → `onChanges`, and an `@Input` setter → `onInput`.** Both are a first call at
      setup, before ngOnInit's block (Angular's order), then a `watch` of the props.
    - **The route streams** (params, queryParams, paramMap, data, NavigationEnd) are read after
      `routeChanged()`, a `query()` of the active route that the effect tracks. So they re-run on a
      navigation. `params()` alone is a lazy proxy, and reading it in `untrack` tracks nothing.
      A resolver becomes the page's `load`, and the page reads it as `data`.
    - **Guards and resolvers run through `ngGuard`/`ngResolve`.** `urlTree(path)` throws
      @qat/router's redirect. The router runs guards before the URL changes, so `state.url` is the
      current URL (named where read), and `false` goes to `/`.
    - **Interceptors keep their own code.** `http.use(fn)`, with `next(req)` a promise and Angular's
      `req.clone({ url, setHeaders, params })`. `app.config.ts`'s `withInterceptors` order is kept.
    - **App initializers run before render and are not awaited.** An `EMPTY` in a converted chain
      is a promise that never settles, so the steps after it do not run, and awaiting one would block.
    - **An error by validator** (`errors?.required`) is `invalidBy(form, name, kind)`: the field
      has an error and its element's ValidityState flag. @qat/form keeps one message per field.
    - **Material:** the styled components become HTML elements with Material's class. Checkbox,
      toggle, radio group, button-toggle group, menu, tabs, table, date picker and slider become
      qat/ui or native elements. The rest is named. FontAwesome's `<fa-icon>` becomes its own
      svg-core.
    - **`--keep-unconverted`:** a component not converted in full stays Angular, mounted through
      @qat/bridge-angular (B1). The app's components its template uses stay with it, because an
      Angular template renders Angular components only.
    - **`--apply-map` edits no Angular source.** Migrate writes Qat directly, and the safe
      proposals are what the conversion makes, so `--apply-map` lists them. It differs from React,
      where the source is edited first (D260).
  - **Corpus** (data in a scratchpad, pinned, never installed; `node benchmarks/migrate/angular.mjs`;
    numbers in benchmarks/migrate/angular-*.json). Every construct met is counted. Each output's
    compile errors count too (a `.qx` through the compiler, a module through the parser).
    - realworld-apps/angular-realworld-example-app `dd99ed2` (MIT, Angular 21, 2.5k lines):
      **97.8%** (620/634). The 5 left by hand in the template are the source's `<img>`s without
      alt, which Qat refuses. Every other category is ≥ 97%.
    - ng-matero/ng-matero `d351bf5` (MIT, Angular 22 + Material, 16.4k lines): **89.5%**
      (2,740/3,061). Material 88%, RxJS 57% (router events, onLangChange, Subjects, timers),
      services 81%, third-party 0 of 60 (@ng-matero/extensions, ngx-permissions, formly).
    - jhipster/jhipster-sample-app `6b000b5` (Apache-2.0, Angular 22, 13.1k lines): **96.1%**
      (2,480/2,581). RxJS 85%, ng-bootstrap 0 of 13.
    `--keep-unconverted`: 98.6%, 95.6% and 96.4% of the rest, with 339, 2,419 and 1,977
    constructs running as Angular. `--map` takes 20–54 ms; migrate takes 112–268 ms.
  - **It runs (beyond D260's measure).** RealWorld, converted, was built (`qat compress`: 0.26 s,
    22 chunks, 7.8 kB initial JS) and driven in Chromium against the live RealWorld API, in dev and
    in the build. The feed, an article, a failed sign-in with the API's error, and a tag filter all
    work. The person's part was 5 alt texts. Running it found 14 converter bugs that compiling
    each file did not show:
    - an unattached resolver;
    - a type imported as a value;
    - a named component as a route module;
    - locals shadowing members (destructured and typed parameters);
    - a pipe instance named as its function;
    - `throwError`'s parentheses;
    - the `inject()` alias of a chained call;
    - the stylesheet import form (`.tsx` only);
    - `@qat/load` missing from package.json;
    - `query()` before the router exists;
    - `children` not among the props;
    - an `@Input` setter;
    - a self-assigned import field;
    - `signal<T>(` not seen as a use.
    All are fixed, with cases in the fixture (packages/toolchain/test/fixtures/angular-app, 16
    tests). The test converts it, adds the qat/ui components it names, and builds it.
  - **Deviations:**
    - The prompt asks for 20–60k lines; the apps have 2.5k, 16.4k and 13.1k. RealWorld is small by
      its spec, though the prompt lists it.
    - The e-commerce candidates found (Angular-ShoppingCart, angular-ecommerce) are Angular 8 and
      10 NgModule apps, not 17+ standalone. jhipster-sample-app (entity CRUD, admin, i18n) was
      taken instead.
    - `test/fixtures` is left out of the toolchain's typecheck (it is Angular source, without
      Angular installed).
- **D272 (2026-10-29) — B3 finding: a custom element's static non-string or camelCase value is its
  property.** `<vuedates-picker autoApply={true} max={5}>` was written into the template as HTML
  attributes. The parser lowercases `autoApply` to `autoapply`, which no property reads: the value
  was lost. And `max` arrived as the string "5". Dynamic values on custom elements were already
  properties. Now:
  - a static value that is not a string, or that has a camelCase name, is set as the property,
    typed;
  - its attribute is written too, kebab-cased (`auto-apply=""`, `max="5"`). The server's HTML has
    it, and so do a bridge's observed attributes. ssr.spec caught the first version, which dropped
    the attribute, so a server-rendered React remote lost its `max`.
  - Global attributes (`id`, `class`, `slot`, `part`, `hidden`, `role`, …), `aria-*` and `data-*`
    stay attributes only.
  The bridges' shared element (@qat/bridge-react's `define`, used by Vue and Angular too) ignores
  an attribute that repeats a number or a boolean already set as the property. Upgrading an element
  delivers its template attributes after the property, and they had overwritten the typed value
  with its string. Shell side 777 B (≤ 1 kB). Test in jsx.test.ts.
- **D273 (2026-10-29) — Phase 10 B3: Vue and Angular remotes, their runtime once per framework.**
  - **A remote qat builds** (`framework: 'vue' | 'angular'` without a `build` of its own tooling;
    packages/toolchain/src/federation-bridged.js):
    - each expose is the component behind its bridge's remote adapter: @qat/bridge-vue/remote,
      258 B; @qat/bridge-angular/mount, 530 B, with one zoneless application for every Angular
      remote on the page;
    - Vue SFCs are compiled with the remote's own `vue/compiler-sfc` (script setup, scoped styles);
      Angular components with B1's JIT path until D269; an expose's CSS is added by its module;
    - the runtime (vue and @vue/*; @angular/*, rxjs, tslib) and the bridge are left external and
      built once into `assets/shared/`: the closure of what the exposes import, each package's
      entries;
    - `qat.json` declares that runtime `shared`, `singleton: true`, with its `gzip`;
    - props and events are inferred from the component (Vue's defineProps/defineEmits or options;
      an Angular class's input/model/@Input/output/@Output), unless declared, and go into `qat.json`
      and a typed `custom-elements.json`.
  - **The boot gives every remote's `shared` to the import map**, not only Qat remotes'. So two Vue
    remotes load one Vue (the highest version), and another major is a `QatFederationError` naming
    both. This replaces the Phase 5 rule "framework remotes share nothing". A remote built by its
    own tooling (the Angular CLI one, the React one) declares nothing, so it still carries its own,
    and it gets its own row in the report. @qat/federate went 1,954 → 1,947 B: the condition was
    removed.
  - **A shell's shared build keeps every framework runtime import external** (`FRAMEWORK_RUNTIME`),
    including in the core-trimming scan. The first run bundled Vue and Angular into the shell's
    `@qat/bridge-*` modules, and the remote's adapter then ran on the shell's copy: NG0203 and Vue's
    `ce` of null. A shell that depends on Vue or Angular itself shares them as singletons too.
  - **The cost:**
    - `qat federate shell` reads the remotes' `qat.json` and logs each framework's runtime once,
      with the remotes that share it;
    - `--analyze` adds a "framework remote" table;
    - `report.json#bridges` gets the rows.
    On the example: Vue 52.52 kB, shared by vuedates and vuewidgets; Angular 366.86 kB for
    ngorders, its JIT compiler 163 kB of it. A shared runtime keeps each package's whole entry, so
    Vue shared is 52.5 kB where one component bundled alone was 32 kB (B1).
  - **The contract:** `qat check` on a shell writes `remotes.d.ts` from each remote's
    `custom-elements.json` (`interface QatRemoteElements`, a new global hook in qat's JSX types,
    `RemoteElement<props, events>`). A wrong prop type, an undeclared attribute or an undeclared
    event is a TS error in the shell. The remote's own types become their outline (`Order[]` →
    `any[]`), and a prop or event declared without a type is `any`.
  - **HMR through the host:**
    - in `qat dev`, a bridged remote serves each expose as a wrapper (`/@qat/expose/<name>.js`)
      that mounts the newest component;
    - the component module ends with a footer that registers it and remounts the expose's
      instances (props kept) when a newer version runs;
    - the HMR server treats that module as its own boundary, kind `module`, through a new
      `decorate` hook so the footer is in the code it records;
    - the dev manifest shares the runtime from the remote's dev server as singletons.
    An edit to the Vue SFC remounts it in the shell without a reload, and the shell's state stays.
  - **SSR is `fragment` only:** `qat check` refuses `ssr: 'import'` for a bridged remote
    (`QX-FEDERATION-SSR`), so no runtime byte is added. In a server-rendered page the server writes
    the element with its attributes (D272) and the browser renders the component. No Vue or Angular
    fragment server is built for bridged remotes (open).
  - **The example** (examples/federation) gains three remotes and a `/bridged` page:
    - vuewidgets: a Vue SFC;
    - vuedates: @vuepic/vue-datepicker, third-party;
    - ngorders: an Angular standalone component on Material's table.
    e2e:
    - bridged.spec, 5 tests: one runtime per framework; Vue props, events and a re-passed shell
      signal; the third-party picker with v-model and its CSS; Angular Material's input and output;
      a second Vue major stopping the boot;
    - a Vue HMR test in the dev config;
    - built 20/20, dev 7/7, devtools 1/1.
    The devtools config's first server is now the devtools shell. `build.js` answers remotes'
    `qat.json` on their ports while it builds, so a remote listed first looked ready too early.
    That race predates B3 and now lost every time. Tests restated for the new rule: angular.spec
    (the import map's Angular is ngorders' only; the CLI remote declares `shared: {}`), plan.test,
    and federation.spec, whose `/react/` regex matched `@vue/reactivity`.
  - **No new third-party package:** the lockfile gained importers only, with versions installed
    in B1 (age check: 0 added).
- **D274 (2026-10-29) — D269 done: Angular ahead of time in `qat compress`.**
  packages/toolchain/src/angular-aot.js does what the Angular CLI's build does:
  - the app's Angular components are compiled by ngtsc (`@angular/compiler-cli`'s program), in
    full and in one program, made on the first one the build meets; template errors stop the build
    with Angular's diagnostics;
  - packages published partially compiled (Material, the CDK: `ɵɵngDeclare*`) are linked by
    Angular's linker. Its Babel plugin runs on @angular/compiler-cli's own @babel/core, so nothing
    is installed;
  - `@angular/compiler` resolves to an empty module (the island's side-effect import included),
    and `ngJitMode` is false.
  `qat dev` keeps JIT (one file at a time). The server build keeps it too: the server never renders
  an Angular island.
  - **Gate:**
    - examples/bridge-angular's Angular runtime: **97.98 kB gzip**, from 275 kB (≤ 100 kB);
    - its route: 307.46 → 127.39 kB;
    - none of four strings only @angular/compiler has (its lexer's and parser's) is in any file of
      the build. bridges.test.ts asserts both, with a control that the strings are in the compiler.
    The example's e2e passes in build and dev (6/6 each).
  - **The federated Angular remote** (ngorders, D273) is AOT too: its component through ngtsc, its
    shared runtime linked, the wrapper without `@angular/compiler`. Its shared runtime is
    **197.72 kB** (from 366.86 kB). That is above 100 kB because a shared runtime keeps each
    package's whole entry (core alone 109 kB): another Angular remote may use any export. The
    100 kB gate is the app bundle's, as D269 set it. Federation e2e: built 20/20, dev 7/7.
  - `QX-BRIDGE-ISLAND` names the new cost ("≈ 98 kB measured, compiled ahead of time"). The
    compress log, `--analyze` and `report.json#bridges` show the measured number.
  - **docs-commands, while there:**
    - every port a documented command names becomes `--port 0`, and a later command's
      `localhost:<port>` follows to the port picked, so no fixed port (4180, 5174, 5180) is left;
    - its compress.md failure in the full suite was not a port: `writeGlobTypes` read a file
      another test had just removed (`examples/shop/test-results/contract-drift/`). Glob scanning
      now skips `test-results/` and a file that vanishes.
- **D275 (2026-10-29) — Phase 10a: the gates every output optimization passes, and (e) the snapshot
  effect.**
  - **The three gates:**
    - **The corpus** (packages/compiler/test/optimize.test.ts): each optimization has a folder,
      packages/test/test/optimize/<optimization>/. Each file there compiles differently with the
      optimization than without it, and its `meta.optimized` names the optimization. Each file of
      its `untouched/` folder compiles byte for byte the same both ways. The compiler's
      `optimize: { <optimization>: false }` option exists for these gates only; apps never set it.
    - **Model equivalence** (packages/test/test/optimize.test.ts): every corpus component is
      explored compiled with and without the optimization, with `explore(…, { model: true })`, a new
      option. It returns each observable state and the event leading from one to another, by the
      bounded search alone. "Observable" means the page (comments stripped), its fields' values,
      what waits; never the signals, which (a) and (b) remove on purpose. The two models must be
      equal. A mutant (e) that inserts a wrong value fails all three cases.
    - **Do not touch, over the repository** (scripts/10a/untouched.mjs): every component module of
      examples/*, the scale app and qat/ui (1,716) is compiled as `qat compress` compiles it and
      hashed. A snapshot is taken with the compiler before the item; after it, a module whose output
      changed must be one whose `meta.optimized` names the item. This compiler-output comparison
      stands in for the whole-build one, since an item changes only compiled output.
  - **(e) `QX-SNAPSHOT`, the effect.** A `const` holding a value taken once, shown as a child, is
    inserted once: no thunk, no effect. The `const` qualifies when its initializer only reads,
    computes and chooses (identifiers, literals, member reads, operators, conditions, templates; no
    call, function, JSX or `new`). Its thunk could only ever return that value. The diagnostic is
    9b's, unchanged. Attributes are left as they are, since (e) is about text.
    - corpus: 3 changed, 4 untouched (a derived, a const from a call, a const function, a snapshot
      in an attribute);
    - models: equal;
    - repository: 1 of 1,716 modules changed (router-cases' heavy.qx, `{name}` of
      `const name = data.kind + ' ' + data.id`), 1,715 untouched;
    - row: none (corpus only, as the prompt says).
- **D276 (2026-10-29) — Phase 10a (c): the selector in `{for}`, automatic.** A row's attribute,
  `class:`/`style:` value or `{if}` condition that is exactly `sel === item.id` becomes a call of a
  selector: either order, `!==` too. `sel` is a state, a derived or a prop; `item.id` is the row's
  item, a part destructured from it, or a plain member chain of one. One selector per signal is
  made where the list is (`(() => { const _sel$1 = selector(() => sel()); return list(…) })()`),
  owned by it, so a change of `sel` touches the two rows whose answer changes, not every row.
  - Not optimized: anything else in the expression (`sel === r.id && open`), a computed member
    (`r[key]`), a comparison outside a row or inside a handler, a component's prop. A nested list's
    item is not the outer list's.
  - **One difference from `===`, stated:** the selector compares with `Object.is`, so a `NaN` key
    matches `NaN`, and `0` and `-0` do not match. Row ids are neither in practice.
  - Zero runtime bytes: `selector` is the core's.
  - **Gates:**
    - corpus: 3 changed (class:, {if} with a destructured item, an attribute on `!==` with a
      derived), 3 untouched;
    - models: equal;
    - repository: 5 of 1,716 changed (the docs home, the checkbox in qat/ui and its two copies,
      router-cases' heavy page), 1,711 untouched.
  - **The benchmark** writes the selection as it reads (`class:danger={selected === id}`), without
    the hand-written `selector()`. It compiles to the same selector. qat-qx is now 10,323 B, with
    the `class` unit. The select-row timing and the scale app's 10k-row selection are measured in
    the batched window (Part C report).
- **D277 (2026-10-29) — Phase 10a (c) in `.tsx` too; the equivalence gate checks that it compares
  two outputs.** D276 recognized `sel === item.id` only as .qx writes it. In .tsx a signal is read
  explicitly, `selected() === id` (and an item accessor `o().value`), so the .tsx builds of the
  checkbox and of the benchmark lost .qx/.tsx parity (the parity suites caught it). The selector
  now recognizes both forms, and the .tsx benchmark writes `class:danger={selected() === id}` like
  the .qx one; both compile to the same selector again.
  - repository against D276's build: 3 changed (the checkbox's .tsx and its two copies), all
    by the selector; 1,713 untouched.
  - **The gate's blind spot, closed.** The model-equivalence test compiles through the built
    compiler (`@qat/compiler`'s dist). With a stale build both of its outputs were the old one, and
    two equal models proved nothing. It now asserts first that the item changes each corpus file.
    A mutant that never writes the merged bindings of (d) passes the old test and fails the new one.
- **D278 (2026-10-29) — Phase 10a (d): one effect per element.** Adjacent bindings of one element
  (attribute, property, `style:`, `class:`) whose signal sets are known and equal are one effect.
  The last binding's binder gets a getter that first computes the others and writes each through
  its own binder with the plain value, only when it changed. A `prev` record per group holds the
  last values (`const _prev$1 = [{}]`; a fresh object never equals a value, so the first run writes).
  - **Known set:** the expression reads only states, deriveds and props by name (in .tsx their
    explicit `n()` reads), constants, literals and operators. A call or a member read makes the set
    unknown, and that binding stays alone. Different sets stay separate effects (granularity is kept).
  - **Order kept:** the others are written first, in source order, and then the last binding. So
    `max` is still set before `value`. Only adjacent bindings merge: nothing (`bind:`, a ref, an
    event) comes between them.
  - **Two exclusions, from the binders:** a `class:` toggle is only ever the last of a group,
    because a plain `toggleClass` call cannot take its previous class off. And a binding written
    with a plain value must never hold a function, because binders take a function for a getter.
    So the others are only expressions whose value is never a function (operators, templates,
    literals, and conditions or logic over those). A bare `{n}` stays its own effect.
  - Zero runtime bytes: the binders are called as they are; `renderEffect` stays private.
  - **Gates:**
    - corpus: 3 changed (two attributes, a style and an attribute with a class last, a
      component's props with a state), 3 untouched (different sets, calls and member reads,
      non-adjacent or a bare state or a class first);
    - models: equal. A mutant that skips the writes of the merged bindings fails;
    - repository against D277's build: 6 of 1,716 changed (qat/ui's framework inspector tab,
      `aria-selected` with `tabindex` on `t === tab()`, .qx and .tsx, and its two copies), 1,710
      untouched.
  - **The row, stated before it is measured:** the js-framework-benchmark row's elements have one
    binding each (`class:danger` is the selector, `textContent={id}` is static, `textContent={label()}`
    is a call). So (d) does not change the benchmark's output: qat-qx and qat-tsx are byte-identical
    with and without it. Create 1k/10k and run-memory cannot move from (d). They are measured in the
    batched window to show that, not to expect a change. The prompt's expectation came from Solid's
    rows. Solid merges a row's bindings because it compiles `class` and `textContent` as two effects.
    Qat already emits neither as an effect.
- **D279 (2026-10-29) — Phase 10a (a): a state nothing writes is a constant; QX-STATE-NEVER-WRITTEN
  in `qat check --unused`.** A `state` (or a `shallow`) that nothing in its module can write compiles
  to what the fix-it would write: `const x = init`, read as a plain value. A literal constant folds
  into the template (`<h2>Menu</h2>`, `title="Menu"`), so its effects are gone too. In .tsx its reads
  `x()` become `x`, and the JSX layer folds them the same way, so .qx/.tsx parity holds.
  - **Write paths (any one keeps the signal):** an assignment or update (`=`, `+=`, `++`), a
    destructuring or `for…of` target, `bind:` on it, `ref={x}`, `ref(x)` (the signal handed on),
    `expose(…)` or `store(…)` around it, or an export (`export let`, `export { x }`). In .tsx,
    anything but an explicit read `x()` hands the signal on.
  - **Deep states never qualify.** A deep state's value can change in place through any alias
    (`const first = list; first.push(…)`), and following aliases is not this item. So only states
    whose value is never a mutable object qualify: a primitive literal, a primitive-only type
    argument (D36), or a `shallow` (in-place changes of a shallow value notify nothing either way).
  - **Off in dev and recording builds unless asked** (`optimize: { constState: true }`). There,
    devtools edits (`restore(patch(id, v))`) and qat/test's golden() write registered states, an
    indirect write path. The equivalence gate asks for it, so it explores (a)'s real output.
  - **The diagnostic belongs to the `check --unused` family**, as the prompt files it. It is
    reported by `qat check --unused`, as kind `state`, certain, with the compiler's fix-its in
    `--json`: "make it `const x`" (the type argument kept as an annotation; in .tsx the reads lose
    their `()`), plus "remove it" when nothing reads the state. A plain compile does not warn.
    The compiler emits it when asked (`unused: true`). Every compile would otherwise warn on code
    that declares a state before its writes exist: the editor, eslint and `qat check` alike. The
    round-trip test checks the fix-it: the fixed source compiles to the output the build already
    gave. `// qat-ignore state-never-written` silences it (the shop's HMR matrix subject).
  - **The rest of the compiler follows the constant.** A constant has no program-graph node, and
    an element it alone filled is static. The closure lint (QX-REACTIVE-ARG) and QX-SNAPSHOT no
    longer fire on it: a constant cannot go stale. QX-INVARIANT-UNMODELED counts it as modeled,
    like a literal. (f) reads this from graph.json: a prop passed such a constant is static.
  - **The test corpora.** Many fixtures declare a state as "the reactive value" and never write
    it. The compiler corpus harness and the program-graph helper turn (a) off, with the reason
    stated where they do. Six fixtures got the write they lacked (api, modes, protocol, output's
    blocks sample, eslint's warn.qx, the LSP impact file). (a)'s own tests turn it on.
  - **Gates:**
    - corpus: 3 changed (a string in text and attribute, a typed state choosing a branch, a
      shallow list and a module-level state), 3 untouched (written four ways; handed on, exposed,
      in a store; deep, aliased, exported);
    - models: equal. A mutant constant fails;
    - unit: 27 (positive, negative, the recording default, `--unused`-only, fix-it round trips);
    - repository against D278's build: 1 of 1,716 changed (the shop's likes, `label`), 1,715
      untouched. One never-written state in the whole repository: real code writes its state.
  - **The row (sizes, not timings):** `qat compress` with (a) and without it. Shop: 74,992 →
    74,977 B raw (−15 B), 35,775 → 35,774 B gzip (−1 B), all in the home chunk where Likes is.
    Admin: byte-identical (it has no such state). The row is small because the repository's code
    writes what it declares. (a)'s value is in the code it meets elsewhere, and in what (f) builds
    on it. Shop e2e: build 22/22, dev 34/34 (the HMR matrix renames `label`: dev keeps its signal).
- **D280 (2026-10-30) — Phase 10a (f): cross-component constancy, from every call site.** Before its
  build, `qat compress` reads every component's call sites (static-props.js, the program graph of
  each file through the incremental cache). Each prop as passed is one of three things: a value
  that never changes (a literal, a constant, (a)'s constants included), the enclosing component's
  props it is computed from (`label={props.label + '.183'}`), or anything else (may change). A
  fixpoint runs down the tree. A prop is static when no site passes it a changing value: either
  directly, or through a prop of the parent that changes. The child then reads it once:
  `insert(el, props.label)`, `attr(el, 'data-depth', props.depth ?? 0)`, no effect. Destructured
  props and `props.x` reads both count.
  - **Off where the graph cannot see every use:**
    - a component a route renders (a route table names pages as strings: every relative string
      in a plain module takes its target off);
    - a module imported lazily, or imported or re-exported by a plain .js/.ts module;
    - a federation expose;
    - a component used as a value (`<Dynamic component={C}>`, `define()`, `{ C }`);
    - a spread at any site;
    - .tsx (compiled on its own terms) and files with a bridge or a `define(`;
    - a component no site renders.

    `children`, `bind:` and function values are never static.
  - **Incremental:** what the plan reads of a file (its graph, or a plain module's specs) is kept
    by the file's digest. An unchanged file is neither read nor compiled for the plan, and the
    incremental tests still see "no change compiles nothing; one change compiles one". A changed
    file is read once per build: `inc.source()` now answers each file once per build, so the plan
    and the transform share the read. The plan's analysis compile of a changed file is not counted
    among `compiled` (it makes no module).
  - **Where the data lives:** each file's graph carries `sites` and `values` (FileGraph). graph.json
    does not (its schema is strict and published; the linker copies nodes and edges only). The
    prompt's "from graph.json" is read as "from the program graph graph.json is made of". The
    compiler takes the plan as `staticProps` (component → the props some site passes a changing
    value). Without it nothing changes, so per-file builds, dev and tests are byte-identical.
  - **The server build gets the same plan.** Found by admin's e2e, not by the equivalence gate.
    The server compiled Button without the plan, so `{props.iconEnd}` was a range there, which the
    resumed client (static) never claimed. Every later node of the row went out of step: one button
    landed inside another (axe: nested-interactive). The server transform now passes the client's
    plan, and admin is 5/5 again. The rule: the server and the client must compile a resumed
    component the same way.
  - Zero runtime bytes.
  - **Gates:**
    - corpus: 3 changed (literals at every site; constancy two levels down; one static prop beside
      one passed a state), 2 untouched (a prop passed a changing state at one site; a spread, a
      component used as a value, a page's own props). plan.json is the plan the gates compile
      with, and a toolchain test checks that static-props.js makes exactly it;
    - models: equal. A mutant that makes every prop static fails (mixed.qx);
    - plan: 8 toolchain tests (across files; off for a route, a plain module, lazy, a value, an
      expose, .tsx, an unrendered component);
    - repository, per file: 0 of 1,716 changed (the plan only exists in a build);
    - e2e on builds: docs 123/123, admin 5/5, shop 22/22.
  - **What the plan finds:**
    - scale app: 300 of 1,301 components eligible (the 1,000 pages are route-rendered), 599
      static props over 3,295 sites;
    - docs: 71 of 208 eligible, 159 static props;
    - admin: 23 of 35, 32;
    - shop: 3 of 27, 1.
  - **Sizes:**
    - /ui/date: 39,458 → 39,436 B gzip in its route's chunks (−22 B). The site's first-load
      metric (size.spec) is 62.6 kB code. (f) is not the path to ≤ 50 kB; the 10b route-data split
      is.
    - Scale-app create and memory, and compress's cost of the plan (cold and warm), are timings:
      the batched window.
- **D281 (2026-10-30) — Phase 10a (b): a derived with one reader is its body, there.** A `derived` read
  in exactly one place is inlined into that reader: `insert(el, () => (price() * qty()))`, one node
  instead of two. Its statement goes. The reader must sit where a binder compares what it gets:
  an element's attribute (`class:`, `style:` too), an element's child, an `{if}` test or a `{switch}`
  value, never inside a function. There the memo's only other effect, fewer evaluations, cannot be
  seen. The body must be cheap and pure: reads (members with a literal key), operators, conditions,
  templates; no call (in .tsx, explicit reads `n()` only). Both forms compile the same.
  - **Kept:**
    - two readers; a call in the body;
    - a reader in an effect or a watch (the memo's equality decides when those run, and without it
      they would run more);
    - a reader in a handler;
    - a component's prop (a getter the child may read anywhere);
    - an exported derived;
    - a body name that another binding of the file shares (a row's item could shadow it at the
      reader).
  - **Off in dev and recording builds unless asked**, as (a) is: devtools shows a derived by name.
    The corpus harness and the program-graph helper turn it off for their fixtures, which
    read their deriveds once.
  - Zero runtime bytes.
  - **Gates:**
    - corpus: 3 changed (a text child; an `{if}` test and an attribute; members and a condition),
      2 untouched (two readers, a call, an effect, a handler, a component's prop; a shadowing row
      item). Plus unit cases for .qx = .tsx, exported, and the recording default;
    - models: equal. A mutant that inlines a wrong value fails all three;
    - repository against D279's build: 301 of 1,716 changed (each scale-app component's
      `title = derived(`${props.label} (${total})`)` read once in its `<h3>`, and the docs home's
      Bill), 1,415 untouched;
    - e2e on builds: docs 123/123, shop 22/22, admin 5/5.
  - **The row:** the shop's node count is unchanged: it has no derived that qualifies (its
    deriveds have calls or several readers). On the scale app, 300 computeds fewer at creation,
    one per component instance kind. What that buys in create time and memory is measured in the
    batched window, with (f).
- **D282 (2026-10-30) — Phase 10a's measured rows (the owner's idle window), and (f)'s cost in
  `qat compress`, made smaller.** One run, `sh scripts/10a/window.sh`, load average 2–4. The
  "before" builds are the commits themselves (git worktrees), building the same scale app.
  - **js-framework-benchmark** (15 runs, medians; `qat-qx-10a-off` is the same .qx app with every
    10a item off):

    | row | qat-qx | qat-qx-10a-off | qat (hand-written) | solid | qat-qx / solid |
    |---|---|---|---|---|---|
    | 04 select 1k | 0.54 ms | 0.94 ms | 0.53 ms | 0.52 ms | 1.029 (10a off: 1.800) |
    | 01 create 1k | 16.65 ms | 16.81 ms | 16.79 ms | 16.11 ms | 1.034 |
    | 07 create 10k | 173.0 ms | 170.0 ms | 172.5 ms | 169.1 ms | 1.023 |
    | 22 run-memory | 3.131 MB | 3.004 MB | 3.137 MB | 2.920 MB | 1.072 |

    - (c): the selection written as it reads costs 0.54 ms, as the hand-written selector does,
      and 0.94 ms without (c) (−43 %). "Below 0.59 vs Solid" is **raised, as measured**: in this
      window the unchanged hand-written qat is itself at 1.010, so the 0.59 of the earlier window
      does not reproduce. Selecting is at Solid's speed, ±0.03 ms.
    - (c)'s price: the app takes the core's selector unit, 10,034 → 10,323 B (+289 B in the app,
      no runtime byte). Run-memory is 3.004 → 3.131 MB (+4 %): a selector keeps a subscription per
      key, where a row effect kept one closure.
    - (d): the output is byte-identical (D278), and create 1k/10k and run-memory sit within noise
      of the 10a-off build. As stated beforehand, they cannot move.
  - **Scale app** (scripts/10a/scale.mjs):
    - (c) a 10k-row table's selection: **1.47 ms → 0.006 ms** per selection (16d0899, before
      (c) → HEAD; median of 20 batches of 50).
    - (f) + (b) /p500 (the header's 300-component subtree), median of 7:

      | build | script | JS heap after GC |
      |---|---|---|
      | before (f) (810ddd5) | 54.4 ms | 7,547 KB |
      | (f) (7c6f363) | 50.9 ms (−6.4 %) | 6,990 KB (−7.4 %) |
      | (f) + (b) (HEAD) | 49.2 ms (−9.6 %) | 6,886 KB (−8.8 %) |
  - **(f)'s cost in `qat compress`, found by the window and made smaller** (algorithm first):
    - In the window, cold went 3,827 → 5,471 ms (+43 %) and warm 656 → 695 ms. The plan was
      compiling every component a second time.
    - Now the plan compiles a component as the build does (the same options and cache, so the
      build reuses it; `compileQx`, shared by both). Only the files the plan gives static props
      compile twice: on the scale app, the 300 components. The plan also keeps, per file and by
      digest, only the part of the graph it reads (exports, components, sites, values, lazy
      imports), so an unchanged file costs neither a compile nor its graph's parse. The one-file
      test now says it: an edited component the plan gives static props compiles twice.
      A build keeps its own fresh results: the cache's copy has no source map, and the
      core-trimming report places its findings by the map. units.test caught the transform taking
      the map-less copy after the plan.
    - After both, interleaved with the before build (3 pairs; load 6–8, a browser and Spotlight
      busy):

      | build | before (f) | HEAD |
      |---|---|---|
      | clean | 3,850–4,340 ms | 4,340–4,930 ms (about +13 %) |
      | no change | 550–610 ms | 600–650 ms (+30–90 ms) |
      | one file | 590–620 ms | 650–700 ms (+30–110 ms) |

      **Raised, as measured.** The one-file gate (≤ 0.5 s, D193's 0.41 s on a quiet machine) cannot
      be judged at this load: the before build reads 0.6 s too. From 0.41 s plus this delta it
      would be about 0.45–0.48 s. To confirm on a quiet machine (10b's first window). What is left
      is the route table's ~1,000 page strings, resolved on the file system each build. Cached,
      they could leave a newly added page's component eligible, so they are not cached.
  - **`qat check --explore`** (D262's ≤ 15 s per component; on this machine, as the CI runner's
    proxy): shop checkout 4.5 s (22 states). Admin orders reaches the explorer's time cap,
    15.1 s ("capped: time", 274 states): it is at the cap, as D261 found. Its remedy, write-set
    pruning, is deferred by the owner.
  - **/ui/date:** 39,458 → 39,436 B gzip in its route's chunks with (f); first load 62.6 kB
    (size.spec). The ≤ 50 kB gate is 10b's, with the route-data split.
- **D283 (2026-10-30) — Phase 10a closed: tag `phase-10a`; carry-overs to 10b.** The six items:
  (e) D275, (c) D276–D277, (d) D278, (a) D279, (f) D280, (b) D281; the rows in D282. Each has its
  own commit, a change corpus and a do-not-touch corpus. Each passed the model-equivalence gate,
  hardened in D277 to check that the item changes its corpus, with a mutant per item that fails
  it. The deterministic build is identical outside the corpora (1,716 modules). Zero runtime bytes;
  frozen packages unchanged. Full suite 211 files, 4,858 tests; docs 123, admin 5, shop 22 e2e on
  builds.
  - **To 10b, as the prompt lists:**
    - the route-data split by reader, with /ui/date ≤ 50 kB (today 62.6 kB first load; (f) gave
      −22 B there);
    - `mode: 'auto'`;
    - PGO (`compress --profile`);
    - incremental collection operators on `derived`.
  - **To 10b, what (f) could not do without a profile:**
    - pages: a route renders them, so their props (route data, params) are the router's. A route
      profile could show the data a page actually gets;
    - components used as values (`<Dynamic>`, registries) and lazy boundaries;
    - function props and `children`;
    - .tsx components;
    - a prop static in all but a rare branch (a profile could split the component).

    (a)'s deep states (alias analysis) are 10b's too.
  - **Open, measured or seen:**
    - the one-file compress gate (≤ 0.5 s) under (f), to confirm on a quiet machine (D282:
      ≈ 0.45–0.48 s by the delta, unjudgeable at load 6–8);
    - the select-row baseline: 0.59 vs Solid did not reproduce in this window even for the
      unchanged hand-written qat (1.010);
    - the explorer at its cap on admin orders (15.1 s, D261's write-set pruning, deferred by the
      owner);
    - one full-suite run (load 6–8) where bundle-compress's determinism test hit an ENOENT in its
      own .qat-det-* folder. Not seen again in the next run: logged, not explained (A1's rule).
- **D284 (2026-10-30) — Phase 10b B1, first part: what nothing has opened yet is not in the first
  load. `/ui/date` 62.6 → 49.9 kB, every qat/ui page ≤ 50 kB.**
  - **The mechanism (compiler + the plan, automatic).**
    - Each call site in the program graph records its tag and whether it is *closed*: inside an
      `{if}`'s first branch whose test is a state that starts falsy and is written only inside
      functions. Such a branch is closed at setup and on the server.
    - The plan (static-props.js) finds the *closed-only* components, those every site of which is
      closed or inside another closed-only component (a greatest fixpoint, whole program). It defers
      a file's import when every tag of it there is such a site.
    - The compiler (`deferred`) then drops that static import and renders the tag as a getter over a
      module-level loader (`import()` once, its module held in a signal). The component comes when
      its module does: its code and its CSS are a chunk of their own.
    - The server compiles with the same plan, so the markup matches what the client resumes.
    - No runtime byte: the core's `signal` and `untrack`, and a dynamic import. The prompt's "Phase 7
      `lazy({ on })` mechanism" was only ever reserved (`NOT_AVAILABLE`). This is its first use, and
      it is automatic, not an API.
    - In docs it defers Select in the calendar, the Calendar in the pickers' popups, and Listbox in
      Select's and Combobox's panels.
  - **What else it took, each measured:**
    - **qat/ui:**
      - `<Calendar>` is its own module, `date/calendar.qx` (+ .tsx). `firstDay` and `weeks` moved
        with it; `today` and `cap` moved to days.ts.
      - date.qx no longer imports select's, listbox's and menu's stylesheets, and select.qx not
        menu's: each comes with its component.
      - A copy-installed library, so the import path of Calendar moved. custom-elements.json was
        regenerated.
    - **@qat/ui/intl-load-az:** the toolchain imports it (not intl-az) into the modules that read
      the registry. An az page awaits the words before those modules run, as before; a page
      switching to az loads them then; an English page pays only the loader. Shop /checkout
      −1.2 kB.
    - **The planner:** a split point every importer of which holds a module statically does not
      count in that module's route set (it is loaded first). The plan cache key now carries the
      planner's version (`PLAN_VERSION`): a changed planner made its plans again only after that.
    - **The manifest** keys a module outside the app by package (`@qat/ui/intl/az.js`), not by a path
      from the app. The determinism test caught the path differing with the app's depth.
    - **Docs site:**
      - the palette's search code loads with the palette's index;
      - the code blocks' listeners load on the first pointer or focus in a block (`html.js` stays
        eager, so Copy shows as before);
      - site.css is split, rule for rule, into home/play/benchmark stylesheets that only those
        pages load: 30.7 → 20.1 kB raw. Only rules that can match no other prerendered page moved;
        `@media` rules moved with their group, keeping cascade order. A computed-style snapshot of
        12 routes at three widths is identical before and after.
  - **The table (first load: HTML, CSS, JS on the wire, without the page's own content and fonts):**

    | page | before | after |
    |---|---|---|
    | /ui/date | 62.6 kB | 49.9 kB (49,902 B) |
    | /ui/select | 53.8 kB | 46.5 kB |
    | /ui/listbox | 53.5 kB | 46.3 kB |
    | /ui/dialog | 51.0 kB | 47.4 kB |
    | /ui/form | 50.4 kB | 46.8 kB |
    | /ui/command | 50.0 kB | 46.1 kB |

    Every other qat/ui page lost about 2.7–3.5 kB. Shop: every route smaller (−5 B to −1.2 kB);
    admin 31,503 → 30,576 B. /ui/date's margin is 98 B.
  - **Not yet, in B1:** the seed partitioned per component and route data deferred to the first
    interaction (the seed is the document's, which the first-load gate does not count), and code
    "below the fold" (that needs layout; only closed overlays are known statically). The
    model-equivalence gate for deferral: a deferred component renders a tick later by design, so
    a model compares after its load. To come with the data part.
- **D285 (2026-10-30) — The automatic deferral is `lazy({ on })`'s implementation; Calendar and
  Combobox are components of their own.** The owner accepted D284.
  - **`lazy`** stays a reserved word with no API. What it was reserved for, "a component loaded when
    it is first needed", is D284's deferral from the graph. docs/compress.md now says so
    ("On first render": what is deferred, why, its compiled form, a compiled example), and no doc
    names `lazy()` as a split point. The README's reserved words say what `lazy` is.
  - **Calendar's own folder** (accepted path change): `components/calendar/` (calendar.qx, .tsx,
    calendar.css with the month's and the header selects' rules, which left date.css). date.qx
    imports it from there. It has its own docs page, `/ui/calendar` (`qat add calendar`), its own
    keys, and its own entry in custom-elements.json (`components/calendar/calendar.qx`).
  - **`qat add --update` names what moved:** an export that left one of the app's copied files for
    another file of the same update is reported first ("Calendar: moved from src/ui/date/date.qx to
    src/ui/calendar/calendar.qx — import it from there"), then the new files ("new in qat/ui"), then
    the diffs. Tested on an app holding phase-10a's date folder.
  - **Combobox, the same way:** with Calendar inline on its own page, /ui/calendar loaded select.qx
    whole, Combobox included: 50.3 kB. `components/combobox/` (+ .tsx, combobox.css with the chips)
    now holds it, and a page with a `<Select>` alone loads neither. Its own docs page `/ui/combobox`;
    the select page shows Select. Importers updated: the docs' select and listbox examples, the
    gallery, the test cases.
  - **Every qat/ui docs page ≤ 50 kB, measured:**

    | page | first load |
    |---|---|
    | /ui/date | 49,272 B |
    | /ui/calendar | 49,111 B |
    | /ui/dialog | 47.2 kB |
    | /ui/combobox | 45,672 B |
  - **`qat check --impact` builds the past with the past's packages.** Its worktree linked the
    checkout's node_modules whole, and pnpm's workspace links in there point at today's packages/.
    So the docs at b8fb243^ copied today's qat/ui and failed (their select example imports
    Combobox from select.qx). Each node_modules folder is now linked entry by entry, and a workspace
    package resolves to the worktree's own packages/<name>. This was latent since --impact existed:
    no earlier change broke a past build.
- **D286 (2026-10-30) — Phase 10b B1, second part: the seed holds what the page cannot read back.
  Zero bytes in @qat/resume and @qat/server.** The owner chose to pay inside those packages rather
  than raise their limits. It turned out to cost them nothing: both sides are compiler output.
  - **What leaves the seed:** a route-data path that the page's (or layout's) default component
    reads only as an element's whole `innerHTML` or `textContent`. That is the program graph's
    `dataOmit` (`<article innerHTML={data.html} />` → `html`; the qat/ui layout's `source` and
    `addCode`). A path stays when it, its parent or `data` itself is read any other way: passed
    on, spread, in a template, a computed key, a component's prop.
  - **The server** (its route table, `seedOmit`): the level's load result keeps those keys and
    makes them not enumerable (`__qat_hide`, inline in the compiled table). The render reads them;
    the seed's JSON skips them. A streamed level (`stream: 'deferred'`) keeps all, since its data
    arrives before its DOM.
  - **The client** (`domData`): the binding becomes `() => (data.html) ?? el.innerHTML`. On resume
    the value is what the server wrote, so nothing is written. A later navigation loads the whole
    data, as before. If a claim ever fell back to a fresh render (a mismatch, itself a bug), such
    an element would be empty; recorded, not hidden.
  - **Measured (docs, prerendered):**

    | page | HTML gzip | seed gzip |
    |---|---|---|
    | /reactivity | 29.0 → 23.2 kB (−20 %) | 7.9 → 0.5 kB |
    | /ui/date | 20.4 → 19.6 kB | 2.5 → 0.8 kB |
    | / | unchanged | unchanged (its data is passed on whole: `ships(data)`) |

    The first-load gate (which counts code, not the document) is unchanged by this part.
  - **The deferral's equivalence gate** (the owner: observable output, not timing). The
    optimize corpus has `deferred/`: a closed-`{if}` component in `parts/` and a `deferred.json`.
    The gate loads the deferred module with the rest, so the deferred render lands inside the
    explorer's settle: the same model. A mutant that renders it with other props fails. `deferred`
    is an `optimize` switch for the gates.
  - **Also fixed:** the code blocks' first hover was lost once their listeners loaded on it (D284);
    it is replayed. The landing test caught it.
  - **Not in B1, stated:** "below the fold" needs layout, which no static view of the program has.
    It is carried to the profile (B4: `component visible ratio`).
- **D287 (2026-10-30) — Phase 10b B2: `static()`, build-time evaluation.**
  - **In .qx:** `static(() => …)`. `static` is a strict-mode reserved word, so no JavaScript parser
    reads it as a call. The scanner writes it `_qstat` (same length, positions kept) where an
    expression starts and a `(` follows, and the compiler knows that name as the macro. A member
    `o.static(`, a class's `static` and strings stay as written. `static` joins the reserved words.
    .tsx has no `static()`: the name cannot be an identifier there.
  - **The compiler** finds each call (`meta.statics`: an id hashed from its code and imports, the
    function's code, the imports it reads). It refuses what cannot run at build:
    - `QX-STATIC-RUNTIME`: a browser-only global (`window`, `fetch`, `localStorage`, …);
    - `QX-STATIC-FREE`: a value of the file;
    - `QX-MACRO-ARGS`: anything but one function without parameters.

    Given the results (`statics`), it writes each literal in place of its call, drops imports
    only resolved calls read, and makes the binding a `const` holding that literal. A string,
    number, boolean or null folds the `{if}`/`{switch}` it decides (B2's branch fold: only the
    chosen branch is emitted, no `branch()`). Without results (a test, the playground), `static(f)`
    is `f()` at run time: the same value.
  - **The toolchain** (static-eval.js; static.js stays `--static`'s prerender): each call's function
    and imports are bundled (esbuild, .qx compiled, packages external) and run in a worker. It is
    stopped after 5 s. The value is checked and written as a literal: JSON, NaN/±Infinity/−0,
    bigint, Map, Set, Date, typed arrays. A function, a class's instance or a cycle is
    `QX-STATIC-VALUE` with its path (`the result.run`).
    - Results are kept by the bundle's hash, in memory and in the incremental cache.
    - `qat compress` knows by a file's digest whether it has static() calls and then always runs
      them (cheap when nothing changed), so an import a call reads changing recompiles the file.
    - The server build runs them too, so its markup is what the client resumes. `qat dev` runs them
      when the file changes.
  - **Corpus:**
    - toolchain: a menu from routes (literal, imports gone), an i18n table (a Map from JSON), a
      config object (Date, Set, Uint8Array, NaN, −Infinity), values no literal can be (a function, a
      URL instance), a runtime global and a file value, a branch fold, the fallback, the 5 s stop,
      the cache;
    - compiler: the macro, the scanner's limits, arguments;
    - equivalence: `optimize/static` (`statics.json`, checked against what runStatics gives), the
      same model with and without.
  - **Applied, the bytes it removes:**
    - **docs:** the qat/ui list (`COMPONENTS`) in the site layout (sidebar and palette) and in the
      /ui index is written into those modules. The data module and its chunk are no longer loaded:
      every page −363 B (/ 42,874 → 42,511; /docs 34,408 → 34,045; /ui/date 49,327 → 48,964); /ui
      +456 B (33,264 → 33,720), as the index holds its own copy. (Exporting the layout's copy for
      it made every page 20 B larger: a static import of the layout moves how it is placed.)
      The benchmark pages are not converted: their data comes through the docs plugin's
      `readData`, which reads a file the bundle does not hold, so its hash would not see the data
      change.
    - **admin template: 0 B.** Its nav needs `t()` and live order counts, and its other tables
      (`STATUSES`, `TONES`, `MONTHS`) are literals already: nothing there runs at build.
  - **Also:** the transition pair of the .tsx corpus now toggles its `open`. A `state(false)` nothing
    writes is a constant (10a (a)), and a constant `{if}` now folds, which took the transition away
    with the branch it was in.
- **D288 (2026-10-30) — Phase 10b B3 (cold signals): stopped, as the prompt says to — the hooks it
  needs are not in the core.** Cold signals need three things of the core:
  - a hook on a signal's read (its last read time, and a synchronous restore before the value
    returns);
  - its subscriber count ("no subscribers");
  - releasing its value without notifying.

  None is public. A signal is a closure returning `node._value`. Its observers are `node._obs`.
  Both are internal fields, and the build mangles their names (`mangleProps: /^_[a-z]/`), so
  `qat/cold` cannot reach them in a production build. The prompt: "if they do not, stop and report
  rather than adding to core".
  - **Options, for the owner:**
    - (A) add the hooks to the core (an estimated 60–100 B), paid by savings found in the core
      first, as D286 was;
    - (B) zero core bytes: the compiler routes `state()` in kept instances and `store({ cold: true })`
      to a cold-capable signal of `qat/cold` (the core's public `signal` underneath). Cold would
      then be "no read for `cold.after`", without "no subscribers", because a wrapper cannot count
      them: a deviation from the spec. A kept page's bound signals would go cold too, which is where
      most of the memory is. @qat/store would also need the `cold` option, and it is frozen;
    - (C) carry B3 to Phase 11.
  - Nothing of B3 is built. B4 follows.
  - **The owner's choice (2026-10-30): option B.**
    - The compiler emits a qat/cold wrapper for `store({ cold: true })`, with zero bytes in the
      core.
    - If cold for `keep` instances needs the frozen router, v1 is stores only and keep-cold goes
      after Phase 14. It does: a kept page's states live in instances the router's `keep` and
      qat/keep own, both frozen. So v1 is stores only.
    - The heap gate is measured in a second, short window.
  - **What is built (B3, v1):**
    - **The route** (compiler cold.ts, `coldStores`): a module whose `store({ … })` (or
      `store.scoped`, or the dev instrumentation's call passing `store` along) has a `cold` key in
      its literal gets `import { coldStore as store } from 'qat/cold'` in place of @qat/store's
      `store`, on the import's own line. Every store of that module follows. A `cold` the
      compiler cannot see (a definition in a variable) is not routed.
      - `qat dev` applies it to every served module;
      - `qat compress`, to the client build (a transform after load) and the server's;
      - @qat/store's `StoreDef` gains the `cold` option (types only: its bytes are unchanged, and
        frozen.mjs passes).
    - **`coldStore`** (qat/cold, 1.54 kB, size-limit 1.6 kB) is @qat/store's behavior re-built:
      fields, derived, batched actions, scoped, persist, devtools. @qat/store cannot take a signal
      factory without growing. Its state fields are cold-capable signals: the value in a closure,
      a core `signal` only as the notifier, which is what tools see as the field.
      - **Going cold:** a sweep every `after`/2 advances a clock; a field unread for three ticks
        (at least `after`) is put into IndexedDB as a structured clone of its raw value, one
        database per page. The next page deletes a closed page's database (deleting one an open
        page holds waits until it closes). Only a WeakRef is kept, plus WeakRefs to its
        first-level elements. The signal is not written, so nothing bound to it reruns.
      - **Restore:** while the WeakRef holds (the in-memory index), synchronously. Else from
        IndexedDB, asynchronously: the read returns a copy of the initial value and
        `pending(store)` is true; then the field is set and its readers rerun. Elements still
        referenced elsewhere are grafted back, so their identity and later writes hold. A `set()`
        while pending wins. A write in place into the stand-in is lost, and `qat dev` warns.
    - **Deviations, stated:**
      - "No subscribers" is not checked: a wrapper cannot count them. "Cold" is "no read for
        `after`", harmless because release writes nothing.
      - A field's initial value stays in memory (the stand-in needs it).
      - Never cold: what IndexedDB cannot clone, `redact` fields, primitives, a server or a browser
        without IndexedDB.
      - The snapshot mechanism is IndexedDB's structured clone, not @qat/devtools' snapshot JSON:
        the clone keeps Map, Set and Date.
    - **Devtools:** the panel's agent reads a cold-capable field with `peek()` (no read, so it
      stays cold) and lists a cold one greyed, "in IndexedDB · <size> B".
    - **Tests:**
      - packages/store/test/cold.test.ts (8), with an in-memory IndexedDB and a stub WeakRef:
        store parity; cold and an immediate restore; read keeps it hot; collected, pending, rerun;
        grafted rows with a write made while cold; release reruns nothing; write while cold; never
        cold.
      - compiler test/cold.test.ts (3: routed, the forms, left alone).
      - toolchain cold-build.test.ts (the shop's cart cold: the build's bundle and `qat dev`'s
        module).
      - no-network.test (the IndexedDB is the device's own).
    - **The gate** (scripts/10b/cold.mjs, second window): the scale app with a store of 50 pages'
      data, CPU ×4, 5 min idle; the data's share of the heap against the same store without cold
      (≥ 60 % lower), and a restore from the in-memory index ≤ 20 ms. A smoke run, 25 s idle
      (`after` 4 s), not a row: 85 % lower (381 KB against 2,476 KB); in-index 0.7 ms; from
      IndexedDB 37 ms.
    - **Carried:** keep-instance cold (after Phase 14, with the router unfrozen); cold for a
      component's `state()`.
- **D289 (2026-10-30) — Phase 10b B4: the local build profile.**
  - **The format:** `profile/v1` (@qat/schemas). Counters only: route visits and `from -> to`
    transitions by pattern, each component's rendered and ever-seen element counts, signal
    writes. No ids, URLs or values. The app's file is `qat.profile.json` (git-ignored).
  - **The producer, `qat dev --count`:** a dev-only client (client/count.js). It hooks the dev
    client's `hot.r` (the router: each route by pattern) and `hot.d` (each bound element, observed
    by an IntersectionObserver), and posts its counters to the dev server's own `/@qat/count`,
    which adds them to the file (`addCounts`). Signal writes and load cache hits are not counted
    by it: that needs the devtools registry. A profile may carry them, and `--suggest` reads them.
    `scripts/10b/profile-shop.mjs` records the shop's (`test/fixtures/shop-profile.json`).
  - **The consumer, `qat compress --profile <file>`:** `dist/report.json` gains `decisions`
    (`by`, `kind`, `target`, `applied`, `reason`).
    - The plan's, with or without a profile: `static-props` (10a (f)), `deferred` and
      `seed-omit` (10b B1).
    - The profile's: `prefetch` (most of a route's navigations go there), `lazy-visible`
      (rendered, mostly outside the viewport: B1's "below the fold"), `merge` (routes visited back
      and forth).
    - **Those three are proposed, not applied, each saying why.** Prefetch at idle would load on
      routes the profile has not seen. A server-rendered component is resumed where the server
      wrote it, so it cannot wait to be seen. A merge would put each route's code in the other's
      first load.
    - An audience build lists only what it holds: decisions of modules or routes it left out are
      dropped. The audience test caught `user-table` in the officer build's report.
  - **`qat check --suggest`** (`--profile`, or the app's file): the profile's rarely-seen
    components and never-written signals, and the states nothing writes (D279), with fix-its.
    "Loads always served from cache" needs load counters the dev client does not have yet, so it
    is not listed.
  - **The rule,** on docs/vitals.md and docs/compress.md: Qat never sends data to Qat; any endpoint
    is the project's own; production collection is opt-in, identifier-free, counters only. The
    count client posts only to its own dev server.
  - **The gate:** on the shop with the recorded dev profile, every route's initial chunk set and
    size equals the build without it (none grows), and report.json carries both kinds of
    decision with their reasons (profile.test).
  - **Not done, stated:** applying `prefetch`, `merge` and `lazy-visible`; ordering `derived`
    evaluation by frequency (the runtime evaluates a derived when it is read, so an order would need
    a scheduler, and the core is frozen); the profile from @qat/vitals in UAT (@qat/vitals is
    frozen; a `@qat/vitals/profile` entry is the way, a later item).
- **D290 (2026-10-30) — Phase 10b B5: `mode: 'auto'`.**
  - **What it is:** `page(p, { mode: 'auto' })`. `qat compress` chooses the route's render mode at
    build (packages/toolchain/src/auto-mode.js) and writes it in the built route table in place of
    the literal. The client build, the server build and `needsServer` all see the chosen mode.
    `dist/report.json`'s `decisions` carry each pick (`by: 'graph'`, `kind: 'mode'`,
    `target: '/path → mode'`) with its reason, and `--analyze` prints every decision (B4's too).
    A route that writes its mode keeps it.
  - **The rule:** the render-mode checks of `qat check` run once, with every `auto` route as a
    server route:
    - behind a `guard()` → `'client'`;
    - a check error for the route → `'client'`, the reason naming the codes;
    - else `'server'`, or `'static'` under the static adapter (no server at run time).
  - **`check({ perRoute: true })` (compiler):** the checks reported a fault in a file several
    routes reach once, at the first route. auto would then have given the others a mode that fails.
    The gate script caught it: the shop's `session.js` reads `sessionStorage` at module scope, and
    `/contact` and `*` were picked `server`. With `perRoute` each route gets its own diagnostic.
    `qat check` itself is unchanged.
  - **`'island'` is never chosen.** The first rule picked it where `QX-SERVER-INTERACTIVE` fires
    (the check's own fix-it). Measured on the admin's `/orders`, a browser's first visit, gzip
    (scripts/10b/auto-bytes.mjs): server 30,007 B JS, island 30,790 B (+783 B), the same 13
    requests. Island's gain is resume work (INP), not bytes, and that is a timing measurement, so it
    goes to the end-of-10b window: admin `/orders`, server against island, INP and resume time. If
    island wins there, the owner decides whether auto may pick it.
  - **In `qat dev` and `qat check`** an `auto` route is a client route: `auto` is not a server mode
    until the build resolves it. RENDER_MODES and the router's `PageOptions['mode']` type include
    `'auto'`; no runtime bytes.
  - **The gate** (scripts/10b/auto-modes.mjs): every route of docs, shop, admin and the scale app
    rewritten as `auto`, 1,067 routes. The picks, written back, give 0 render-mode check errors. Every
    pick equals the mode written by hand (or the default):
    - docs: 53/53 `static`;
    - shop: 10/10 `client` (8 by QX-SERVER-DOM, 2 behind a guard);
    - admin: 3/3 `server`;
    - scale: 1,001/1,001 `client` (QX-SERVER-GLOBAL).
    auto-mode.test (4) covers each rule, the static adapter, the literal replaced, and the admin built
    with its routes `auto`: the same modes, the decisions in report.json and in `--analyze`. The
    compiler's modes corpus covers `perRoute`.
  - **Found on the way: the browser migrate build had been failing since D271.** `pnpm build` for
    @qat/toolchain failed: the Angular migration imports `../version.js` and `../migrate-ai.js`,
    which the stubs did not match, and `mkdirSync` had no stub. The test kept passing against a
    stale dist/browser/ bundle from 2026-10-20. Rebuilt, the bundle's import never settled:
    migrate.js's dynamic import of `migrate-angular/cli.js` put the parser's top-level await in an
    import cycle. build-browser.mjs now stubs that module, as it stubs `--ai`: an Angular project is
    migrated by the CLI. The browser bundle imports again; migrate-browser.test passes against the
    fresh build.
- **D291 (2026-10-30) — Phase 10b B6: incremental collection operators on `derived`.**
  - **The surface:**
    - `derived(chain, { incremental: true })`, or in .tsx `derived(() => chain, { incremental: true })`.
    - A new entry, `qat/collections` (258 B of 300): `sum`, `count`, `avg` (reducers: `xs.reduce(sum, 0)`),
      and `sortBy(xs, key)` and `groupBy(xs, key)` (stable; a null-prototype object, keys in first-seen
      order). They are plain functions, recognized by identity in a chain.
    - The chain:
      - a deep store collection: a `state([...])` or a path into one;
      - `filter`, `map` and `sortBy` stages in any order;
      - at most one end: `length`, `reduce`, `find`, `some`, `every` or `groupBy`.
  - **Where the delta mode lives: `qat/collections/delta`** (1.75 kB, its own size-limit entry,
    1.9 kB). The spec puts `sum`/`count`/`avg` in `qat/collections` ≤ 300 B and says nothing of
    where the delta-mode variant's runtime goes. A 300 B entry cannot hold it, and inlining it into
    every chain would repeat it per chain. So it is a second entry, imported only by compiled
    delta chains (as `qat/deep` is by deep states). Both are built apart: the core's bytes are
    unchanged, and frozen.mjs passes.
  - **The mechanism. The core's deep proxy cannot report the element change:** the core is frozen,
    and B3 found it has no such hook. So the change is found from outside, with the public API only:
    - Each element gets a `computed` of its record: what the stages make of it, the sort key, the
      end's own value.
    - The records are read in √n blocks, each block a `computed` that scans its records and yields
      (index, old, new) for those that changed.
    - Each stage then forwards only that:
      - the filter: entered, left, stayed, changed;
      - the position in the output, from per-block counts;
      - `sortBy`: a binary-search remove and insert, ties by index as sortBy's;
      - `find`: per-block counts of the predicate;
      - `some`/`every`: a count;
      - `groupBy`: the groups assembled again (no callback reruns);
      - `sum`/`count`/`avg`/literal `(a, b) => a + b`: an inverse;
      - other reducers (`max`, custom): the records folded again.
    - It is a graph of computeds, pull-based. It is glitch-free and lazy like any `derived`, and
      a read inside a `batch` sees the write before it. An effect-based push would not; one was
      tried and rejected for that reason.
    - Each element's node reads its own index, so an index replaced is one element's change. The
      structure (the array, its length) is one small computed: a push, a splice or a new array goes
      back through the chain as written.
  - **Where it costs:**
    - The first computation, and any of fewer than 500 elements, runs the chain as written. It costs
      what the untouched derived does, and a page rendered once (a server) never builds more.
    - The next computation builds the graph, once; again after a change of the structure. No timer:
      an idle-time build was tried first, and the explorer's model gate saw its timer as a waiting
      event the untouched component does not have.
    - Many changes at once (an in-place sort, a signal every callback reads) rebuild the stages'
      state from the records.
    - The sum's float error never accumulates: it is folded again every n changes, and on any value
      that is not a finite number.
  - **The proof (compiler incremental.ts):**
    - every callback written in place, not async;
    - one parameter (the reducer, two): the index changes with insertions;
    - it reads only its parameters, its locals, signals (state, derived, load, props, `{for}`
      accessors; .tsx's `props`), constants (`const` of a literal, 10a's constant states) and pure
      built-ins: `Math.*` but `random`, `Number`/`Object`/`Array`/`JSON` statics, string and array
      methods that do not mutate;
    - no writes outside itself, no `new`, no `this`, no `Date`.
    - A side effect that `derived` itself forbids is still QX-DERIVED-IMPURE, first.
  - **Applied when the collection is known large:**
    - `{ incremental: true }`;
    - a `state(static(…))` whose build-time array holds ≥ 500 elements (its length from the static()
      result);
    - not the profile: profile/v1 counts no collection sizes; adding them is a carry-over.
    - The runtime keeps the 500 floor regardless.
    - `optimize.incremental: false` turns it off (the model gate's "off").
  - **What is not proved or not applied is listed with its reason:**
    - `meta.incremental` → `qat check --suggest` (kind `incremental`);
    - asked for and not proved, it is also the warning `QX-INCREMENTAL-UNPROVED` (en, az).
  - **The dev shadow check:**
    - The engine calls `globalThis.__qat_shadow(result, chainAsWritten, { where, element, stage })`
      when it exists, as qat/invariant's hook does.
    - `qat dev`'s client installs it: a mismatch is `QX-INCREMENTAL-MISMATCH` in the overlay and the
      console, and the chain's result is shown.
    - qat/test installs it too: its check after an action throws.
    - A build has no hook, so no check. Numbers compare within 1e-9 relative: a sum taken in
      another order.
  - **Corpus and gates:**
    - packages/qat/test/incremental.test.ts: 44 chains (each operator; every filter transition;
      invertible and not; floats, NaN, string and mixed sort keys; signals in filter, map, key and
      predicate), each through 120 random writes:
      - price, quantity across the edge, category, flag, nested property, name;
      - push, splice, index replaced, array replaced;
      - a signal; two writes in a batch.
      Plus 6 behavior tests: one element reruns one callback; below 500 all; batch reads; the
      first computation as written; the dev check; disposal.
    - compiler corpus/incremental.test.ts: 30 chains applied, 18 left as written with their
      reasons, 4 QX-DERIVED-IMPURE, plus the option, static size, dev naming and the off switch.
    - A .qx/.tsx parity pair, byte-identical.
    - The model-equivalence gate: optimize/incremental/ has 4 components of 600 rows (report,
      sorted, groups, search), explored with and without. The models are equal, the delta mode
      ran (shadow.checks > 0), and no mismatch was recorded.
    - A mutant (the sum's inverse broken) fails 2 of 4 model gates and 9 of 50 runtime tests.
  - **The timing gate goes to the window** (scripts/10b/collections.mjs: the scale app with a
    10k-row report, delta and as written, in Chrome). A smoke run on a busy machine, not a row:
    - one price change 0.018 ms against 2.87 ms;
    - the first computation equal (ratio 1.0);
    - the build 15 ms once, against 7 ms for the chain;
    - heap +5 MB for 10k rows.
  - **Carried:**
    - collection sizes in profile/v1, so a profile can mark a collection large;
    - incremental reuse of element nodes across a push/splice (now it goes back through the chain
      as written);
    - `find` after `sortBy`, and `groupBy` assembly, are O(n) without callback reruns;
    - stores' collections (`store({ state })`) as chain sources.
- **D292 (2026-10-30) — Phase 10b closed, provisionally: tag `phase-10b`; its timed gates not
  measured — pending Phase 14.** The owner deferred both windows (scripts/10b/window.sh,
  scripts/10b/window-cold.sh) to Phase 14's measurement day. They join 10a's open rows there.
  - **Not measured — pending Phase 14** (each script is in the repo and ran once as a smoke, on a
    busy machine — those numbers are not rows):
    - B6, one price change in a 10k-row report, delta mode, ≤ 0.1 ms
      (scripts/10b/collections.mjs; smoke 0.018 ms against 2.87 ms as written);
    - B6, the first computation within 10 % of the untouched derived (smoke ratio 1.0); the graph's
      build and heap are reported, not gated (smoke 15 ms once, +5 MB for 10k rows);
    - B3, the data's share of the heap after 5 min idle ≥ 60 % lower, CPU ×4
      (scripts/10b/cold.mjs; smoke, 25 s idle: 85 % lower);
    - B3, a restore from the in-memory index ≤ 20 ms (smoke 0.7 ms; from IndexedDB 37 ms,
      reported);
    - B5, admin /orders server against island, resume and INP (scripts/10b/island.mjs; the JS
      side is measured: island +783 B). Until then auto never picks island;
    - 10a's open rows: the one-file compress gate ≤ 0.5 s under (f)
      (benchmarks/scale/compress.mjs), and the select-row 0.59 baseline against Solid.
  - **Measured and met in 10b:**
    - B1: every qat/ui page ≤ 50 kB (/ui/date 49,272 B); shop and admin first loads smaller;
      /reactivity HTML −20 %;
    - B2's, B4's (identical initial chunk sets with the profile) and B5's (1,067/1,067 picks equal
      the hand modes, 0 check errors) gates;
    - the model-equivalence gates of B1, B2 and B6, each with a mutant;
    - the js-framework-benchmark bundles are byte-identical to 10a's window, so 10a's rows stand;
    - sizes: core 4,131 B (unchanged); qat package 6,486 B (unchanged); @qat/resume 2,500 B and
      @qat/server 7,977 B (unchanged, D286 paid in-package); new entries qat/collections 258 B
      (≤ 300), qat/collections/delta 1,755 B (limit 1.9 kB), qat/cold 1,678 B (limit 1.7 kB);
    - no network call from any 10b path (no-network.test);
    - tests: 223 files, 5,085 passed, 1 skipped; typecheck, lint, size, e2e (shop, admin, docs)
      green.
  - **Carry-overs:**
    - **Phase 11:**
      - `qat upgrade`'s ledger gains 10b's items:
        - Calendar and Combobox moved to their own folders (D285: `qat add --update` already says
          so);
        - new options it may propose: `mode: 'auto'`, `static()`, `{ incremental: true }`,
          `cold`;
        - new codes: QX-STATIC-*, QX-INCREMENTAL-UNPROVED, QX-INCREMENTAL-MISMATCH;
        - the new entries.
      - The live version transition depends on B1's split: a new version's deferred chunks and its
        seed's omitted route data (read back from the server's HTML) must match the page that
        resumes, so the transition compares the plan (`deferred`, `dataOmit`) of both versions.
      - Virtualization's item (5) builds on B6's delta mode, ready as it is.
    - **Phase 12:**
      - scenarios (copy-on-write branches of the stores) must branch a cold store's fields (read
        with `peek()`; restore before branching) and reach qat/collections/delta's graph through
        the same signals;
      - `shared()` collections as incremental chain sources.
    - **Phase 13:** a `secret()` value or a `persist: 'vault'` store must never go cold: cold writes
      plain values to the device's IndexedDB. The secret provenance check should name it.
    - **Phase 14, measurement day:** the rows above. Also:
      - B4's proposed decisions applied when measured (prefetch, merge, lazy-visible) and `derived`
        ordering;
      - the profile from @qat/vitals in UAT;
      - collection sizes in profile/v1, and stores' collections as chain sources;
      - after Phase 14: cold for `keep` instances and for a component's `state()`.
- **D293 (2026-10-30) — Phase 11a A1: virtualization, `@qat/ui/virtual`.**
  - **The primitive:** `virtual(items, { size, overscan, axis, measure, view, initial })`
    (packages/ui/components/virtual/virtual.ts, 1,195 B by size-limit, limit 1.2 kB; exported as
    `@qat/ui/virtual`, copied by `qat add` with whatever uses it). It is a window over the list;
    the nodes are a pool, recycled.
    - A slot's index and item are signals. One computed of the window writes the slots that
      changed; a write of the same value notifies nothing.
    - The ring is the pool's size: item i is slot i mod pool. Scrolling by a row hides the slot that
      leaves and fills the one that enters; no other row's bindings run, nothing is reconciled, no
      array is made. The list sees a new array only when the pool grows.
    - Two first designs were measured and replaced, both found by the benchmark:
      - each slot's index a computed of the window: every row's bindings were checked on every
        scroll step;
      - the ring taken modulo the window's own size, which moves by a row as the offset crosses
        rows: 18 rows remapped per frame instead of 1–2.
  - **Sizes:**
    - fixed (exact): closed form;
    - measured (`measure: true`, `size` the estimate): a ResizeObserver per drawn row, and a Fenwick
      tree of the differences from the estimate (O(log n) to update, O(log² n) to find an offset's
      row).
    - Scroll anchoring: a row above the view that changes size moves the offset with it, and the
      scroller has `overflow-anchor: none`.
  - **Variants:** `axis: 'x'` is horizontal; a grid is a virtual of rows and one of columns on one
    scroller. Sticky header: CSS, as DataGrid's.
  - **Keyboard:** `scrollTo(i)` brings row i to the nearest edge; its row is then drawn, to focus.
  - **aria:** `aria-rowindex` / `aria-posinset` come from the row template's index accessor
    (`entries(v)`), `aria-rowcount` from the list's own length. Keeping them out of the primitive
    paid for the 1.2 kB.
  - **(2) The compiler construct** (compiler virtual.ts):
    - `{for}` over a const bound to `virtual(…)` (imported from `@qat/ui/virtual` or a copied
      `…/virtual.ts`) compiles to `v.list((row, i) => …)`, the row and the index accessors, as a
      keyed row's. The row template is the compiler's, known at build, so 10a's selector applies.
    - In .qx the first argument is passed as a function, so the window follows the list.
    - The virtual is never a signal (no `u()`), never a snapshot, and not a QX-REACTIVE-ARG.
    - .tsx: `<For each={v}>`, with a `For` overload for a `list`-bearing value; `Virtual<T>` is
      declared `Iterable` for qx2tsx's type check only.
  - **(3) SSR:** the first window (from `view` px, or `initial` rows) is server-rendered, at its
    offsets, with the total size (through @qat/server/styles under strict CSP), and resume claims
    every node (server/test/virtual.test.ts).
  - **(4) keep:** the offset and measured sizes live in the virtual. When the scroller is laid out
    again (a kept page shown), the offset is written back.
  - **(5)** A virtual over a `derived(…, { incremental: true })` chain: a one-row change rewrites that
    one drawn row, and the delta results matched the chain (test/virtual.test.ts).
  - **Table, DataGrid, VirtualList on the primitive:**
    - DataGrid's rows are the recycled pool (flex rows, cells sized by their column); its
      reactive-graph case says that a sort rewrites the two moved cells and makes no row.
    - Table with `height` virtualizes; without it, every row as before.
    - VirtualList is a thin wrapper (and `measure`).
    - The .qx/.tsx twins compile byte-identical.
  - **Found on the way:** `style:x="literal"` (a string, not `{…}`) compiled to nothing. DataGrid's
    `<col style:width="44px">` had been silently dropped. It is now set once, as `{'…'}` is
    (corpus/virtual.test).
  - **The benchmark** (benchmarks/virtual/bench.mjs): 100k rows, the same shell, Qat against React
    19.2 + @tanstack/react-virtual 3.14.21 (pinned, 14 days old, `--ignore-scripts`; virtual-core
    3.19.6), CPU ×4, scroll by a real wheel gesture. Pages:
    - qat-plain: the data as React has it;
    - qat: a deep store in delta mode;
    - react.
    A smoke run on a busy machine, not the rows:
    - first render 39.6 against 90.3 ms;
    - scroll: script 0.27 against 0.87 ms per frame, script + style + layout 0.54 against 1.12 ms,
      412 against 1,235 B allocated per frame, 60 fps both;
    - one-row change 8.8 against 9.5 ms (delta mode 0.86 ms);
    - keystroke 12.5 against 19.1 ms;
    - jump to row 50,000: 0.01 against 2.6 ms;
    - memory 9.0 against 10.4 MB;
    - SSR TTFB 9.8 against 22.8 ms, 23 rows each.
    SSR HTML is 1.2 against 0.7 KB gzip: "raised, as measured" if the idle run confirms it. The
    reasons are Qat's early-event-capture boot and strict CSP's per-page stylesheet.
    "Zero allocations per frame" is not met as written: 412 B per frame are the scroll event's and
    the rows' new text. The gate as measured is fewer than TanStack's.
  - **Not measured — the official rows:** an idle machine (announced with 11a's window).
  - **Spec point (5) as worded** ("typing in a filter box costs the delta"): a keystroke changes the
    signal every filter callback reads, which by 10b's rule reruns the whole chain. Delta mode
    makes the one-row change cheap, not the keystroke. The plain filter is faster on a keystroke
    (12.5 ms) than the delta-mode one (405 ms: the first keystroke also builds the graph). Stated
    on the docs page.
  - **Accepted by the owner (2026-10-30).** Two gates are "raised, as measured", with their reasons:
    - per-frame allocation, 412 B: the scroll event and the text nodes; 3× below TanStack's;
    - the filter keystroke: 10b's chain rule is correct. Delta mode covers element changes, not
      predicate changes; a predicate index is a post-Phase-14 idea.
    - The SSR HTML, +0.5 kB, is accepted against 2× the TTFB.
    - The official 100k table is taken at the 11a window (deferrable to Phase 14).
- **D294 (2026-10-30) — Phase 11a A2: DataGrid's options, the TanStack Table set.**
  - **The shape:** `<DataGrid use={[…]}>`. Each option is a module of qat/ui's `grid/` folder,
    imported only when used. The headless core threads them (`grid/types.ts`: `GridOption`,
    `GridApi`):
    - columns through each option's `columns`;
    - rows through each option's `rows` stage (a source in, a source out);
    - sorting handed to a `sort` option;
    - what an option adds to a header cell (`head`), above the grid (`bar`), as rows of its own
      (`row`), and on a header key (`key`).
    - The core is 3,018 B own (limit 5 kB; it was 2,607). Density is now a state, and `virtual`'s
      `size` may be a function (paid in `virtual` by `view` defaulting to 600 px in place of
      `initial`: 1,198 B).
  - **The options are `.ts`, one surface for .qx and .tsx apps.** A `.qx` would need a `.tsx`
    twin, and `qat add` copies a folder's `.ts` on both surfaces. Their small UI is made with the
    runtime API, as compiled code makes it (`grid/dom.ts`: a shape parsed once, its events, its
    content; server-safe). Menus are qat/ui's Menu through `component`.
  - **The options and their own sizes** (`qat` and Menu not counted; scripts/size/grid-options.mjs):
    - `reorder()` (633 B): a grip dragged with 9b's `drag`, Alt+Shift+←/→ on a header cell;
    - `pin({ left, right })` (314 B): sticky with the offsets, an edge shadow;
    - `visibility({ hidden })` (324 B): a Columns menu of checkboxes. Persisted when the app opts
      in, by passing a signal it keeps (a `store({ persist })` field), so qat/ui takes no
      @qat/store dependency;
    - `group({ by, aggregate })` (834 B): a group's own row is kept per key, its rows and sums
      signals, so a sum that changes writes that cell and nothing else;
    - `facets({ columns })` (801 B): a filter menu per column, values with counts;
    - `multiSort()` (667 B): Shift+click, ▲1 ▼2 badges, aria-sort;
    - `density()` (336 B): an aria-pressed toggle;
    - `format.ts` (303 B): `number`, `currency`, `percent`, `date` through qat/i18n's `locale`,
      the formatters made once per locale and options;
    - `csv()` (602 B): the view as shown, RFC 4180, formula-leading values written as text, made in
      the browser.
  - **Delta mode:** `group` and `facets` use 10b's `incremental` (qat/collections/delta, groupBy
    end). The aggregates are folded per group on change, without callback reruns. A row moving to
    another group shifts the rows below it in the window: the recycled slots get new items, bounded
    by the window, not by the table.
  - **Found on the way:** DataGrid's table stayed `display: table` around block rows. Its `thead`
    row shrank to the first cell, and a sticky cell cannot stick outside its row's box. The table
    is a block now and each row as wide as its cells. Chrome caught it, happy-dom could not.
  - **Tests:**
    - packages/ui/test/grid-options.test.ts: 9 options × 2 surfaces;
    - packages/test/test/grid-options.test.ts: 6 reactive-graph cases — multi-sort writes the moved
      cells and two badges and makes no row; a reorder writes the two columns' cells; a group's sum
      writes one cell and the group's sum. Plus 8 golden-state sets, 216 snapshots;
    - the gallery: 8 option frames, their flows in Chrome (Alt+Shift+→, a grip drag, sticky under
      a sideways scroll, the menus, a group toggled, Shift+click badges, density, a CSV
      download), axe over all of it: 104 passed;
    - parity holds.
  - **The parity table** (docs/datagrid.md) is against TanStack Table 9.3.1, its stock features
    read from the package (≥ 2 weeks old, not installed). Every "no" has its reason:
    - global filtering: the app's `derived` before the grid;
    - row pinning: not asked of qat/ui yet;
    - cell selection: the cell is the keyboard's focus; a range is a later item;
    - cell spanning: the pool is one row shape.
    "Different": sub-rows (a group's open/close), pagination (virtualized; paging is
    `@qat/load/pages`), density and formatting (TanStack leaves them to the app).
    TanStack has no CSV export.
- **D295 (2026-10-30) — Phase 11a A3: @qat/load's three entries, the TanStack Query adapter.**
  - **Three entries, built apart; `@qat/load` itself untouched (1,369 B, as before).** Each is
    over the core and `@qat/load`, ≤ 400 B, in size-limit:
    - `@qat/load/pages` (400 B): the first page is a `createLoad`, so it is cached by key,
      rendered on the server and resumed. Later and earlier pages go into `items`, one deep store
      (`push`, `unshift`), so a page is element changes for `virtual` and delta mode. Cursors are
      `[prev, next]`. `loading()` covers every page. A later page's failure rejects its call.
    - `@qat/load/optimistic` (380 B): a proxy over the deep store records each write's inverse; an
      array's length is recorded first, so an appended element goes when it is undone. A rejection
      undoes those writes in reverse, in one batch; a write made meanwhile by others stays. A
      plain-object response that contradicts a value the draft wrote is a conflict: undone, then
      the server's values. Otherwise the server's values are merged in.
    - `@qat/load/retry` (389 B): count, exponential or fixed backoff, jitter (half to all of each
      wait), `when`, the load's signal ends it mid-wait. A write (`write: true`) is retried only
      when `idempotent: true` or the function carries `idempotent`.
  - **Cut to fit the 400 B:** `pages` has no `follow` option and no `hasPrev`. Following the window
    is one documented `effect` line, and `prev()` does nothing when there is no `prev` cursor.
    `optimistic` keeps its two `batch`es: without them an effect sees the draft's writes one at a
    time.
  - **Found by the shop, fixed with a test:** `pages` cleared `busy` in the fetch's `finally`,
    before writing the items and the cursor. A follower woken by `busy` saw the old cursor and
    fetched that page again (7 products of 5). `busy` now ends after both are written. The test is
    "a follower that asks whenever it can gets each page once"; it fails on the old code.
  - **Found by the shop under `qat dev`:** a package's own `.ts` (`@qat/ui/virtual`, a source file
    since A1) was served from `/@modules/` as it is, `application/octet-stream`, so the page did not
    load. `qat dev` now transforms a package's `.ts`, `.tsx`, `.mts`, `.qx` as it does the app's
    (a test in dev.test.ts). It was latent: before the shop, only qat/ui's own components imported
    `virtual`, by a relative path.
  - **A virtual list keeps its recycled rows when it shrinks:** hidden, holding their last items.
    A user sees the rows shown, but a test that counts nodes sees the hidden ones too. After a
    server-rendered page filtered to one row, it found three. The shop's `products` locator is
    `li:visible` now. The hidden rows are `display: none`, so they are out of the accessibility
    tree and the tab order.
  - **`qat api` operations say if they are idempotent.** Each generated function carries
    `.idempotent`: true for its method (GET, HEAD, OPTIONS, PUT, DELETE), or what the document's
    `x-idempotent` says. A POST with an idempotency key is `x-idempotent: true`. `retry` reads it;
    the generated types have it. The shop's generated contract is regenerated.
  - **`@qat/tanstack-query`** (130 lines, 1,045 B; `@tanstack/query-core` 5.104.1, already in the
    lockfile through launch/, a peer `^5.90.0`). It is in the bridges layer, since it is an adapter
    over a third-party library. Its `query(fn, options)` has load's shape over a `QueryObserver`,
    and `pending()` counts it. `queryClient(client)` provides a client to a subtree, or sets the
    app's when called outside a component. It is not a backend inside `load`, because that would
    mean opening `@qat/load`'s cache (a Map whose fields the build mangles) and moving its bytes.
    So it is a sibling with the same shape: the `load` macro stays `load`. A `query()`'s fields are
    called (`q.data()`).
    - Where TanStack's rules differ, they apply: a query refetches when its key changes, not on
      what `fn` reads.
    - Without a key it is the component's own: a key of its own, `gcTime: 0`, removed with it.
    - Found by its test: the observer's unsubscribe sat in the key effect's cleanup, so a key
      change unsubscribed it and nothing fetched. It now belongs to the component.
  - **Docs:** docs/load.md has a section per entry, the adapter, "which to use" (`load` by default;
    the adapter when a QueryClient is already shared: a React Query migration, a React island,
    TanStack's persisters or devtools), and the table against TanStack Query 5.104, the gaps closed
    marked.
  - **The apps:**
    - The shop's product list is `pages` + `virtual`, three products a page; the next page is
      fetched when the window is two rows from the end. The route has no `load` for it now: the
      list loads itself. Rows are absolutely placed, so the catalog's "grid" mode is a taller
      card row, not two columns.
    - The admin's status change (cancel, and its Undo) goes through `optimistic`, against
      `src/api.js`'s `setStatus`: a refusal puts the status back and says so in a toast.
    - The explore corpus has the race's twin `clean/08-optimistic-load.qx`: no finding. It still
      runs one save at a time, because two drafts of one field in flight cannot both be undone
      correctly (recorded in the docs).
- **D296 (2026-10-30) — Phase 11a closed: completeness, the TanStack set.**
  - **Built:**
    - A1 (D293): `@qat/ui/virtual`, 1,198 B;
    - A2 (D294): DataGrid's nine options, core 3,018 B of 5 kB;
    - A3 (D295): `@qat/load/pages` 400 B, `/optimistic` 380 B, `/retry` 389 B,
      `@qat/tanstack-query` 1,045 B.
    Frozen packages: none grew (core 4,131 B, `@qat/load` 1,369 B). Footprint: typical app
    9.07 kB of 11, everything the shop uses 13.98 kB of 15.
  - **Gates:**
    - met: virtual's 60 fps on 4× CPU (60.5); the compiler's row construct with 10a's selector; SSR
      of the first window, claimed by resume; `keep`'s offset and sizes; DataGrid's parity table
      with a reason for every "no"; each option's gallery frame, golden states, graph test and axe;
      the three load entries ≤ 400 B; the adapter ≤ 200 lines (130); the shop and admin moves;
      the explore race's fix;
    - raised, as measured (accepted in D293): allocation per frame, 412 B (event and text nodes;
      3× below TanStack); filter keystroke (delta mode covers element changes, not a predicate
      change); SSR HTML +0.5 kB against 2× TTFB;
    - not measured, pending the 11a window or Phase 14's measurement day: the official 100k
      table, Qat against TanStack Virtual on an idle machine (`node benchmarks/virtual/bench.mjs`).
      docs/virtual.md shows the busy-machine run and says so.
  - **Carry-overs:**
    - to the 11a window or Phase 14: the official virtual table;
    - after Phase 14: a predicate index for filter keystrokes; keep-cold (from D288);
    - qat/ui, when asked: DataGrid row pinning, a range of cells, nested sub-rows, cell spanning;
    - the compiler, open: auto-unwrap in `.qx` for `query()` and `pages()` results, as `load`'s
      fields have. They are called today (`q.data()`); a type-driven rule would cover them;
    - `optimistic`: two drafts of one field in flight cannot both be undone; one save at a time
      is the documented rule;
    - found on the way, not 11a's: examples/admin's `src/ui/toggle` is a stale copy with no CSS
      (`npm run ui` no longer adds it), so `qat check examples/admin` reports 4 errors;
      `packages/server/test/prioritized.test.ts` failed once in a full run and passed alone (a
      flake, for Phase 10's list).
- **D297 (2026-10-30) — the owner on 11a: accepted (D293–D296), and decisions.**
  - `@qat/tanstack-query` as a sibling `query()` with load's shape: accepted.
  - At the start of 11b: `.qx` auto-unwrap for `query()` and `pages()` fields (the load role,
    zero runtime bytes), and the shop's grid view on virtual's two-axis variant (D298).
  - The stale `examples/admin/src/ui/toggle` copy is `qat upgrade`'s first real case (B1).
  - The official 100k virtual table goes to Phase 14's measurement day.
- **D298 (2026-10-30) — 11b opening: `query()` and `pages()` read as a load; the shop's grid on both axes.**
  - **Auto-unwrap, compile time only.** A binding initialized by `query` imported from
    `@qat/tanstack-query`, or `pages` from `@qat/load/pages`, takes the compiler's `load` role.
    Its `loading`, `data` and `error` read as calls, as a load's do, and the call itself is left as
    written. Not another module's `query`, and not in `.tsx` (explicit calls there). The type view
    agrees: the shadow `.tsx` wraps the call in `__qx_load(…)`, typed so those three fields are
    values. A field already called (`q.data()`) stays one call; that is also new for `load`.
    Zero runtime bytes.
    - The load role brings the load rules with it: a setup-time read of `q.data` is QX-SNAPSHOT,
      as it is for a load.
    - Tests: the macros corpus (basic, pages, already called, nested, not another module's, .tsx)
      and the language corpus (loading is a boolean, a field-wise pass case).
  - **The shop's grid view** is a virtual of rows (chunks of `cols` products) and a virtual of
    columns (`axis: 'x'`) on one scroller. Grid: two columns of 260 px, rows 72 px. List: one
    column, rows 40 px. The markup is `role="list"`, rows `role="none"`, cells `role="none"`,
    products `role="listitem"` with their place in the whole list. A cell `<li>` inside a placed
    row `<div>` would be invalid HTML. The e2e selectors are `.products .product`.
  - **Found on the way:** an `{if}` as a virtual row's body crashed at run time: virtual styles
    each row node, and a block has no `style`. It is now `QX-VIRTUAL-ROW` at compile time (en
    and az), with a test, and docs/virtual.md says a row is one element.
  - **The shop's reactive-graph test** states the new exact sets:
    - a search writes the first row's product, its second cell, and the second row with its
      product;
    - the toggle writes the list, the second column (hidden) and the button: no row, and not
      Kettle's cell or product.
    Each case gets a fresh load cache and a reset URL. A case's `?q=` used to leak into the next.
- **D299 (2026-10-31) — 11b B1: `qat upgrade`, the ledger's runner; the public-surface check.**
  - **The rule:** no breaking change ships without its ledger entry
    (`packages/toolchain/upgrade-ledger.json`) and its codemod. A name removed from a published
    entry point or a qat/ui file needs an entry listing it in `exports`. CI fails otherwise:
    `test/surface.test.ts` against `surface.json`. That file holds 189 entries; any change asks
    for `node scripts/upgrade/surface.mjs --update`, so the next removal is seen.
    - The surface is the exported names: an entry's source parsed with oxc-parser, `export *`
      followed inside the package; qat/ui files read as `qat add` copies them.
    - A changed signature behind an unchanged name is not seen: that needs the types' diff, a
      later item.
  - **Versions:** every package was 0.9.0-rc.1 from Phase 6c to 11a, so the version could not tell
    a phase-9 project from HEAD. HEAD is now 0.9.0-rc.2, set by hand as rc.1 was; nothing is
    published.
    - The entries since then have `to: 0.9.0-rc.2`. The envelope entry's `to` moved from 0.9.0
      to 0.9.0-rc.2, the first number that carries it.
    - Versions compare as semver does, prereleases included (`upgrade/semver.js`; the ledger test
      uses it).
    - A project's version is the oldest of its qat packages' ranges in package.json, else
      node_modules, else `--from`. The upgrade moves the ranges, so a second run does nothing.
    - B3 turns the hand-written pre.json (tag `next`, no initialVersions) into a working
      Changesets pre mode.
  - **`qat upgrade [dir] [--from v] [--dry] [--json]`:**
    - It runs the shipped codemods of the entries between the two versions, in ledger order,
      through one map of pending writes: `--dry` writes nothing, and a later codemod sees an
      earlier one's work.
    - The report is changed / needs review / unchanged, plus the `addition` entries ("nothing to
      adapt"). `--json` is `upgrade` v1, a new schema in @qat/schemas.
  - **The codemods, each editing only what it proves:**
    - `0.9/ui-copies`: a qat/ui copy byte for byte one qat/ui shipped is replaced by the current
      file. The proof is `upgrade-ui.json`: the sha256 of every version of every copied file at
      each release tag, written by `scripts/upgrade/ui-history.mjs` (15 tags, 156 files, shipped
      in the tarball). A file an updated copy now imports is added, with its own imports. A copy
      the project changed is left for review. A copy nothing in src/ or index.html imports is
      named, never deleted: examples/admin's stale toggle, D297's first real case.
    - `0.9/ui-calendar-combobox-moved` (D285): an import of a name its copy no longer exports is
      pointed at the one copy of the same surface that exports it now. If no copy does, it copies
      the one current qat/ui file that does. If none, or two, it is left for review.
    - `0.9/check-json-envelope` (D176, reserved since Phase 8, now shipped): `qat check --json=0`
      in package.json scripts and .github/workflows becomes `--json`, and is left for review.
  - **The ledger** gains `ui-copies`, `ui-calendar-combobox-moved`, and 10b's and 11a's
    additions: `mode-auto`, `static-calls`, `incremental-collections`, `cold-stores`, `virtual`,
    `datagrid-options`, `load-entries`, `tanstack-query`. The schema stays v1, with three
    additive changes:
    - kind `addition`;
    - codemod status `report`;
    - an entry's `exports`.
  - **Found on the way:** `qat check` checked a module no page imports against the page's
    stylesheets, so every class of an unused qat/ui copy was QX-CLASS-UNKNOWN. That was
    examples/admin's 4 errors, and an upgraded date folder's, once its importer moved to
    calendar. Such a module is now checked against what it imports itself
    (`ProjectStyles.own`). Its stylesheet stays out of the page's. examples/admin checks with 0
    errors.
  - **The DoD test** (`test/upgrade.test.ts`) uses projects made by phase-9's own toolchain
    (`scripts/upgrade/fixture.mjs` from a built phase-9 worktree; fonts recorded by hash and
    taken from today's @qat/ui after checking the bytes). Each is upgraded, then `qat check` and
    `qat compress` run on HEAD's packages:
    - the shop template: its copies are qat/ui's as they are, its ranges move; 0 errors, it
      builds, and a second run does nothing;
    - phase-9-moves (old date and select copies, Calendar and Combobox imported from them, a
      changed badge.css, an unused toggle): 12 changes, 2 reviews, 0 errors, it builds.
    Also tested: `--dry` with `--json`; the json=0 rewrite; the version read.
  - **Docs:** docs/dev.md, "Upgrading: `qat upgrade`". Its commands run in docs-commands.
- **D300 (2026-10-31) — 11b B2: the live version transition, its design; level 0 built.**
  - **Where it lives** (the core, the qat package's frozen entries, the router, @qat/store and
    @qat/server are frozen, so nothing of it is in them):
    - `qat/version`, level 0: a new entry in the qat package, built apart, ≤ 400 B (399);
    - `qat/version/live`, level 1: the live switch;
    - `@qat/store/version`, level 2: `store({ version, migrate })`. The compiler routes a store
      literal with `version:` there, as `cold:` routes to qat/cold. The qat package cannot import
      @qat/store, a higher layer.
    - The spec's "≤ 400 B in the router or a new qat/version entry" is met by level 0's entry.
      Levels 1 and 2 are opt-in entries with their own size-limit lines. This is my reading,
      flagged for the owner.
  - **Level 0, built:**
    - `qat compress` writes `dist/versions.json` (schema `versions` v1). It lists this build (id:
      the hash of its chunk names; its chunks; module → chunk from the manifest; route paths; each
      component's state signature from the graph; each store's fields with shape and default, its
      version and migrate keys; the `qat api` operations by hash), then the earlier builds, newest
      first.
    - Up to `package.json#qat.retain` (3) earlier builds are kept, and their chunks are kept in
      dist/assets through the prune. Past that they go. A build that changes nothing keeps its id
      and adds no entry.
    - `current.added[<earlier id>]` is one pattern of the paths only this build routes.
    - When the app imports qat/version, compress writes the build's id into the page,
      `<meta name="qat-version">`. It is in the page, not in a chunk, because the id is made from
      the chunks.
    - The client: `outdated` is null until a newer build is seen, then that versions.json.
      `check()` reads the file (its URL made new each time, past caches). It runs at each
      `pushState` and `popstate`, and on `visibilitychange`. A pushed path that matches the newer
      build's `added` pattern for the running build is a full navigation, which loads the newer
      build. Nothing else reloads.
    - Found by its test: `false?.current` is not short-circuited, so `outdated` starts at null.
  - **`qat preview`: `QX-DEPLOY-NO-RETENTION`.** It is a warning when a kept build lost chunks.
    It is info when no earlier build is kept, as with a CI build from an empty dist/: the deploy
    guide (docs/compress.md, "Deploying") says to restore the deployed assets/ and versions.json
    before building.
  - **Level 2, the design:**
    - At compress, each store's fields are compared with the same store in each kept earlier
      build:
      - an added field whose start is defaultable (null, 0, '', false, [], {}): automatic;
      - a removed field: automatic, dropped;
      - a shape change, a removed field alongside an added one (a rename or a split), or an added
        field with another start: `QX-STORE-MIGRATION-NEEDED`, a build error naming the fields,
        unless the store's `version` went up and `migrate[version]` is written. Nothing is
        guessed.
    - At run time, `@qat/store/version` runs the written migrations in order, then normalizes:
      unknown fields are dropped, missing ones take their initial value. It does this on a
      persisted snapshot at load (the stored version is kept beside it) and on a live switch's
      snapshot.
  - **Level 1, the design:**
    - When the app uses `version:` or imports qat/version/live, compress builds with the
      recording build's instrumentation (`hot.c` with the signature, `hot.s` with name and tag),
      its `hot` from qat/version/live.
    - On `outdated`: the changed modules are those whose chunk name changed. The affected
      components are the running build's components in them.
    - It switches only if:
      - every affected component's signature is the same;
      - every changed store has its migrations;
      - every running `qat api` operation is in the new build with the same hash (additions
        allowed);
      - the chunk with the runtime is the same: two cores would be two reactive graphs.
    - It waits for a quiet moment: no request in flight (fetch counted: loads, mutates and form
      submits all use it), no focused input, no running animation, the browser idle.
    - It then imports the new chunks of the changed component modules and re-creates their
      instances with their states by name and tag, as dev HMR does. Changed stores are handed to
      their new module, migrated.
    - Any failure keeps the running build; the reason is in `__qat.explain('version')`.
- **D301 (2026-10-31) — 11b B2 level 2: `store({ version, migrate })`, built.**
  - **`@qat/store/version`** (442 B over the store, limit 500; @qat/store stays at 591). The
    compiler's `versionStores` routes a module whose store literal has `version:` there, as
    `coldStores` does for `cold:`. Both now share one router (`routeStores`); compress and
    `qat dev` apply both.
    - `migrate(def, state, from)`: the written steps from `from + 1` to `def.version`, in order,
      then the fields as `def.state` has them: unknown ones dropped, missing ones at their initial
      value (a copy).
    - `versionStore(def)`: a persisted state saved by another version is migrated before
      `store()` reads it, and the version is kept at `qat:<name>:v`.
    - A live switch's handoff, `globalThis.__qat_handoff['qat:<name>']` (the running build's state
      and version), is migrated into the new store, and the store is registered in
      `__qat_stores` for the switch to read.
    - StoreDef gains `version` and `migrate`, as types only.
  - **The build:** store shapes are read from src/, not from the graph, so the check runs before
    Rolldown. `qat compress` compares them with the stores of the builds it keeps and stops with
    `QX-STORE-MIGRATION-NEEDED` (each store, the build it differs from, and what to write) before
    writing anything. A store passes when:
    - every added field has a defaultable start, and none is removed alongside an added one;
    - or its version went up with a written `migrate` key in the new range.
    The JSDoc cast `/** @type {…} */ ([])` and `as` casts are read through.
  - **Tests:** the routing (compiler); `migrate`, a persisted v1 state read as v2, the handoff
    (@qat/store); the rules and a compress that stops, leaves versions.json as it was, then
    builds once `version: 2` and `migrate[2]` are written, its JS carrying versionStore
    (toolchain). Docs: docs/state.md.
- **D302 (2026-10-31) — 11b B2 level 1: the live switch, `qat/version/live`; the shop's five scenarios.**
  - **A live build:** the app imports `qat/version/live`, or a store literal has `version:`.
    Compress then compiles it as a recording build: components behind `hot.c` with the graph
    path, states `hot.s(name, kind)`, plain modules' stores and signals through `instrument()`.
    `hot` comes from qat/version/live (a new compiler option, `hotFrom`); there is no
    @qat/devtools in it.
    - Apps with server-rendered routes are not live builds: their HTML has no markers for the
      wrappers. Compress says so (`QX-VERSION-LIVE-SERVER`, info); levels 0 and 2 still apply.
  - **The import map, found by the shop:** chunks import each other by stable names through the
    page's import map, which cannot change. A newer chunk imported into an older page would get
    the older files.
    - So for each kept build, compress writes the newer build's changed chunks again under
      `assets/live/<id>/` (`versions.json` `live`). Each import points at the file itself: the
      running build's own hashed file where it is the same, the variant beside it where it
      changed. `import.meta.url` is read from the chunk's real place (its messages and assets).
    - Rewriting in the browser was not chosen: a blob URL is blocked by the app's own CSP,
      `script-src 'self'`.
  - **The runtime** (2,159 B; limit 2.2 kB, mine: the spec's 400 B is level 0's entry, D300).
    - `hot`: `c` and `s` as dev HMR has them, slimmed. A newer chunk's registration is taken only
      during a switch, so an older chunk the router loads later still renders the newer one.
      Store handoff: the running state, migrated through @qat/store/version, or copied
      field-wise for a store without a version.
    - `refusal(v)`, any of which keeps the running build:
      - the running build is not kept, or nothing was written for it;
      - the runtime chunk changed;
      - the route table changed;
      - a running `qat api` operation changed; its hash is now taken from the OpenAPI document,
        each schema it references written out, so a body schema change counts;
      - a running component in a changed module has another state signature;
      - a changed module is not one of a component or a store (what imports it would not re-run).
    - A quiet moment: no fetch in flight (counted by wrapping fetch), no focused input, no running
      animation; `requestIdleCallback` with a 2 s timeout, as headless Chrome was never idle.
      `status.reason` says what it waits for.
    - The switch: import the variants of the changed component and store chunks, re-create the
      mounted instances with their states, point changed stylesheets' links at the newer files,
      and move the meta's id. A switch that throws keeps the running build, with its reason.
    - Kept: the session's next navigation is a full one, which loads the newer build. That is the
      spec's (e).
    - `__qat.explain('version')` gives `status`.
  - **The shop:** checkout's typed values are a draft store (`stores/checkout.js`, persisted for
    the session). The form starts from it and writes back. The shop itself is not a live build:
    live switching is opt-in, and a live build changes the whole output, its recording calls among
    it. The scenarios' copies opt in, as a deploy would: `import 'qat/version/live'` and
    `version: 1` on the draft. Found on the way:
    - @qat/store cannot have a state field named `name`: a store is a function, and its `name` is
      read-only. The draft says `fullName`. Carry-over: a check, or a fix inside the frozen store's
      bytes.
    - In `.qx`, an imported store's field inside an object literal passed to a function passes
      the signal, not its value, and the type check lets it through (`initial: { email:
      draft().email }` is the way). Carry-over to the compiler.
  - **The five scenarios** (examples/shop/e2e/version.spec.js, Chrome; each builds a copy with
    `qat compress`, serves it with `qat preview`, types into the checkout, changes the copy,
    builds into the same dist/, and lets the page see it), 5/5:
    - (a) a validation changed: switched; the page not reloaded, values intact, the newer message
      at a submit;
    - (b) `address: null` added to the draft: migrated by itself, switched, intact;
    - (c) `zip` renamed to `postcode` without migrate: the build stops with
      QX-STORE-MIGRATION-NEEDED; versions.json is unchanged, the page runs on;
    - (d) the same with `version: 2` and `migrate[2]`: switched; intact, and sessionStorage holds
      the migrated draft;
    - (e) OrderRequest gains `note` (`qat api` regenerated): kept, "the api operation
      orders.create changed"; the order is placed on the running build; /done is a full
      navigation into the newer one.
  - **Refined by the full suite:**
    - QX-STORE-MIGRATION-NEEDED applies only to a state that outlives a build: a persisted store,
      or every store in a live build. A store in memory in an ordinary build starts anew with each
      page; the program-graph test adds such a field.
    - A kept chunk keeps its source map.
    - An audience build's entry lists only the components, stores and routes it holds: the
      officer build named /admin through the program's whole graph.
    - A first build without a versioned store, then one with it, moved a package chunk
      (`@qat/ui/intl/az.js`); the switch refuses that, rightly. Version the store before it needs
      a migration.
  - **Federation:** a remote built by compress has versions.json and retention. A shell's session
    is pinned to the remote build it booted with by construction: its import map is made once,
    from the qat.json it read. Tested on the payments remote: after a redeploy, every file the
    earlier qat.json named is still served.
    - A live switch per remote and an explicit `pin` option are carry-overs (a shell can only
      re-boot to change a remote's build).
  - **Tests:** the refusal rules and state by name (happy-dom), the variants' rewrite, the remote's
    retention, the five scenarios. Docs: docs/compress.md, docs/runtime.md.
- **D303 (2026-10-31) — 11b B3: governance; channels, versioned docs; what it found.**
  - **GOVERNANCE.md:**
    - today, one owner decides what is built, the budgets, and what is published;
    - where decisions are written: DECISIONS.md, RFCs, and the upgrade ledger with its rule (no
      breaking change without its entry and codemod, CI-held: D299);
    - the rules no decision skips;
    - how this changes: a maintainer per area; then three or more maintainers deciding by
      consensus, a vote, the owner breaking a tie and keeping a veto over publishing and licensing;
      a successor.
  - **RFCs (`rfcs/`):**
    - the README: when one is needed (a new package or entry point, the public API, the language,
      semantics, a budget, anything breaking), the steps (proposed in a pull request; numbered on
      acceptance; declined ones merged with the reason), the statuses and an index;
    - `0000-template.md`;
    - `0001-live-version-transition.md`, implemented: a retroactive record of D300–D302, so the
      index starts with real work.
  - **SECURITY.md:** reports go through GitHub's private vulnerability reporting (the Security tab;
    the email address stays a placeholder until the domain is set). The supported versions are
    the latest `0.9.0-rc.N` on `next`, and the latest stable once it exists.
  - **Release channels:**
    - `next`: prereleases `0.9.0-rc.N` under the npm dist-tag next;
    - `stable`: releases under latest.
    - The release workflow has a `channel` input. Its pack job stops a version that does not
      belong on the channel; the GitHub release is a prerelease only on next; the tag goes to
      `npm publish`. scripts/test/release.test.ts holds it.
    - `.changeset/pre.json` was a hand-written stub (tag `next`, no initialVersions), which
      Changesets cannot read. It is now Changesets' own pre mode: tag `rc`, initial versions those
      of 0.9.0-rc.2. `pnpm changeset status` plans 0.9.0-rc.3 for the fixed group. Nothing was
      versioned or published.
  - **Found by the channel check, a release blocker since 9b:** `@qat/toolchain` depends on
    `@qat/ui` (`qat add` copies from it), but `@qat/ui` was private, at 0.0.0. A published
    toolchain would not install, and Changesets refused the tree. `@qat/ui` is now publishable:
    0.9.0-rc.2 in the fixed group, a LICENSE, `qat` as a peer, engines. The surface check covers
    its entries.
  - **Versioned docs:**
    - The site serves the current docs and the previous minor's, under `/v/<minor>/<page>`, from
      `docs/archive/<minor>/`. `scripts/docs/archive-docs.mjs <minor>` writes it when a minor
      starts and removes any older archive.
    - The docs plugin gains `~docs/archive` (`paths`, `archived(minor, slug)`, each page its own
      chunk, its images emitted).
    - The current minor's pages are served at `/v/<current>/<page>` too, canonical at their own
      address, so those addresses keep working once the minor is archived. The route therefore
      always has paths. An empty `paths` had made `--static` leave the route to the browser and
      answer unknown addresses with the 200 shell. Fixing that in the router's entries cost the
      frozen router 1 B, so it was not done there.
    - `pages/doc.qx` renders both: the previous minor's page under a note, in en and az, linking
      the current one. Its links stay in its minor (`docHref` with a base). A page of its own cost
      the site 813 B.
    - 0.9 is the first minor, so there is no archive yet. A build with a test archive prerendered
      `/v/0.8/*` with links inside it; `examples/docs/test/archive.test.js` holds the reading and
      the links.
  - **Discussions:** `.github/DISCUSSION_TEMPLATE/` (Ideas, Q&A), with a contact link in the issue
    chooser.
    - **The owner's two settings:** enabling Discussions, and private vulnerability reporting, are
      repository settings. Nothing here changes them.
  - **Found on the way:**
    - `qat check` on examples/docs had 4 TS errors since 10b B2: `static(…)` in the type view is a
      strict-mode reserved word. The shadow now writes the scanner's `_qstat` (the same length),
      typed in qx-env.d.ts; examples/docs checks with 0 errors.
    - B2's retention put the kept builds' chunks into the page's import-map integrity list. That
      was wasted bytes in index.html, and the SRI e2e (server, static and island modes) picked an
      old chunk. `addIntegrity` takes `skip`: the kept builds' chunks and their variants. A list
      of this build's own chunks would have left out its workers.
    - The docs site's size check summed every file in assets/, the kept builds' too. It measures
      this build now (`versions.json` `current.chunks`).
    - **Raised, as measured:** the docs site's code goes from under 50 kB to under 51 kB. It is at
      50.4 kB with the versioned docs (the archive module 231 B, the note and canonical link in
      doc.qx, the route); a page of their own would have cost 813 B more.
    - Every docs page now names its current address as canonical, and `--static`'s sitemap lists
      only canonical addresses, so the `/v/<current>/…` copies stay out of it (79 URLs). A
      `<link>` inside an `{if}` within `<Head>` was not rendered on the server: a carry-over for
      @qat/head.
- **D304 (2026-10-31) — 11b B4: Vercel Edge verified; delta navigation on the edge targets; the platforms page.**
  - **Vercel Edge, in a CI job** (D192 had left it unverified, since its runtime cannot be run
    locally). `examples/vercel-edge` uses `edge-runtime` 4.0.1 (with @edge-runtime/vm 5.0.0 and
    its primitives, all from December 2024, past the two-weeks rule; installed without scripts),
    the runtime `vercel dev` runs Edge Functions in: their globals, no `process`, `require` or
    Node built-ins.
    - serve.mjs builds examples/ssr with the generic `edge` adapter, bundles
      `dist/server/fetch.mjs` into one script, and runs it there as the function. A Node front
      serves dist/'s files, as Vercel's CDN does, and streams the function's answers.
    - examples/ssr's render-mode and delta suites run against it, unchanged: 9/9.
    - The CI job `vercel-edge` runs when the edge path changes, as the workerd job does (D214).
    - Deploying to Vercel itself stays the host's part; nothing was deployed.
  - **Found by it:** the edge targets had no delta navigation. Their handler was `createHandler`
    with `withStyles` only; node's adds `withDelta`. @qat/server/delta needs no Node API, so both
    edge builds (`fetch.mjs`, `_worker.js`) now wrap it, as node does. workerd's suite (10/10) and
    the adapter tests (18) pass.
  - **Also found:** the first run's streaming test failed on the test's own front, which buffered
    the function's answer; Vercel streams. The front streams now.
  - **The platforms page** (docs/server.md#edge): one table, by platform, of what works. The
    columns are Node, Cloudflare Workers on edge-cloudflare, Cloudflare Workers and Vercel Edge
    on edge, and a static host. The rows: routes and streaming, delta navigation, forms without
    JavaScript, federation fragment and import, the live version transition's three levels, and
    Node APIs. Then where each column is tested.
    - Retention on hosts that make each deploy a fresh copy (Vercel, Cloudflare Pages): build in
      the restored last dist/.
    - Deno and Bun are named as expected, not tested.
  - **Cloudflare `nodejs_compat`:** already done (`edge-cloudflare`, D207). Nothing more was
    needed here.
- **D305 (2026-10-31) — 11b B5: the case study's measurement kit, prepared; nothing measured.**
  - **`benchmarks/case-study/`**, its dependencies already in the lockfile (lighthouse 13.5.0,
    @playwright/test).
    - `measure.mjs --app <dir> --site <url>` gathers:
      - each route's first-load bundle (gzip, chunks) and the field p75 (LCP, INP, CLS, with the
        sample count) over `--window`, through `qat budget --json` on the app's build and its
        own `@qat/vitals` endpoint (`--endpoint`);
      - the device split from the app's own counter (`--devices`);
      - Lighthouse on each route of the deployed site (`--lighthouse`: the mobile profile, the
        four categories, LCP, TBT, CLS).
      It writes `results/<site>-<date>.json` and `.md`.
    - TEMPLATE.md is the study's outline: the app; what each route loads; Lighthouse; devices;
      what changed and what it cost, said as plainly as what worked; how to reproduce.
    - PRIVACY.md says what is read (the build, the app's aggregate endpoints, the public pages)
      and what is not (nothing per user or per visit; no cookie, session or log; nothing sent
      anywhere). A study is published only with the app owner's consent, the app named only if
      they agree.
  - **Identifier-free by construction:**
    - an endpoint off the site's origin is refused, as `qat budget`'s are (D207);
    - the device counter must be an object of counts per device class (mobile, tablet, desktop,
      other), and any other key is refused, so a counter holding rows or identifiers cannot be
      read;
    - the vitals beacon carries no device field, and none was added: the split is the app's own
      aggregate.
  - **Tests:** scripts/test/case-study.test.ts runs the kit on the shop's build with a vitals file
    and a device counter (bundles, p75 from 4 samples, shares, the filled report), and checks the
    refusals.
  - **The study itself** is written when the owner names an app: a Phase 14 deliverable if none
    comes earlier.
- **D306 (2026-10-31) — Phase 11b closed: governance and operations.**
  - **Built:**
    - the 11b opening (D298): `query()`/`pages()` read as a load in .qx; QX-VIRTUAL-ROW; the
      shop's grid on two axes;
    - B1 (D299): `qat upgrade`, the ledger's codemods, the public-surface check, 0.9.0-rc.2;
    - B2: the live version transition. Level 0 (D300): versions.json, retention, qat/version at
      392 B, QX-DEPLOY-NO-RETENTION. Level 2 (D301): @qat/store/version at 442 B,
      QX-STORE-MIGRATION-NEEDED. Level 1 (D302): qat/version/live at 2,159 B, build-written
      variants;
    - B3 (D303): GOVERNANCE.md, rfcs/, SECURITY.md, the next/stable channels, versioned docs,
      discussion templates, @qat/ui publishable;
    - B4 (D304): Vercel Edge verified in its runtime, delta navigation on the edge targets, the
      platforms table;
    - B5 (D305): the case study's kit.
    - Frozen packages: none grew (core 4,131 B; store 591 B; router 2,876 B).
  - **DoD:**
    - `qat upgrade` from phase-9 to HEAD with zero manual edits: met. The shop template, and a
      project with moved copies, check with 0 errors and build.
    - The live version transition's five scenarios: green (5/5 in Chrome).
    - Governance files in place, nothing published: met. Two repository settings are the owner's:
      Discussions, and private vulnerability reporting.
    - Edge platforms documented and verified: met (workerd; Vercel's Edge Runtime, 9/9).
    - The measurement kit: met; the study waits for an app.
  - **Gates measured on a loaded machine:** load averages of 8–10 during the e2e runs, and 25 in
    the last full run. That run failed 8 tests in 10 files; rerun when the load had fallen, those
    10 files passed (1,289 tests), as did workerd (10/10). Full shop
    and docs runs failed tests that passed when rerun alone, twice (the shop's server mode,
    the docs' phone sheet and first-load). They are listed as load flakes, not regressions. The
    timed gates still wait for Phase 14's measurement day (D292, D297).
  - **Carry-overs:**
    - **12:**
      - a live switch for server-rendered routes (markers in the server's HTML);
      - per federation remote, with an explicit pin;
      - @qat/store's `name` field (a store is a function: a check, or a fix in its bytes);
      - .qx passing an imported store field's signal inside an object-literal argument;
      - `{if}` inside `<Head>` not rendered on the server;
      - the public surface by signature, not names only (a types diff).
    - **14:**
      - the official 100k virtual table (D297), and 10b's windows;
      - the case study, when there is an app;
      - the first `changeset version` and publish (the owner's);
      - the security email's domain;
      - Deno and Bun runs of the edge build.
    - **Owner, any time:** enable Discussions and private vulnerability reporting.
- **D307 (2026-10-31) — Phase 12 A3, A4: a store field named `name`; a store field in an object
  literal given to a call.**
  - **A3, @qat/store (frozen):** a store is a function that reads its view, so its own `name` and
    `length` are read-only and a state field so named could not be set. Fields are now defined
    (`Object.defineProperty`), not assigned. The store is 590 B (was 591): zero net bytes, the
    baseline lowered. Actions stay assigned: defining them too cost 4–9 B, so an action named
    `name` or `length` is still not supported. qat/cold took the
    same fix (1,679 B, under its 1.7 kB). Tests: read, write, persist and the view for `name` and
    `length`.
  - **A4, the compiler:** an imported store field read at setup inside an object or array literal
    that is an argument of a call (`form(x, { initial: { email: draft.email } })`) is its value:
    `u(draft).email`. Unchanged, as before: a field given directly (`go(draft.email)`, the
    callee decides), a field read in a closure (read live), a method call and an assignment
    target. Corpus: the output, and the value's type at run time.
- **D308 (2026-10-31) — Phase 12 A5: `{if}` and `{switch}` inside `<Head>`.**
  - **The cause:** `<Head>` (frozen, browser and server) reads its children once and keeps the
    elements. A block's output is a marker and a branch, not an element, so a conditional
    `<link rel="canonical">` was dropped on the server (and in the browser).
  - **The fix is the compiler's, zero bytes in @qat/head:** inside `<Head>` imported from
    `@qat/head`, `{if}` compiles to a conditional expression and `{switch}` to a switch that returns
    the case's elements. Both are read when Head reads its children. A `Head` from any other module
    keeps reactive blocks. `{for}` is unchanged; none of the apps needed it.
  - **The rule, documented in head.md:** the choice is made once, at setup. Attributes stay reactive.
    For a choice that changes later, put the `<Head>` inside the `{if}`.
  - **Model equivalence:** the output changes only inside such a `<Head>`, where the old output
    rendered nothing.
  - **Tests:**
    - the corpus (the output; another module's Head; document.head in the browser);
    - the server's carry test (the server's `<head>`, then resume);
    - the docs site: doc.qx's canonical link back in `{if}`, plus an e2e check that each page has
      one canonical link (/docs, /state, /v/0.9/state).
- **D309 (2026-10-31) — Phase 12 A6: the public surface by signature.**
  - **What is kept:** `packages/toolchain/surface-types.json` holds each published entry point's
    names (94 entry points, 612 names) with their types, as TypeScript's checker writes them:
    - functions by their signatures (overloads too) and their own properties;
    - classes by constructor, statics and public members;
    - interfaces by their members, type aliases by their body, with type parameters as written.
    Paths are repository-relative. A run of string literals in a union is sorted: the checker's
    order follows type creation, which an unrelated edit can change. qat/ui's `.qx` files keep
    names only (surface.json).
  - **The check:** `scripts/upgrade/surface.mjs` (CI: test/surface.test.ts) prints a changed
    signature as a `.d.ts` diff of its entry point. A name whose signature changed needs a ledger
    entry listing it in `exports`, as a removed name does. The kind is `addition` when old code
    still compiles, `breaking` with its codemod when it does not. The author classifies; the check
    sees that a change happened.
  - **Why the author classifies:** a cross-version assignability check would need both versions'
    types in one program. Their names collide and the old text refers to types that may be gone.
    One rule (every change is listed) is simpler, and the diff is in front of the reviewer.
  - **Since 0.9.0-rc.1:** 32 signatures changed: options, overloads and fields added. They are listed
    in one ledger entry (`signatures-rc2`, addition). Two of them hold more for tools that read them:
    `Expose.file` is optional, and DIAGNOSTICS entries carry a docs page. A test rebuilds rc.1's
    signatures from `git archive` and requires each change to be in the ledger.
  - **Where it lives:** `src/upgrade/signatures.js` imports `typescript`, the toolchain's optional
    peer. Only the repository's script and test load it; the CLI does not. It takes 1.5 s over the
    whole surface.
- **D310 (2026-10-31) — Phase 12 A1: server-rendered routes in the live switch.**
  - **What was in the way:** D302 kept apps with server-rendered routes out of live builds; the
    wrappers' markers were not in the server's HTML. Measured, the wrappers claim the server's nodes
    as any resumed component does. Only the two markers, fresh nodes, were put elsewhere by the
    claim (after the instance).
  - **The fix in qat/version/live:**
    - At mount, a wrapper whose start marker is not right before its first node puts both markers
      around its nodes. In a client-rendered page they are already there; nothing moves.
    - The server's build has no wrappers and needs none.
  - **Re-created from the seed and the current state:** a re-created component keeps its states by
    name and kind, as before. Its `load` now starts with the running one's data. The newer load's
    first call to its function passes an aborted signal: it tracks what the function reads, and a
    function that hands the signal to `fetch` makes no request. This is how `@qat/resume` seeds a
    load. It holds in client-rendered builds too.
  - **The markup check (Level 0 otherwise):**
    - A resumable live build writes `markup` into versions.json: each component module and a hash
      of its templates.
    - A switch needs every changed module's markup to be the same. A component still waiting to
      claim the server's HTML (`later`), and the newer server's next pages (delta navigation),
      need the markup the page was rendered with.
    - A changed template keeps the running build, with the reason
      (`src/layouts/shell.qx: its markup changed`); the next navigation loads the newer build.
    - It is per module, not per component: a changed template in a module refuses even for a
      component that is not running. That is conservative, and correct.
  - **QX-VERSION-LIVE-SERVER** is no longer emitted (it was an info note in compress, not a
    registered code).
  - **Size, raised as measured:** qat/version/live is 2.31 kB, up 150 B from 2,159 B. The limit
    goes from 2.2 kB to 2.4 kB. The bytes: the markers' placement, the load seed and the markup
    check. No frozen package changed.
  - **Tests:**
    - unit: the markup refusal;
    - server (happy-dom): a live build claims the server's nodes with each instance between its
      markers; a real switch on a resumed page imports the newer card's variant where `live()`
      imports it, re-creates it in place with its state and its load's data, makes no request, and
      leaves the page's other nodes as they were;
    - the shop in Chrome, QAT_MODE=server, with the server restarted as a deploy restarts it:
      (f) scenario (a) on a resumed page switched in place, the claimed shell's node the same;
      (g) the resumed shell's markup changed, so the build was kept and the next navigation loaded
      the newer one. All seven version scenarios pass.
  - **And D309's check, found by this change:** renaming a parameter (`hot.l`'s `_n` to `name`)
    counted as a changed signature. A parameter's name is not something a caller adapts to, so the
    comparison now leaves names out. The stored text keeps them, for the `.d.ts` diff.
- **D311 (2026-10-31) — Phase 12 A2: federation remotes in the live switch, one at a time.**
  - **The entry:** `@qat/federate/live` (800 B; limit 850 B, qat/version/live not counted). It is
    built apart, so `@qat/federate` (frozen, 1,947 B) is unchanged. A shell imports it. A remote
    takes part when it is a live build: it imports `qat/version/live`, the rule an app follows.
  - **What a remote's build adds:**
    - `qat federate` writes `build` (its versions.json id) into `qat.json`, and `contract` (a
      12-hex hash of `custom-elements.json`) when it defines elements.
    - A live remote's hot ids carry its name (`payments:src/pages/checkout.qx`): the page holds the
      shell's components and every remote's in one registry.
  - **The decision, per remote.** When the page comes back or navigates, each remote's `qat.json`
    is read again (`no-store`). For a newer build:
    - pinned (`pin: ['payments']` in the shell's qat.federate.js): not switched;
    - another contract: kept, `its contract changed (custom-elements.json)`, since the shell was
      checked against the elements it booted with;
    - a React, Vue or Angular remote: kept, and the next full load has it. Their elements are
      defined once and mount through the import map, which cannot change.
    - otherwise qat/version/live's `into(v, base, running)` decides, with the remote's directory as
      `base`, from its versions.json, and switches at a quiet moment.
    A kept remote holds back no other. `__qat.explain('remotes')` gives each one's state and reason.
  - **qat/version/live, generalized:** `refusal(v, running)` and `into()` serve the shell and each
    remote alike. The shell's own switch goes through `into()` too. It stays at 2.39 kB, under its
    2.4 kB limit: one refusal message was shortened ("nothing to switch: not a live build, or
    nothing changed").
  - **Found by the remote's e2e:** a remote's chunks import each other by hashed names. A changed
    page therefore renamed its route table's chunk, and the switch refused ("src/routes.js
    changed"). The fixes:
    - A live remote's versions.json has `code`: each module's chunk hashed with the hashed names it
      imports left out. A switch compares that.
    - The live variants rewrite a hashed relative import: to the running build's file when it has
      that file, else to the variant beside it.
  - **`pin` costs @qat/federate nothing:** storing it in `federate()` cost +12 B in a frozen
    package. The inline boot that `qat dev` and `qat compress` write sets `__qat_federation_pin`
    before calling `federate()`; FederateOptions documents the option.
  - **The federation example's shell** imports `@qat/federate/live`. Its suites pass: 22 built
    (1 skipped) and 7 dev.
  - **Tests:**
    - unit: a switch decided from the remote's versions.json with its directory as base; a contract
      change keeps only that remote while the other switches; pinned, framework and refused
      remotes, each with its reason;
    - toolchain: the boot keeps `pin`; variants point at the running file or the variant;
    - Chrome (examples/federation/e2e/live.spec.js), on copies of payments and account served on
      their own ports through the shell's overrides:
      (1) payments deployed with a changed handler switches in place, its tips kept, the newer
      handler in force, account untouched;
      (2) payments' element gains a prop and account changes in the same round: payments is kept
      for its contract, while account's profile is re-created with its load's data and no new run.
    - The federation e2e needs Node ≥ 22.22.3 for the Angular CLI. It ran on 24.22.
  - **Ledger:** `live-remotes` (addition) lists the three signatures that changed: FederateOptions
    (pin) and `refusal`.
- **D312 (2026-10-31) — Phase 12 B1: `qat/sync`, shared state that merges after time offline.**
  - **The CRDT, chosen by size and merge semantics (measured in a scratch install, nothing added):**
    - Yjs 13.6.33 (Doc, Array and Map, minified): 28,980 B gzip;
    - Loro 1.17.1: 1,202,156 B gzip of WASM (and under two weeks old);
    - Automerge 3.5.0: 1,142,170 B gzip of WASM.
    None fits the 3 kB gate, so the CRDT is Qat's own, op-based. Objects are LWW maps (Lamport
    clock, then client id). Arrays are RGA: an insert goes after its element and past newer inserts
    there. Removals are tombstones, and `a[i] = v` is an LWW register on the element (a removal
    wins). A written value is copied in, its nodes' ids derived from the op's, so every replica
    builds the same tree. Ops are idempotent; one whose node or element has not arrived waits. A
    map's key order follows arrival and may differ between clients: order belongs to arrays.
  - **Sizes:** `qat/sync` 2.17 kB gzip with the CRDT (limit 3 kB). The CRDT alone is 665 B (limit
    1 kB). `qat` and `qat/deep` are not counted. It is built apart: frozen packages unchanged.
  - **The API:** `shared(initial, { room, version?, migrate?, persist?: 'local', url? })` is read
    and written as a deep `state`. `room(doc)` gives `status` (connecting, open, offline, outdated,
    denied), `pending`, `present(state)`, `others` and `me`. `Secret<T>` is reserved as a type.
    The initial value's nodes have fixed ids, so clients agree on a fresh room without an op.
  - **Transport:** a WebSocket to this origin's `/__qat/sync` (or `url`), with backoff from 0.5 s
    to 10 s plus jitter. Writes are pending until the relay echoes them; a reconnect resends them,
    and the relay dedups by id. `persist: 'local'` keeps the log and pending writes across a reload.
  - **Versions:** the first client of a newer version raises the room's and runs its `migrate`
    steps as writes, after the log is applied. Older clients, connected or joining later, are closed
    with 4009 (`outdated`) and do not merge. Two clients migrating at once can both insert: a
    documented v1 limit.
  - **The relay, `@qat/sync-server`** (258 LOC with its stores; `ws` 8.22.0, the toolchain's):
    - `relay({ store, cap })`, `attach(server, r, { onJoin, path })`. onJoin refuses with 4003,
      the cap (default 5 MB) closes with 4013, and both read as `denied`.
    - Stores: `memory()`, `file(dir)`, and `postgres(client)` for any `query(text, values)`
      client. No driver is bundled.
    - Saves are batched (50 ms), and `flush()` writes the rest.
    - It never reads content: ops are kept by id and counted in bytes. The inspector
      (`qat-sync-server --room`) prints version, size and clients only.
    - scripts/build.js now leaves a package's `dependencies` external, as it does its peers. Only
      this package has any.
  - **qat dev and qat preview** serve the relay at `/__qat/sync`, with rooms in
    `node_modules/.qat/sync`. qat dev's HMR socket now routes its own upgrade (`noServer`), so
    the two share the server. qat preview wraps a server build that uses qat/sync with `withSync`.
  - **Server rendering:** `withSync(handler, r)` mirrors the relay's rooms into the server's
    `shared()` documents. Documents made before it (the app's modules load first) wait for it.
    A page that read a room gets its log in `<script id="qat-sync">` and
    `Cache-Control: private, no-store`. The HTML is buffered to add them.
  - **QX-SYNC-STATIC:** qat/sync reached by a static route is an error (in `modes.ts`, with the
    route checks).
  - **Devtools:** a Sync tab (rooms, status, version, operations, pending, others) through the
    agent's `sync()`; qat/sync registers its rooms on `__qat_rooms`.
  - **Gates:**
    - 1,000 concurrent operations: merging 500 into 500 takes a median of 11.97 ms (max 12.93,
      20 runs) on this machine, against ≤ 50 ms; the CI test asserts < 50 ms;
    - three replicas, each op delivered alone in a shuffled order: one document;
    - zero bytes in frozen packages.
  - **Tests:**
    - qat/sync with the relay in process: merge, deep reactivity, offline and reconnect,
      presence, deny, versions, server mirror and page seed, persistence;
    - the relay over real sockets: broadcast and confirmation, onJoin, cap, versions, presence,
      file and Postgres persistence, the inspector, withSync;
    - the SSR path: rendered, seeded, private, resumed with no node made again;
    - examples/sync in Chrome, two contexts: add, done and remove; presence; offline merge in one
      order; a concurrent edit, the same on both.
  - **The no-network test** now covers the new code: the relay socket, the configured remotes'
    manifests (@qat/federate/live), and a relay that only listens.
  - **Ledger:** `sync` (addition; the devtools' TABS).
- **D313 (2026-10-31) — Phase 12 B2: live server signals.**
  - **The client, `qat/live` (499 B, limit 500 B):** `load(fn, { live: true, key })` in `.qx`
    compiles to `live(createLoad, fn, options)`. It is built apart; frozen packages unchanged.
    - The page holds one session with its own server, at this origin's `/__qat/live`.
    - The keys go out once per burst (a timer). A push `[[key, value], …]` is each matching load's
      data, written as `mutate` writes it, so only the bound nodes change.
    - With the connection lost, `stale` is true. When a new session starts, every live load fetches
      again ("stale on disconnect → normal refetch").
    - `qat/live/ws` (160 B, limit 200 B) swaps Server-Sent Events for a WebSocket. It sits apart so
      the core stays under 500 B.
    - The key is JSON as the page wrote it, and the server answers with the same text, so no
      canonical form is needed.
    - `QX-LIVE-KEY`: a live load needs a key, unless an api operation keys it.
    - The `live` option is typed in the compiler's `qx-env.d.ts` only. Adding it to @qat/load's
      LoadOptions moved that frozen package by +1 B: esbuild names identifiers by the source's
      character frequency, so the field's name alone shifts them.
  - **The hub, `@qat/server/live` (1.62 kB, server only, reported):**
    - `live({ resolve, cap = 50, every = 50 })` resolves a key `['stock', '5']` by
      `resolve.stock(['5'], request)`, with the session's own request, so the auth is the
      request's.
    - `hub.changed(...parts)` re-resolves the matching keys per session and pushes only those whose
      JSON differs, once per `every` window.
    - A new key is pushed its value at once, so a load that read an older one is corrected.
    - Endpoints: SSE `GET`, `POST ?s=` with the keys, `GET ?k=` for a single read (private).
    - `withLive(handler, hub)` puts the endpoint beside the app, and answers the server render's
      `fetch('/__qat/live?k=…')` in process with the page request's headers.
    - Adapters: `postgres` (LISTEN/NOTIFY, the payload a key's parts), `poll` (poll and diff), and
      `sqlite` (`PRAGMA data_version`, moved by writes from other connections).
  - **Found by the shop's version e2e:** a page that left while a push was pending made the hub
    write to a closed stream. The write threw in a timer and killed `qat preview`. Writes to an
    ended session are now dropped (regression test).
  - **Transports and where they run:**
    - WebSocket: `@qat/sync-server`'s `attach(server, relay | null, { live })` serves
      `/__qat/live` (the relay now 280 LOC).
    - Node: in process.
    - workerd: a request cannot write to a stream another request opened. The hub lives in a
      Durable Object (miniflare test, `examples/workerd/test/live.test.ts`).
    - Vercel Edge: documented, not run. Run the hub on Node or feed it from a shared bus.
  - **The convention:** `server/live.js` (its default export a hub). `qat dev` and `qat preview`
    serve it, SSE and WS, and a server build's handler is wrapped with `withLive`.
  - **Consumers:**
    - the shop's stock count on the product page (SQLite);
    - the admin's order statuses (SQLite), merged into the page's orders by `watch`, so another
      session's write shows in its row.
    In both examples, "another session" is another process writing the database. That is the
    change B3's conflict check will meet.
  - **Tests:**
    - hub: the first push and pushes that differ, coalescing, cap, isolated sessions by cookie, a
      single read, withLive, a disconnect, a page gone mid-push, the three adapters;
    - qat/live: shared keys, stale and refetch, keys that move, dispose;
    - compiler: the output, QX-LIVE-KEY, and a push writing the same text node;
    - WebSocket through attach; workerd;
    - Chrome: shop on preview, dev and QAT_MODE=server (the count streamed in the page's data
      chunk, then live; only that node changes); admin (the row updated in place). The admin suite
      (6/6) and the shop's version scenarios (7/7) pass.
  - **The no-network test** now covers qat/live, qat/live/ws, the hub and the toolchain's
    live-server: requests go only to `/__qat/live` on this origin.
  - **Ledger:** `live` (addition; attach's signature).
- **D314 (2026-10-31) — Phase 12 B3: scenarios, `qat/scenario`.**
  - **The runtime (1.67 kB, limit 2 kB):** built apart; frozen packages unchanged.
    - `scenario({ name })` → `s`. `s.of(x, name)` is a copy-on-write view of deep state: an object
      by key, an array copied whole on its first structural write. Reads fall through to the real
      value until the branch writes one. A per-target version signal reruns whatever read the target
      when the branch first writes to it.
    - `s.mutate(target, apply, commit)` applies `apply` to the branch at once and queues the step.
      `s.run(fn)` makes the scenario current for `scoped(x)`.
    - `s.diff()` names each field `root[id].key`: the root's name, an element by its `id`, else its
      index.
    - `s.discard()` drops the branch.
    - `commit({ transaction })` throws: reserved.
  - **The commit, ordered and not atomic:**
    - First the conflicts: every field the branch wrote whose real value is no longer the value it
      had at the branch's first write. That is `{ ok: false, code: 'QX-SCENARIO-CONFLICT', fields }`,
      and nothing is committed. A qat/sync document's views are marked (`__qat_shared`) and merge
      instead; that cost qat/sync a few bytes, now 2.17 kB of 3.
    - Then each step in order. A write is made to the real state. A mutate is applied and then its
      request awaited; if the request is refused, the mutate's top-level fields are put back.
    - The first failure stops the commit with `{ done, failed: { step, error }, left }`. The branch
      stays open with the steps left.
  - **Scopes:**
    - `within(s, render, cache?)` renders under the scenario. It runs as a component of its own: on
      the caller's owner, the scenario was seen by the caller's other children. The admin e2e
      found this, since `<Compare>`'s main side began reading the branch after a live push, and a
      unit test now holds it.
    - In a file that imports qat/scenario, `<App scope={s} />` compiles to
      `within(s, () => component(App, …), LoadCache)`. The cache token is passed when the file uses
      @qat/load, so the scenario's loads have their own cache. Components of qat/scenario keep their
      `scope` prop (`<Compare scope={s}>`).
    - `<Compare scope={s}>` renders its render prop twice (`data-side` main and scenario).
  - **Diagnostics:**
    - `QX-SCENARIO-UNTRACKED` (warning): calls that act on the world (fetch, sendBeacon, storage
      writes, indexedDB.open, XMLHttpRequest, WebSocket, EventSource, `document.cookie`) inside
      `s.run(fn)` or a mutate's `apply`. The check follows the file's own functions that these
      call; a mutate's `commit` is where such calls belong. `qat check --strict` makes it an error
      (lint level `scenario-untracked`).
    - `QX-SCENARIO-STATIC`: qat/scenario reached by a static route.
  - **The admin demo, "Try: move to courier":**
    - the picked open orders go into a scenario of `setStatus` mutates;
    - the table, the side sheet and the page's derived values read `seen`, the branch's view;
    - `<Compare>` shows the count on the way now and with the change; the diff is listed;
    - Commit and Discard work. With a second, live session (B2's hub: another process writes the
      status), Commit stops with the conflict naming `orders[10479].status`.
    - Chrome: 3 scenario tests; the admin suite passes 9/9.
  - **Not done in v1, carried to Phase 13 and listed in the report:**
    - SSR with a scenario id: a scenario lives in the page; a server render shows the page's state;
    - router `keep` per scope, and a test that navigation keeps the scope. `within` wraps whatever
      it renders, the router too, but this is untested;
    - warming cold fields before branching: a cold field released to IndexedDB is read through as
      the store restores it, but the branch does not wait for the restore;
    - names from graph ids in the diff: the diff uses the names the app gives;
    - "a customer page in the scenario": the admin has no customer page;
    - `secret()`/vault stores cannot be branched: Qat has no such store yet, so the rule waits for
      it.
  - **Found by the full suite (B2's live loads in older suites):**
    - The full run hung. The live hub's timers (the SQLite poll, the SSE pings) kept processes
      alive, and a server with an open SSE stream never finished `close()`. The timers are now
      unref'd, and `qat dev` and `qat preview` drop open connections when they close.
    - devtools' restore promises no API call (D211). The product page's live stock load was not
      in the recorded bug. The stock load is added to `bugs/cart-checkout.json`; a fresh recording
      changed unrelated step selectors, so only that entry was taken from it. The recorder now
      waits for the count. The in-test recording answers the hub's read, as the server would.
- **D315 (2026-10-31) — Phase 12 B4: the owner's two traces.**
  - **`scripts/test/docs.test.ts` connecting to :3000:** the qat/version example calls `check()`,
    which reads `/versions.json`. Under happy-dom the page is `http://localhost:3000`, so a real
    connection was tried and its refusal logged; the example swallowed the error and passed. The
    docs examples now run with a `fetch` that refuses at once, so they never reach a network. No
    library change.
  - **`dist-pwa/` in `qat check`:** the stylesheet scan left out `dist/` only, so the `--pwa`
    build's CSS was read as source (QX-UI-FOCUS-REMOVED on built qat/ui). It now leaves out
    `dist-*/` too, and the focus test holds it. The shop checks with 0 errors.
- **D316 (2026-10-31) — Phase 12 B4: the Yjs adapter, `@qat/sync-yjs` (the owner's note on B1).**
  - qat/sync's own CRDT covers lists and maps. For rich text, the docs point to this optional
    package: 88 lines (cap 150), 1.01 kB gzip without qat and yjs. Its limit is 1.1 kB, mine; the
    prompt set only the line cap.
  - It carries a Yjs document through the same relay, in a room of its own. Each Yjs update is an
    op `[id, base64]`, which the relay keeps by id and never reads. Updates merge in any order, so
    a reconnect sends what is pending and takes what it missed. `text(name)` and `map(name)` give
    the Yjs type and its value as a signal.
  - yjs 13.6.33 (37 days old) and lib0 0.2.119 (32 days) are a peer dependency, pinned as dev
    dependencies, installed with `--ignore-scripts`.
  - Tests: two editors through the relay in process. Concurrent inserts make one text, and offline
    edits merge on reconnect.
- **D317 (2026-10-31) — Phase 12 closed: collaboration.**
  - **Built:**
    - Part A (D307–D311): store fields `name` and `length` (store 590 B, lowered); a store field in
      an object literal; `{if}` in `<Head>`; the surface by signature; the live switch on
      server-rendered routes, with the markup check; each federation remote switched alone, `pin`,
      a contract change keeping only that remote.
    - B1 (D312): qat/sync with its own CRDT; @qat/sync-server; qat dev and qat preview as the
      relay; QX-SYNC-STATIC; the devtools Sync tab; examples/sync.
    - B2 (D313): live loads; qat/live and qat/live/ws; @qat/server/live and its adapters;
      `server/live.js`; the shop's stock and the admin's statuses.
    - B3 (D314): qat/scenario; `<App scope>`; `<Compare>`; the ordered commit with conflicts;
      QX-SCENARIO-UNTRACKED (`--strict`) and QX-SCENARIO-STATIC; the admin's "Try: move to
      courier".
    - B4: docs/collaboration.md, tested against the code and the examples; the owner's two traces
      (D315); @qat/sync-yjs (D316).
  - **Sizes (gzip; frozen packages: none grew):**
    - qat/sync 2.17 kB of 3 kB (the CRDT 665 B), qat/live 499 B of 500, qat/live/ws 160 B,
      qat/scenario 1.67 kB of 2 kB;
    - qat/version/live 2.39 kB (limit raised from 2.2 to 2.4 kB as measured, D310),
      @qat/federate/live 800 B, @qat/sync-yjs 1.01 kB (limit 1.1, mine);
    - @qat/server/live 1.62 kB (server only), @qat/sync-server 280 LOC.
  - **Gates:**
    - merge: 500 ops into 500 concurrent ones, median 11.97 ms (≤ 50 ms), this machine;
    - unit: 250 files, 5,351 tests;
    - e2e:
      - shop: build 29, preview 37 + the reruns, dev 34 + the reruns, server mode 26 + the reruns;
      - admin 9, sync 4, docs 130, ssr 13, workerd 10, vercel-edge 9;
      - federation 22 (1 skipped) and dev 7.
    - lint, typecheck and size: green.
  - **Found by the final gates:**
    - the stock count's green failed axe's contrast check;
    - the CSP spec's document route waited on the live stream.
    Both fixed (d01a1ca); the specs pass in preview, dev and server mode.
  - **Carry-overs:**
    - **13** (B3's v1 limits, D314):
      - SSR with a scenario id;
      - `keep` per scope, and a navigation test;
      - warming cold fields before branching;
      - diff names from graph ids;
      - a customer page in the admin scenario;
      - the branch rule for `secret()`/vault once such stores exist.
      Also:
      - the live switch for framework (React/Vue/Angular) remotes;
      - the markup check per component instead of per module;
      - two clients migrating a shared room at once.
    - **14:**
      - the CRDT fuzz gate (N clients, random op sequences, ≥ 10k iterations, convergence: the
        owner's);
      - Vercel Edge SSE as a CI job (the owner's);
      - the merge gate on CI's machine;
      - the idle-machine measurements carried from 10–11b.
    - **Owner, any time:** GitHub Discussions and private vulnerability reporting.
- **D318 (2026-10-31) — Phase 13.1: `Secret<T>`, build-time provenance.**
  - **The runtime, `qat/secret` (198 B, limit 200):**
    - `secret(v)` returns a Proxy over a four-key table (toString, toJSON, valueOf,
      Symbol.toPrimitive). Each of those returns `[secret]`; any other key reads through to the
      value. It enumerates and spreads as those four names only, never as the value.
    - A method runs on the wrapper. Array and object methods work; a string's sees `[secret]`, so a
      string is revealed to compute with it (not `bind`, which was bigger and leaked the value).
    - `reveal(s)` is `s?.[S] ?? s`. Built apart; frozen packages unchanged.
  - **The analysis (`compiler/src/secrets.ts`), a program pass over every module of the app:**
    - lexical scopes, imports resolved to their exporters' bindings (re-exports too);
    - flow-insensitive and context-insensitive taint, iterated to a fixed point and memoized per
      round;
    - sources: `secret(…)` and every field of a vault store. Propagation:
      - property, destructuring, template, concatenation, array and object;
      - a call into the app's functions (arguments to parameters, the return to the call);
      - a method given a secret marks its object; a secret's method's callback receives it;
      - closures (a function value carries what it returns);
      - `derived`/`state`/`load`;
      - props (named, or `props`), children, an emit's payload to the parent's handler,
        `provide`→`inject` by token;
      - `{for}` items and `for…of`.
    - The seven sink families, each an error with the path (`token → build() → payload →
      fetch()`); QX-SECRET-IN-SCENARIO (Phase 12's reserved slot) and QX-SECRET-IN-SYNC, now
      enforced.
    - The response of `fetch()` is not a secret.
    - QX-SECRET-ESCAPES-UNCHECKED is a warning that names the boundary: a package's function or
      object, an unknown global, `as any`, a dynamic key on an object the app does not hold, a
      method chosen by name, eval-like code, a bridged or package component's prop.
      `--strict-secrets` (and lint `secret-escapes-unchecked: error`) makes it an error.
      QX-SECRET-REVEALED (info) marks each `reveal()`.
    - qat's macros and the browser's schedulers run the app's own code: no boundary.
  - **Where it runs:**
    - `check()` runs it only when an app has secrets: the compiler's `qat check --no-types`,
      `@qat/language`'s `checkAll` and `qat mcp check`;
    - `qat compress` runs it before Rolldown, and an error stops the build;
    - `qat dev` and `qat compress` compile with `secrets`, so the markup's dynamic text and
      attributes are `() => reveal(x)`: a secret shown in its own view is its value. This is the
      allowed sink, and it changes compiled output only for apps with secrets.
  - **Found by the examples gate, before any example went green:**
    - Function values first carried any secret their body mentioned, even inside `reveal()`. A
      revealed auth header then spread a warning through the admin's whole UI, so a function value
      now carries only what it returns, and the sinks inside it are checked where they are.
    - The analysis was quadratic: `check` on the shop took minutes and a parity test 1,060 s. Per
      round memos (and nothing at all for an app without a secret source) bring the shop to 40 ms,
      admin 34 ms, docs (170 files) 65 ms.
  - **The proof on the examples:**
    - the shop's session token is a secret, sent only in its API client's authorization header,
      revealed there;
    - the admin's credentials are a secret, read at the first request (the module also runs on the
      server), and revealed into that request's header;
    - every app under `examples/*` gives no error and no warning; the two give one
      QX-SECRET-REVEALED each.
    - My reading: "zero secret diagnostics" means no errors or warnings. A token meant for the
      app's own server must be revealed, which is the explicit, info-level act the spec describes.
  - **The corpus (`compiler/test/corpus/secrets.test.ts`):**
    - 87 flows, each with its expected codes: every sink family; every propagation the prompt lists
      (property, template, concat, array, object, return, closure, async/await, derived, store
      field, prop, emit, provide/inject, shared, scenario, bridged prop, third-party, dynamic key,
      `any`); reveal; vault fields;
    - 8 clean cases;
    - false negatives 0; false positives 0 on the clean cases and on `examples/*`.
  - **Surfaces:**
    - `Secret<T>` is branded: a secret is not a `string` to TypeScript, and `reveal` is the one
      `Secret<T> → T`. Tested in `.ts` and `.tsx`; `.qx`'s shadow TSX imports the same types.
    - The LSP hover over a secret is a card: `🔒 secret` and its path, never the value
      (`secretFlows`).
    - devtools and `__qat.explain` show `🔒 secret`: the agent's and the dev client's summaries
      detect the wrapper. Snapshots and `report()` serialize it as `[secret]`.
    - `qat mcp` returns code and graphs only, so never a value.
  - **Docs:** docs/secrets.md (the sink table, verified and not verified, the runtime);
    docs/runtime.md.
- **D319 (2026-11-01) — Phase 13.2: `@qat/vault`, device-encrypted and server-blind stores.**
  - **The API:**
    - `store({ persist: 'vault' })` compiles to `vaultStore` from `@qat/vault` (`vaultStores` in
      compiler/src/cold.ts routes the module's `store` import, as `cold:` and `version:` do; it runs
      before them). With `sync: true` it compiles to `syncStore` from `@qat/vault/sync`.
    - @qat/store is frozen: its source gains only the types `'vault'` and `sync?` (its minified
      bytes are the same size; esbuild swapped two mangled names).
    - `vault` is one controller per origin: `status`, `weak`, `ready`, `passkeys`, `create`,
      `unlock`, `recover`, `lock`; plus `configure({ url, session })`.
  - **The keys — WebCrypto only, no primitive of Qat's own:**
    - The root is 128 random bits, shown once as 12 BIP-39 words. We use the list and its checksum,
      not BIP-39's PBKDF2 seed: the prompt asks for HKDF.
    - Every key is HKDF-SHA-256 from the root (`data:<store>`, `sync:<store>`, a `check` value).
      All are non-extractable AES-256-GCM keys.
    - A passkey's PRF output becomes a KEK, and the KEK wraps the root. `unwrapKey` imports the
      root straight into a non-extractable HKDF key, so the root's bytes never reach JavaScript on
      unlock. They are in memory only on the recovery path: making the vault (to show the words),
      typing the words back, joining the escrow shares. They are zeroed after.
    - The wrapped roots (`keys`) are kept on the server, so the same synced passkey opens the vault
      on another device.
    - A passphrase uses PBKDF2-SHA-256 at 600,000 rounds, and `weak` says so.
      - **My default:** the passphrase-wrapped root stays on its device and is never sent. On the
        server it could be guessed offline, which would weaken server-blind. So a second device
        uses a passkey or the recovery code.
    - The session keeps the root (a non-extractable CryptoKey) in IndexedDB for 12 h by default;
      `lock()` ends it. **My reading** of "per-device session key … unlocked by passkey": unlocking
      with the passkey (or another source) starts the session; the session is not a second key.
    - The nonce is 96 random bits, checked against every nonce this page issued under that key (a
      repeat is drawn again), with a 2^24-per-key ceiling (NIST's bound for random nonces is 2^32).
      The test draws 10^6 under one key and forces a repeat.
    - AAD is the store's id and the blob's version.
    - Any failure fails closed: a wrong key, a changed byte, a relabeled blob. A store that does not
      open fails the whole unlock, and every store closes.
  - **Escrow 2-of-3** (device, recovery code, operator): opt-in, `create({ escrow: { consent: true } })`.
    - **A deviation, recorded:** this is not GF(256) Shamir. WebCrypto has no field arithmetic, and
      "no custom primitives" rules out writing it.
    - The recovery code already holds the whole root (as the prompt specifies), so the only pair it
      does not cover is device + operator. The root is sealed under the device's share (a
      non-extractable key in IndexedDB), then under the operator's (32 bytes the server keeps, and
      reads back only when `release(req)` allows it; default never). That is the same access
      structure, from two AES-GCM seals.
    - Put to the external audit.
  - **The server, `@qat/server/vault`** (built apart; @qat/server frozen):
    - a record is `{ id, blob, version, updatedAt }` per owner, and `owner(req)` is required, with
      no default;
    - a `PUT` carries `base`, the version its writer last saw; if it does not match the stored
      version, the answer is 409 with the current record (compare-and-set);
    - `escrow` is written once; blobs must be base64; size capped at 5 MB.
    - The device merges a 409 field by field: it takes the other device's fields and keeps those it
      changed since the two last agreed (`sync:<id>`, the last agreed record, kept sealed).
    - `qat dev` serves `server/vault.js`, or one developer's records (owner `dev`) in
      node_modules/.qat/vault. `qat preview` serves only `server/vault.js`.
  - **Sync, `@qat/vault/sync`:**
    - qat/sync gains a `socket` factory and a Storage-shaped `persist`: +67 B, 2,237 B of its 3 kB.
    - `sealed(key, room)` seals each operation as `[nonce, ciphertext]`. The relay reads ids only
      (D312), so it is unchanged. Presence is sealed too, and what does not open is dropped.
    - The replica's log and queue are kept sealed in IndexedDB.
    - Locking closes the connection (code 4001, so no reconnect) and every unlock makes a new
      replica.
    - What the relay still sees: the room name, op counts, sizes, times (docs/threat-model.md).
  - **The compiler:**
    - **QX-VAULT-IN-SERVER-RENDER** (error, modes.ts) is reported instead of QX-SERVER-GLOBAL for a
      vault store a server, static or island route reads on the server. A test on
      `vault.status()` from `@qat/vault` (in `{if}`, `?:` or `&&`) is a client-only boundary
      (boundary.ts), like `typeof window`. The server renders the other branch as the skeleton.
    - **QX-VAULT-NO-CSP** (error) applies when an app has a vault store, in `qat check` and
      `qat compress`. It reports: index.html's CSP meta allowing `'unsafe-inline'`, `'unsafe-eval'`,
      `'unsafe-hashes'`, `*`, or a scheme in `script-src` (or `default-src`); inline `on*=`
      handlers; `javascript:` URLs; a foreign script without `integrity`.
      - **My reading of "no CSP":** a policy can be checked only where Qat writes it. So a vault
        build writes its strict policy into index.html as a `<meta>` (`dist/csp.json`'s hashes and
        `'self'`, without `frame-ancestors`, a header-only directive). The page then has a policy
        wherever it is served.
    - Every vault field is a secret (D318): the corpus has a vault field against every sink family
      (TO-SERVER, SEED, CACHE, URL, LOGGED, STORAGE ×2, SYNC, SCENARIO; report()).
    - vaultStore sets `redact` to every field: devtools, `snapshot()`, `report()` and the action
      log list ids, never values.
      - **Deviation from the prompt's "`<secret>` placeholders":** a trace omits the value (Phase
        8's redacted slot) rather than writing a placeholder. A placeholder would be replayed as a
        value.
  - **qat/ui, `<VaultUnlock>` and `<RecoveryCode>`** (.qx and .tsx, byte-identical; en and az):
    - VaultUnlock 1,554 B own, RecoveryCode 659 B (limit 2 kB). All states are in the gallery, and
      axe passes on them.
    - The children are made once and hidden while locked: Qat inserts children once, and a locked
      store holds its initial state.
    - Button's .tsx props type `on:click` (types only).
  - **Sizes:**
    - @qat/vault 2,943 B of 3 kB. The words, setup and escrow load lazily and are not counted; the
      word list is a 6.8 kB chunk.
    - @qat/vault/sync 1,146 B of 1.5 kB.
    - Frozen packages: none grew.
  - **Tests:**
    - packages/vault: 20 (round trip, second device, recovery, wrong keys, passphrase, extractable,
      10^6 nonces, AAD, a moved version, escrow, server blob-only, redaction, SSR; sync: two
      devices, offline convergence, ciphertext-only relay, foreign ops dropped, lock);
    - compiler routing and modes; vault-page; ui (both surfaces); docs-as-tests (6);
    - examples/vault-notes e2e in Chromium: virtual authenticators with PRF; a round trip; a
      second device with its own authenticator through the recovery code; offline edits that
      converge.
  - **Not built: carried to Phase 14 / post-14:** sharing a vault with another user; the client-side
    encrypted search (`@qat/vault/search`); `version`/`migrate` on a vault store.
  - **The wording rule:** "device-encrypted, server-blind". The other name, and its
    abbreviation, appear only on docs/threat-model.md's "what we do not claim" line, enforced by
    scripts/test/vault-docs.test.ts. The six uses of the phrase in the sense of a browser test
    suite are reworded ("browser suite", "e2e"). The owner's own files (CLAUDE.md, the prompts)
    are left as they are.
- **D320 (2026-11-01) — Phase 13 closed: secrets and the vault. The last build phase.**
  - **Built:**
    - 13.1 `Secret<T>` (D318): the corpus has 87 flows with 0 false negatives, and 8 clean cases
      plus every app under `examples/*` with 0 false positives. The shop's session token and the
      admin's auth header are wrapped.
    - 13.2 `@qat/vault` (D319): local, server copy, sync, escrow, `<VaultUnlock>`/`<RecoveryCode>`,
      `examples/vault-notes`, docs/vault.md, docs/threat-model.md.
  - **Sizes, gzip:**
    - qat/secret 198 B of 200; @qat/vault 2,943 B of 3 kB; @qat/vault/sync 1,146 B of 1.5 kB.
    - qat/sync 2,237 B of 3 kB: raised, as measured, from 2.17 kB for the socket and persist hook.
    - VaultUnlock 1,554 B own; RecoveryCode 659 B own.
    - Frozen packages: none grew (14 checked; core 4,131 B, @qat/store 590 B).
  - **Gates at close:**
    - `pnpm typecheck`, `pnpm lint` and `pnpm size` pass;
    - `pnpm test` passes: 5,604 tests, 1 skipped;
    - e2e: examples/vault-notes 2/2 (Chromium virtual authenticators with PRF); examples/sync 4/4;
      ui-gallery axe on the vault states; the docs site's axe and site specs;
    - the no-network test covers every 13 file; the wording test passes.
  - **Carried to Phase 14:** the external audit of the vault (HANDOFF.md lists what the auditor
    receives). The idle-machine window, the CRDT fuzz gate, Vercel Edge SSE in CI and the merge
    gate are carried as before.
  - **After Phase 14:** sharing a vault, `@qat/vault/search`, `version`/`migrate` on a vault
    store, the privacy.json idea (a note only), and 12's open v1 limits (SSR scenario id, keep per
    scope, framework remotes' live switch, per-component markup, concurrent migrations).
    - 12's carry-over "a secret or vault field in a scenario" was built in 13.1
      (QX-SECRET-IN-SCENARIO).
- **D321 (2026-11-01) — Phase 14 Part A, prepared: the measurement day, the run-memory share, the graph gate's method.**
  - **The measurement day is scripted, not yet run** (it waits for the owner's idle machine):
    - `scripts/14/measure.sh` runs `measure.mjs`: every gate a phase left open, each step 5 runs
      (median), the load before and after each step kept in its record, collected into
      `benchmarks/14/results.json` (schema 1);
    - `--smoke` ran every step once: all 14 run (their numbers are not results).
    - The rows only CI gives are `.github/workflows/measure-14.yml`'s (by hand):
      - `qat dev`'s cold start on each OS (Windows ≤ 100 ms, a `--cpu-prof` profile when over);
      - the CRDT merge and `--explore` per component on the runner;
      - the explorer's twenty races under load on three OS.
    - Node 22.12's calibrated gates stay `calibrate.yml`'s (`all`).
    - bench.js gains `--mem-runs`: the prompt's 45 samples of every row, the memory rows included.
  - **run-memory: 1.107× Solid on Chrome 156, above the standing 1.10 gate.**
    - Phase 10a measured 1.072 on an older Chrome. Both frameworks fell; Solid fell more:
      3.137 → 2.815 MB against 2.920 → 2.544 MB.
    - `heap-split.mjs` splits a row's bytes: owner (a list Row and one Computation per binding),
      signals, residue (closures, arrays, contexts). Proxy has no share: the rows are `shallow`
      with explicit signals, so the prompt's first candidate (object-field signals on first read)
      does not apply.
    - **The owner's choice: compiler-only, record the rest.**
      - A `{for}` row's cheap-read bindings are one render effect (Solid's rows are the same),
        each value written through its own binder only when it changed.
      - Whole elements only, so each element's attributes are first written in source order (the
        golden snapshots caught the first version, which moved `class`). A class toggle hosts the
        effect only as its element's last binding.
      - A row's element IIFE becomes its arrow's block.
      - Zero runtime bytes. 2.815 → 2.747 MB: **1.080×** (measured on this machine, not on the
        idle day).
    - The 1.03 target needs the core to allocate less: the signal's three closures, the
      selector's per-key signal. That is not zero net core bytes: **raised, as measured** on the
      day, a known limitation in the release notes.
  - **The graph store gate's method.** Phase 8 compared against a checkout from before the graph;
    thirteen phases later that would measure everything since. The gate is now the graph's
    critical-path share of a build, with the same toolchain: compress's own `QAT_GRAPH_TIMES`
    (the main thread's part, the wait for the worker) against the build's time.
  - **CI had been red since 2026-10-23.** Every push and tag run stopped at
    `pnpm install --frozen-lockfile`: `ERR_PNPM_IGNORED_BUILDS`, for vue-demi under the Vue
    bridge's date picker. Local installs use `--ignore-scripts` and never saw it.
    - vue-demi's script only picks its Vue 2 or 3 build; the default it ships is Vue 3's.
    - It is denied in `allowBuilds`, and CI is green again (branch smoke).
    - The reports since then that said CI was green relied on the local gates; this one does not.
- **D322 (2026-11-01) — Phase 14 Parts B and C: what verification found, fixed and left open.**
  - **The phase's rule, as applied.** A finding is fixed when the fix costs zero bytes in a frozen
    package and the model-equivalence gate passes; otherwise it is a known limitation in the
    release notes. Every fix below has a test that fails without it.
  - **B — the CRDT fuzz** (`packages/qat/test/sync-fuzz.test.ts`, its corpus of 12 cases):
    - Seeded events: op, deliver, time, offline, online, crash, reload, upgrade. Fake timers; a
      failing run is minimized into the corpus. 10,000 runs pass (`QAT_FUZZ`).
    - Found and fixed (3e2dbea):
      - a migration lost when two replicas migrated at once;
      - a divergence after a crash;
      - `reset()` dropping the ops still waiting;
      - the join's echo moving the cursor;
      - waiting ops lost on reload;
      - the server's waiting list growing until the heap ran out.
    - The protocol for this: a migration marker (op kind 4) that the relay accepts once per
      version, one migrator per version (reassigned when it leaves), and a room epoch (a whole-log
      resend the relay confirms).
  - **B — Secret<T>:**
    - a mutation test replaces each sink's `report()`; 40 of 40 are killed;
    - it found an assignment to a `query()` signal that was not a URL sink (db1fd31). The corpus
      is now 91 flows.
  - **B — the vault (security, 3622c15):**
    - a server copy older than the version the device agreed on is refused (`'rolled-back'`,
      reported), never merged;
    - stress: 10⁷ nonces under one key, none repeated; a truncated blob, a replayed blob and the
      rollback all fail closed; two devices through 1,000 rounds of sync hold one document.
    - Its message was shortened later to keep @qat/vault within 3 kB (2,995 B).
  - **B — determinism:** the explorer's twenty races, seeded, give the same results on Linux, macOS
    and Windows (CI's `deterministic` job, linux = macos = windows).
  - **B — load flakes, recorded, not hidden:**
    - sync.test failed in about one run in five after the heavy suites, and passed 5 of 5 when the
      machine was quiet;
    - the version-switch stress (`QAT_VERSION_JITTER`, ×50) passed 236 of 250 while builds ran
      beside it, and 20 of 20 when quiet.
  - **C — examples/everything** (every part at once: a federation shell with Qat, Angular and Vue
    remotes, the vault notes on their own origin, az/en, three roles, a scenario, live status, shared
    comments, `static()`, a cold store, an incremental report, a virtual log, the live version
    transition, a Secret token):
    - `qat check` 0;
    - e2e 11 of 11 in server and island, 10 + 1 skipped in client;
    - static refused, as the compiler says why;
    - resume creates 0 nodes on all four pages measured;
    - `--explore` finds nothing;
    - first load 53.6 kB, against 60 kB;
      - correction (2026-11-07, D324): 53.6 kB (method not preserved) → 41.4 kB by
        scripts/14/first-load.mjs (41,443 B at 1c7722a, the tree before the @qatjs rename); D322
        acceptance stands on the new number.
    - a deploy mid-session switches in place, or is kept with its reason;
    - Lighthouse: a measurement-day step. Its first run, on a busy machine, gave performance 97
      light and 99 dark, and 100 in the other three categories.
  - **C — found and fixed:**
    - **Explore ran out of heap** (8b290fe), from three holders:
      - its search was one job, so each `WeakRef` kept each run's DOM;
      - qat/live held a load whose session could not open;
      - the devtools log held each event's target strongly.
      - Peak 3.7 → 0.94 GB.
    - **Resume** (7de7ab7): a `{for}` whose rows are a branch made every row from the third on
      again. Part B's corpus case had folded the branch away (a state never written). Frozen budgets
      were lowered, not raised: @qat/resume 2,500 → 2,494 B.
    - **A live build's server** folded a never-written state into text where the client kept a hole,
      so a whole section was made again (610c2ff).
    - **The Vue bridge** (owner's choice, 26a0714):
      - federate() imported @qat/bridge-vue on every page of a shell, and with it 52 kB of Vue;
      - `vue()` moved to `@qat/bridge-vue/island`, as React and Angular have it;
      - @qat/bridge-vue is the shell side (777 B);
      - the ledger's `bridge-vue-island` entry ships a codemod (0.9.0-rc.2 → 1.0.0-rc.1).
    - **A live federation shell never switched** (b91eda1): hashed chunk names marked main.js
      changed on any deploy. A shell compares by code, as a remote did.
    - **A fresh build's ENOENT** for a module sheet's fonts (b91eda1).
    - **The shell's nav** was rebuilt by each i18n message file arriving after resume. It is now
      items made once, with getter labels.
    - **remotes.d.ts** is sorted; the resume-claims script tells moved server nodes from new ones.
  - **CI.** Two of today's commits broke CI, and the local gates hid it:
    - @qat/resume's declaration step failed (its output was hidden);
    - @qat/vault measured 13 B over against a stale dist.
    - Both were fixed (4850e6a). Of the full run's six failures, four were environment-bound and
      are fixed (958efa3: a timezone, tags missing from a shallow clone, gitignored ui copies, the
      docs search's ranking); surface-types.json is current. sync-ssr passes locally and waits for
      the next full run.
  - **Known limitations so far, for the release notes:**
    - run-memory 1.080× Solid (D321);
    - resume still makes nodes in four places:
      - admin `/orders`, the four "Cancel order" buttons (the `{if}` after a Button in row
        actions; not reproduced in the happy-dom harness);
      - the docs home's three code panels;
      - the shop's pending bar (the router's first navigation);
      - virtual rows;
    - `--explore` covers a policy page in its default role only;
    - a message file arriving re-runs every `t()` reader: an unkeyed `{for}` over objects built
      from `t()` makes its rows again (key the rows, or use getter labels).
  - **For the docs audit (D):**
    - a shell declares `@qat/load`;
    - `remote` is imported from `@qat/federate`;
    - layouts render through `<qat-outlet>`;
    - `qat check` does not flag a missing export in plain-JS routes.
- **D323 (2026-11-01) — Before Part D: the owner's two items; Part D started.**
  - **`--explore` under every role** (6e70b75; the owner: a gap, not a limitation).
    - A component whose module graph imports @qat/policy is explored once per role of
      policy.json, with that role's permissions (`#Orders as clerk`).
    - A finding names its role, and its generated test replays as that role.
    - examples/everything's Orders reaches 2 states as a viewer and 19 as a clerk or admin. The
      shop's Checkout reaches 25 as each of its three roles. Each depth-5 search completes; there
      is no finding.
  - **The two resume cases, reproduced in Chrome and fixed** (e7a6a76; the owner: reproduce them
    before they become limitations).
    - **admin's "Cancel order" buttons:**
      - the server compile lacked the app's `secrets`, so its static-props plan made the Button's
        iconEnd static: no range in the HTML;
      - the browser's reveal() kept it dynamic, and its range took the next branch's marker.
      - The server compile now takes `secrets` as the client does: the same rule as the live
        build's optimizations (610c2ff).
    - **The docs home's code panels:**
      - highlight.js's `&#x27;` and `&quot;` differ from the browser's serialization, so the
        claim set the innerHTML again;
      - the site's code blocks now hold the quotes plain.
    - The happy-dom harness compiles without the static-props plan, so it could not reproduce
      the first case: Chrome, on an unminified build, did.
  - **Resume claims now:** 10 of 27 pages make content, all of them the shop's: the pending bar
    (the router's first navigation) and the virtual rows. These two remain known limitations
    unless a later pass finds a cause.
  - **CI:** the full `ci.yml` was dispatched once (run 41326219255, the owner's go).
  - **Part D:** a fresh agent in its own worktree, given the repository and docs only (not the
    prompts, DECISIONS, HANDOFF or the reports), writes four reports and ten races under
    `reports/14-d/`. Docs bugs it finds are fixed here, after its reports. Part A waits for the
    owner's "start", and not while Part D runs.
- **D324 (2026-11-07) — Phase 14 Part D: what the outside review found, what was fixed, the owner's decisions on it.**
  - **The review** (a fresh agent in its own worktree, D323) wrote `reports/14-d/`: 1 a quick start
    from nothing (15 findings, Q1–Q15), 2 and 2b migrations (a sample, then three ≥ 10k-line apps),
    3 a security review (H1–H4, M1–M5), 4 a docs audit (113 rows over 32 pages). Every finding
    was fixed or stated; the resolution of 4 is `reports/14-d/4-docs-audit-resolution.md`.
  - **Security (the review's H and M rows):**
    - H1 (47397c8): `report()` keeps out what docs/debug.md says it does; @qatjs/report-sentry
      attaches it only with `report: true` (the page's state a third party then holds). The
      devtools' limits went 7 → 7.15 kB, 7 → 7.2 kB and 8 → 8.05 kB for it (a security fix in
      a package outside the frozen set).
    - H2 (d4a3a80): a remote can no longer replace the shell's runtime; the shell's files carry
      SRI. Signatures stayed toolchain-only, zero runtime bytes (owner).
    - H3 (f58d75b): a hostile participant can no longer stop a room; the relay's version defaults
      to its own build's (owner: no unbounded case). Ledger entry `1.0/sync-relay-join`.
    - H4 (228f841): a second escrow write is refused, revealing nothing of the record.
    - M1 (590d431): the URL sinks a browser fetches (an element's `src` set in code, XHR, a
      cross-origin form, a style's `url()`, `xlink:href`, `document.title`) are secret sinks.
    - M2–M5 (57deb0e): migrate run twice converts nothing; the sample checks clean.
  - **Migration, the claim (owner):** HospitalRun, ng-matero and jhipster, each ≥ 10k lines,
    migrate and pass `qatjs compress` with no edit by hand (2b-migration-large.md; the fixes
    362ddd7…1040939).
  - **Names (owner, after Part D).**
    - The packages are `@qatjs/*`: the runtime `@qatjs/core` (each entry beside it,
      `@qatjs/core/deep`, `/i18n`, `/sync`, …), every other package `@qatjs/<name>`, the scaffold
      `create-qatjs`, the command `qatjs` (and `qatjs-sync-server`). The bare `qat` name on npm and
      the `@qat` scope belong to others, and a scaffold must never depend on a name not reserved.
    - `qat` still runs the command for one release and says it is deprecated (bin/qat.js);
      `qat-sync-server` had never shipped and has no alias.
    - The product's own words stay: `package.json#qat`, `qat.federate.js`, `qat.json`, `.qat/`,
      `TODO:qat`, `Symbol.for('qat')`, the language id.
    - History is left as written: DECISIONS, HANDOFF, reports, CHANGELOG, measured benchmark JSON,
      the phase-9 upgrade fixtures, ROADMAP (written from the prompts).
    - **The codemod is `0.9/scoped-packages`**, from 0.9.0-rc.1 to 0.9.0-rc.2 (it replaced
      `0.9/core-package`, which never shipped). 0.9.0-rc.2, not 1.0: today's compiler and qat/ui
      already import `@qatjs/*`, so a project brought to this toolchain must move with them, or it
      gets `@qatjs` imports while it depends on `qat`. It runs for any project that still names
      `qat`, `@qat/*` or `create-qat`, whatever its version (a project made by 0.9.0-rc.2 before the
      scope). It rewrites the imports under src/ (the qat/ui copies too) and the root modules and
      index.html, package.json's dependencies and its scripts' command, tsconfig's
      jsxImportSource, a `shared: [...]` list, the command in .github/workflows. On the three
      migrated apps its dry run changed 76 (HospitalRun), 40 (ng-matero) and 76 (jhipster) files,
      left nothing for review, and each then built with `qatjs compress`, no edit by hand.
    - `qatjs check --impact` builds a ref from before the scope: when the ref's runtime has
      another name, its packages are built at the ref (not linked from the checkout's dist), both
      names are linked in its worktree, and the output resolves the app's and the toolchain's
      packages.
  - **Size, measured name-independently (owner).** size-limit keeps an external's specifier in
    its output, so a package's number grew by its dependencies' name lengths (2–8 B per frozen
    package after `@qat/core`), which no built app ships. `pnpm size` now runs
    `scripts/size/size.mjs`: size-limit's checks as its CLI reads them, each ignored package
    imported by a fixed id in the measured bundle — `qa`, `qb`, … in the order of first import —
    never a name. `q` and a letter, not a letter alone: with `a`, `b`, … gzip weighs
    @qatjs/load 1 B more than the names did, on the tree before the rename and after alike; with
    the prefix, no frozen package weighs more than its baseline. A future rename moves no number.
    - Every frozen package, measured by size.mjs on the tree before the rename (1c7722a) and on
      HEAD: equal, @qatjs/federate 8 B less. frozen.json lowered to these numbers (`--update`),
      none raised; 62 of 62 checks within the limits they had before the rename.
  - **Federation keys (owner, variant 2).** A federated build imports each shared `@qatjs`
    package by an import-map key derived from its specifier: `@qatjs/core` → `#q`,
    `@qatjs/core/<entry>` → `#q/<entry>`, `@qatjs/<pkg>[/<entry>]` → `#<pkg>[/<entry>]`; any other
    shared package keeps its name. Derived, so a shell and its remotes, built apart, agree; `#`
    begins no package name and no URL; every key is shorter than the pre-rename name it stands for.
    qat.json lists `keys` (key → name) for tools; the boot reads `imports` alone. `qatjs dev` maps
    the key and the name to one URL and serves its modules with keyed imports (one key, dev and
    prod). The runtime changed by two constants, no code path: checkUnits reads `#q` — and the
    shell's shared core by its name, which it had read as `.qat` since the first rename, so the
    trimmed-core check had not run.
  - **Measurements name their script (owner).** First load is scripts/14/first-load.mjs: the JS
    and CSS Chrome fetches to open '/', each body gzipped (level 9), summed; examples/everything
    as its e2e serves it, examples/shop built and previewed.
    - The relay's binary is `qatjs-sync-server`, with no alias (152c119: it never shipped).
  - **Federation keys (owner, variant 2), the bytes:** examples/everything's first load is
    41,445 B (scripts/14/first-load.mjs), against the gate of 41,449 B and the pre-rename tree's
    41,443 B: the rename costs 2 B, accepted (owner). The keys commit (2ecfb5b) left
    @qatjs/federate 2 B over its frozen 1,940 B; 8945038 brought it to 1,939 B (`new URL(x,
    location)` resolves as `location.href` does).
  - **The size guard's gap (owner's item 2).** branch.yml's `pnpm size` caught the +2 B on its
    first push (run 42371965797, red from 12:21) and on every push after it. It did not block it:
    it runs after the push to main, nobody read its result, nothing ran it before the push, and
    `cancel-in-progress` hid intermediate runs. Now (261c090): `scripts/hooks/pre-push` (installed
    by `pnpm install`'s prepare, or `pnpm hooks`) runs `scripts/size/guard.mjs` — the frozen
    packages built, then frozen.mjs reading frozen.json, about 3 s — and refuses the push when one
    grew (checked with a baseline lowered by 1 B); on main, branch.yml no longer cancels a run.
    Both read frozen.json.
  - **CSRF on server forms (owner's item 3; 1ac0229, bf9bae3).** `Origin: null` or none from
    another site was accepted. Now `Sec-Fetch-Site`, when the browser sends it, decides:
    `same-origin` only (a page's own post under `Referrer-Policy: no-referrer` says `Origin:
    null` and `same-origin`). Without it (Safari before 16.4, a client that is not a browser) the
    Origin, else the Referer's origin, must be the app's; `null`, or neither header, is refused.
    13 cases, the owner's four among them; @qatjs/server 7,966 B, 0 B added.
  - **Secret arrays (owner's item 4; 03c7470).** Measured trap by trap on the proxy: `map`,
    `filter` and `forEach` ask `has` for each index, then `get`; spread, for-of, `Array.from` and
    destructuring go through `get` and the iterator alone; `JSON.stringify` and an object spread
    reach the wrapper's own keys. No remedy of 0 net bytes was found. The `has` trap is the
    remedy: @qatjs/core/secret 198 → 211 B, its limit 200 → 211 B — **a security exception, byte
    debt of 13 B: the first 13 B Part A's compress work frees repay it before any other use.**
    Each of the eight operations is tested at run time and refused at the sink by the compiler
    (QX-SECRET-TO-SERVER). Not done, the owner's to decide: making every element read through
    `get` a secret at run time too (the second line of defense; the compiler is the first) costs
    +43 B (241 B).
  - **Head (owner's item 5):** two canonical links with different `href`s are both kept: stated in
    docs/head.md, carried over after 1.0 (an authoring error, low impact).
  - **CI red on main (owner's item 1).** The full matrix had failed since 2026-11-01. Triaged on
    the branch `ci-triage` (runs 42376136803, 42403143694, 42404366095); the table is
    `reports/14-d/5-ci-triage.md`. In short:
    - real regressions, each with its first bad commit: report-cases' Sentry attachment
      (47397c8, H1's opt-in; the example now opts in), docs_search's excerpt (57deb0e; the excerpt
      starts at the match), the shop's live hub on Node 22.12 (f39fe60: node:sqlite is unflagged
      from 22.13; the hubs keep values in memory without it), the admin e2e's `qatjs add` list
      (797c2fe; `form` added), and four of this phase's own (bd8cbe3's message template, 4b3f05e's
      test, 41caf77's surface entry, 03c7470's test typing);
    - environment: Windows paths (graph ids, Angular AOT's keys, auto modes' file keys, the
      explorer's own stack frames, URL pathnames as file paths, add and upgrade lists, tests'
      `relative()` keys and Unix `find`), TypeScript 7's numbered symbol names in signatures, the
      minimum Node's uncalibrated gates (calibrate.yml run 42377860741 recorded them), and a
      stale `packages/toolchain/docs` copy that hid the docs_search failure locally;
    - the Windows smoke's LSP step did not hang (it failed on two tests in 81 s); it now has an
      8-minute limit.
  - **Quick start Q1–Q15:** Q1 by the rename; Q3 by `qatjs init`'s packages (c320505) and
    QX-DEP-MISSING; Q2 by dev's start message; Q10, Q11 (4936ffe); Q12 (replay takes a JSON
    sequence); Q14 QX-I18N-UNTRANSLATED; Q5 by a getter message, read at each check, with no byte
    in the frozen @qatjs/form; Q4, Q6, Q7, Q8, Q9, Q13, Q15 in the docs.
  - **Recorded slips:** bf9bae3's message names the earlier seeds commit 9a2e0fd; it is 4b3f05e.
    Several commits went to main without the full suite (main's branch.yml runs no tests): the
    four "this phase's own" CI failures above. From now on the full suite and the typecheck run
    before a push that touches code.
  - **The owner's decisions on the triage report:**
    - **Secret arrays +43 B: declined; measured first.** In the corpus (111 flows) 6 iterate a
      secret array, and all 6 reach a sink the compiler sees; 6 reach a sink it cannot see, and
      none of those iterates first; the three migrated apps hold no secret: zero flows. So the
      boundary is written in docs/threat-model.md (element secrecy after a spread is enforced at
      compile time; a sink the compiler cannot see is out of scope), and the warning the owner
      asked for is the existing QX-SECRET-ESCAPES-UNCHECKED (one name for one concept), extended
      (e68f709) to the calls it missed for any secret: a function from a module `import()` loads,
      a global's value held in a variable, a function passed in. 5 flows and 2 clean cases added.
    - **Q15** (aria-label, placeholder, alt not checked by QX-I18N-BARE-TEXT): a documented
      limitation, carried over to Part E's accessibility work, target Phase 15.
    - **Head canonical:** carried over after 1.0 (above).
  - **For the owner (open):** QX-I18N-UNTRANSLATED meets D252: the templates' `az` catalogs are
    every value TODO (the owner's choice then), so a new template app now reports one warning per
    key (69, 43, 15). The templates' test expects exactly those (ef6958c). Translated catalogs are
    ready to replace them if the owner prefers a template that checks clean.
  - **CI, the later layers** (runs 42404366095, 42406260689; reports/14-d/5-ci-triage.md): golden's
    graph keys on Windows, upgrade's reach, three tests' Windows paths; examples/admin's server
    killed by `database is locked` in the SQLite adapter's poll (46311ec, real since f39fe60);
    vault/sync's tests leaking a reconnecting document into the next test (8e48032); `qatjs test`
    importing by a raw Windows path, so its catalogs were none (fac8ee4).
  - **The merge gate's list** (owner): no test skipped, marked platform-only or retried, and no test
    timeout raised. One cleanup uses Node's own `rmSync` retry on Windows (devtools-build's
    `afterAll`, EPERM/EBUSY while a just-closed process holds a handle). Two Windows timings were
    seen once and left unchanged (the CRDT merge at 57 ms against 50; `dev --https` at 5 s);
    either failing in the gate run is carried over to Part E, Windows named.
  - **Next:** main green on ubuntu and windows (the triage branch merged once its run passes),
    then the owner's "start" for Part A.
- **D325 (2026-11-13) — A code review of the packages on the owner's request: what it found and fixed, what waits for the owner.**
  - **Method.** The sources of the core, router, load, store, form, the server's node adapter,
    handler, document, live and form, the sync relay, the dev and preview servers and the small
    packages were read; each suspicion was reproduced by a test before its fix, and each fix has a
    test. The compiler was probed with snippets, not read. Not read: the rest of the toolchain,
    qat/ui, the vault's cryptography (the external audit's), the devtools, the language tools.
  - **Fixed, each with its test:**
    - **`qatjs dev`** served any file of the machine: `/@deps/..%2F..%2F…` and `/@modules/<pkg>/..%2F…`
      left their folders, and the answers allow every origin, so any page open in the developer's
      browser could read it. A malformed %-escape (`/%E0%A4%A`) ended the dev server (and
      `qatjs preview`): it is a 400; a request that throws is a 500.
    - **`@qatjs/server/node`**: `serveStatic` excluded `/server/` by the request's spelling, so
      `//server/entry.mjs`, `/%2Fserver/…` and `/x%2F..%2Fserver/…` served the server bundle. The
      exclusion goes by the file. `listen()` read a request body without a limit and waited
      forever on a request cut short: 10 MiB (`{ maxBody }`), 413.
    - **The compiler**: an assignment to state used as a value was `undefined` (`a = b = 0` made
      `a` undefined; `if ((x = x - 1) > 0)` was always false). It is the state after the write,
      read untracked. Left as it was, on purpose: what a function hands back — an arrow's whole
      body, a `return`'s argument — the handler idiom, and `.tsx` compiles alike.
    - **Core**: a `{for}` row that throws left holes in the list, and every later update threw;
      `key in x` on deep state missed a key added or deleted with the value `undefined`; a deep Map
      or Set yielded a copy of a value that is an array (a write to it was lost, `has()` missed
      it); a Portal left in its target what its content became after mount; a custom element
      removed and put back lost its children and slots.
    - **`@qatjs/load`**: a retry that waits ran after its load was disposed or superseded.
    - **`@qatjs/form`**: an invalid field that left the page kept the form invalid; submit did nothing.
    - **`@qatjs/store`**: a saved state that does not parse threw at the store's creation.
    - **`@qatjs/server`**: a `$` in `<Head>` was a replacement pattern (`$$100` → `$100`, `$'` put
      the rest of the page in the title); the pages a `'static'` route with params renders on
      request are kept up to 10,000; the server router took a malformed %-escape as a 500 and a
      path's `.` as any character; a closed live session was retried without end.
    - **`@qatjs/sync-server`**: a store whose load rejects was an unhandled rejection (it ends a
      Node process) and the room stayed broken: its clients are closed with 1011, the next one
      loads it again. A message is 8 MB at most.
    - **`@qatjs/policy`**: on a server, `can()` outside the owner tree used the last resolver
      provided — another request's. There it says no.
  - **Sizes.** No frozen package grew; each fix was paid for in its package: core 4131 → 4128 B,
    the qat package 6486 → 6482, load 1369 → 1367, form 1201 → 1194, server 7966 → 7955, store
    588 (frozen.json lowered).
  - **The owner's decisions (2026-11-13):** the router's four fixes and i18n's guard go in, their
    sizes raised for them — `@qatjs/router` 2871 → 2909 B (its limit and frozen size 2909),
    `qat/i18n` 600 → 601 B. The two entries below are closed by it; the race in `setLocale` is
    reproduced by a test (`packages/qat/test/i18n-race.test.ts`).
  - **For the owner (as reported, before the decisions above):**
    - **The router's four fixes are not on main** (branch `fix/router-review`): `query().set`
      inside an effect loops; a layout that stays loses its data when the page below fails into
      its catch; a malformed %-escape throws instead of the `*` route; a path's `.` matches any
      character. Together +38 B on 2871 (and over the 2,900 B limit). No saving was found in the
      package; D188 says stop and report.
    - **`qat/i18n`** (600/600 B): two `setLocale` calls close together — the older request
      finishing last puts its language's messages over the current one's. The guard is +2 B.
    - Not changed, by reading: a keyed load's cache entry is never released; a sync room is never
      unloaded from the relay's memory; an effect that writes what it reads runs without end (no
      guard in dev).
    - Tests on this machine (Node 24.22.2): `bridge-react` and `bridge-angular`'s
      `island.test.ts` do not load ("Could not resolve @qatjs/core", Vite's optional-peer stub;
      CI's last run passed them); the vault's "a server render reads nothing" fails in the full
      suite and passes alone.
- **D326 (2026-11-13) — After the review: the owner's decisions, what followed from them, and how sizes are measured.**
  - **A frozen package may grow for a bug fix, recorded** (owner: the byte budget must not keep a
    fix out). `node scripts/size/frozen.mjs --raise "<name>" --reason "<the fix>"` raises one
    package's baseline to its size now and lists it under `raised` in frozen.json, with the
    reason and the date. It is for a fix with its test that could not be paid for in its package,
    never for a feature. Raised so far: `@qatjs/router` 2871 → 2909 B (D325's four fixes), the
    core 4128 → 4129 B, `@qatjs/load` 1367 → 1411 B; `qat/i18n`'s limit 600 → 601 B.
  - **`set()` returns the value** (core +1 B). D325 made the compiler write the value of an
    assignment where it is used, and left what a function hands back (`return (x = v)`,
    `() => (x = v)`) undefined. With `set` returning what it was given, an assignment to state is
    an expression everywhere, in `.qx` and in `.tsx` (`x.set(v)`) alike; the compiler's rewrite is
    removed. `defer()`'s collected writes return it too. `Signal['set']` is `(value: T) => T`.
  - **Dev: an effect that keeps writing what it reads** is stopped after a million runs in one
    flush, with an error that says so (it froze the page). `import.meta.env.DEV`: 0 B in a build.
  - **`@qatjs/load`**: a keyed entry no load uses leaves the cache after `stale` ms, five minutes
    when there is none (the timer is unref'd: a prerendering build is not held).
  - **`@qatjs/sync-server`**: a room nobody holds (no connection, no mirror) leaves memory once
    what it has is saved; the next client loads it from the store, under a new epoch, so it is
    sent the whole log as after a restart. `relay.rooms` counts the rooms held.
  - **The size measurement held the core twice.** `scripts/size/first-party.js` names the core's
    `dist/min` entries, and the router, load, form and federate it also names import
    `@qatjs/core`, which resolved to the readable `dist/`: a second, unminified copy of the
    reactive core in the measured bundle. `size.mjs` now resolves a first-party package imported
    by name to `dist/min`, what an app ships. **All first-party runtime packages together are
    13.36 kB, not 14.89** (limit 15 kB). No frozen package's own number moved.
  - **Lint:** in the toolchain's files that answer requests, a URL path is not an argument of
    `join()`/`resolve()`; it becomes a file through `fileOfURL`.
  - **The tests that failed on the review's machine** were not the product's:
    - the bridges' `island.test.ts`: vitest's on-disk cache held "@qatjs/core not found" from a
      run made before the first build (HANDOFF says what to do);
    - the vault's "a server render reads nothing": the test before it left `start()` running, and
      under load its fetch of the keys landed in this test's spy (it awaits `vault.ready()` now);
    - the vault's "the server holds ciphertext only": a recovery word drawn at random, `version`,
      is a field name of every record (the words are looked for among the values).
  - **Not done:** the router's and the core's sources are written for their size (comma
    expressions, `e.type > 'm'`); the review found most of its router defects in such lines. Making
    them plain and leaving the bytes to the minifier is a rewrite with its own measurements, for
    the owner to schedule.
- **D327 (2026-11-13) — What 1.0 promises: stable and experimental pieces; the dev server's doors; the compiler's walk.**
  - **Stability** (owner: the surface is wider than one maintainer can hold to a 1.0 promise).
    Stable: the core, the `.qx` language and its compiler, the router, load, store, form, head,
    and the `qatjs` command's init, dev, check, compress, preview and test. Experimental (works,
    tested, may change in a minor): render modes, federation and the bridges, collaboration, the
    vault until its audit, qat/ui, the devtools, migrate, policy, vitals, the adapters and the
    editor tools. docs/README.md says so; the upgrade ledger's promise is for the stable set.
  - **`qatjs dev` answered any site.** Its answers carried `access-control-allow-origin: *`
    (written for a federation remote loaded by its shell), and it served every file of the
    project, `.env` among them: a page open in the developer's browser read the project's secrets
    and sources from it. Now a dot file is never served (`.well-known` excepted), an answer is
    allowed across origins only to this machine's own pages (localhost, 127.0.0.1, [::1], or the
    host the request names), the HMR socket refuses another site's page, and `--count` takes its
    counters from this machine's pages only. (D325 closed `/@deps/..%2F`; this is the same door's
    other side.)
  - **The compiler's walk.** A settled tree is laid out flat (each node, its parent, where its
    subtree ends) and each node keeps its child list under a symbol: a pass is a loop. The repo's
    266 components compile in 230 ms where they took 265 (0.86 ms a file). The profile after it
    is flat — the transforms 19%, oxc's parse 19%, the printer 11%, control flow 8% — so the next
    gain is not a hot spot but fewer passes, which is the intermediate form below.
  - **An app written from the docs** (`packages/toolchain/test/tasks-app.test.ts`, its source in
    `test/fixtures/tasks-app`): a layout with route data, a persisted store, a keyed list filtered
    through `query()`, a form with a field that comes and goes, a route load that fails into its
    catch page — built by `qatjs compress` and used in Chrome, 8 steps. Writing it found two more:
    - `bind:value={q}` with `let q = query('show', 'all')` assigned the variable instead of
      writing the signal — the filter did nothing, and nothing said so. A `bind:` to a plain
      variable now reads and writes what it holds, a signal or a value;
    - D325's answer to a malformed %-escape, a 400, kept a single-page app's own `*` route from
      showing: `qatjs dev` and `qatjs preview` answer with the page.
    Every defect D325–D327 fixed in the router, the form, the compiler and the store is a step of
    this test, as a user meets it.
  - **Not done, and why:** an intermediate form between the tree and the printer (one path for
    `.qx` and `.tsx`, fewer passes, a compile with no module-level state) and a Rust port after
    it. Both are rewrites of 12,500 lines that 1,968 tests pin today; neither is a fix, and at
    0.86 ms a file neither is what a user waits for (`qatjs dev` starts in ~20 ms, `compress` on
    the shop takes 0.23 s). They are worth doing when a measured project is slow, with that
    project as the benchmark.
- **D328 (2026-11-13) — examples/market: a shop written on Qat to find what an app finds; what it found.**
  - **The app** (owner: write something big on it, with qat/ui and data). 240 products from a seed,
    an API in the page that answers late and can fail, and: a catalog whose search, category,
    brands, price range, stock, sale, sort and page are all in the URL (`query()`); products with
    variants, reviews loaded when their tab opens and related products; a persisted cart with
    coupons, as a page and as a side sheet; a three-step checkout behind a sign-in (`guard`), with
    fields that come and go and a backend that refuses a phone number or a line; orders with
    cancel and undo; an account; a wishlist; a dark theme. Twenty qat/ui components, added by
    `qatjs add`. The front page, the catalog and the product page are rendered on the server and
    resumed; the stores are made per app instance (`store.scoped`, provided by the frame), as
    QX-SERVER-GLOBAL asks. `packages/toolchain/test/market.test.ts` builds it, serves it from its
    own server entry and uses it in Chrome, from the catalog to a placed order.
  - **What it found, each fixed with its test:**
    - **The compiler:** `derived({ … })`, `watch({ … })` and `invariant({ … })` of an object
      literal were written as an arrow whose body is a block — no value with one property, a
      program that does not parse with two, reported as "not supported in .qx files" at 1:1.
    - **The compiler:** a write to a store's field in a handler written beside the JSX
      (`const open = () => (cart.open = true)`) assigned the store's own read-only field — a
      TypeError — where the same line inside the JSX wrote the value. A write through an imported
      name, or through a constant a call gave (`const { cart } = useStores()`), goes to its value
      wherever it is written. **Reads are as they were** (D307: a closure beside the JSX reads the
      signal, `cart.coupon()`): making them values too changed five qat/ui components' output
      against their `.tsx`, and is the owner's to decide.
    - **The compiler:** `ref(x)` of a plain name that may hold a signal (`query()`, an import) is
      the signal itself; it was an error, and inside JSX there was no way to pass one.
    - **`@qatjs/load`:** a keyed load resumed while its value was still streaming spent its
      resumed run on its *next* key: the catalog's second page fetched nothing and showed none.
    - **`@qatjs/resume`:** a branch of an element, a string and a component
      (`<span/> <Badge/>`) made the component's element again and threw NotFoundError: the string
      is made after the component, so the element behind the text that waits is claimed across
      it (+31 B, raised for the fix).
    - **The server router:** a load that failed into its catch page answered 500 whatever the
      error; it answers with the error's own status when it has one (a missing product: 404).
    - **qat/ui:** Checkbox, RadioGroup and Slider use `.ui-field-label`, which only the input
      family's stylesheet defined: added alone they had an unstyled label and failed
      `qatjs check`. The rule is the core's.
    - **`@qatjs/form`:** a `pattern` the browser cannot compile (it uses the `v` flag) is ignored
      by it — the field is valid whatever is typed. In dev it is said, with the field's name.
  - **Seen, not changed:**
    - `{if (routes.pending)}` is always true (a signal not called, a router is not a store):
      nothing says so.
    - a server build ships the whole core to every route (+4.2 kB on the shop's pages): compress
      says so in its report.
    - the server answers 200 for a path of a client-rendered `*` route.
- **D329 (2026-11-13) — A function beside the JSX reads as one inside it (the owner's decision; D307's "a closure as written" is replaced).**
  - **The rule.** In a function written in a component's body, a name that may be a signal or a
    store — imported, or a constant a call gave (`const { cart } = useStores()`,
    `const q = query('q', '')`) — is read as its value (`u(x)`), as inside the JSX; `x.set(v)`,
    `x.update(fn)`, a call `x()` and `ref(x)` are the signal. A plain `let` there is a variable,
    read as it is (so qat/ui's `.qx` and `.tsx` still compile alike: no component's output moved).
    Code that setup runs directly reads an import as written, as before.
  - **Why.** examples/market: a handler moved out of the JSX changed its meaning — `cart.open =
    true` threw, `cart.coupon?.label` read a signal's property, `set(sort, v)` passed a signal
    where the JSX passed a value. D328 fixed the writes; this is the reads.
  - **What it changed in the repo:** one line of examples/shop (`cart.items().map` in a handler →
    `cart.items.map`) and four of examples/market; `qatjs check` named each (TS2349: the type
    shadow follows the compiler). No other example read an import in a function beside the JSX.
  - **For an app:** a store's field or an imported signal called in a named handler
    (`cart.items()`, `count()`) is still right for a signal (`count()` is a call on it) and wrong
    for a store's field, which is now its value: `qatjs check` reports it.
- **D330 (2026-11-13) — One place where a request is read: `@qatjs/server/node`'s `pathOf`, `fileUnder`, `hidden`, `localOrigin`, `bodyOf`.**
  - **Why.** The static server, `listen`, `qatjs dev`, `qatjs preview` and the live/vault endpoints
    each decoded a URL, turned it into a file, read a body and set CORS in their own way, and each
    copy had its own hole (D325, D327): `//server/x`, `..%2F..%2F`, a malformed %-escape that ended
    the server, `.env` served, a body without a limit, `access-control-allow-origin: *`. A lint rule
    caught one shape of it.
  - **What.** `packages/server/src/safe.ts`: the path a URL names (never a throw), the file it may
    be under a folder (null outside, on POSIX and Windows), a dot path, the origin a development
    answer may go to, a body within a limit (10 MiB). The static server and `listen` use them;
    the toolchain's `paths.js` re-exports `inside` and `fileOfURL` from there (one implementation),
    and `dev.js`, `preview.js` and `live-server.js` read a request through them. The live and vault
    endpoints' bodies have the limit now too (a third copy had none), and `qatjs preview` answers a
    request it cannot handle with its status or a 500 instead of ending.
  - **Also:** the static server never serves a dot file of the folder it serves.
- **D331 (2026-11-13) — One route matcher, written plainly, for the browser's router and the server's.**
  - `packages/router/src/match.ts`: `flatten(table)` and `matchPath(routes, star, pathname)`. Both
    routers had the same forty lines, written for their size, and D325's two matching fixes were
    made in each. They import the one now.
  - **Size** (owner: write it plainly and leave the bytes to the minifier, a little growth is
    accepted): `@qatjs/router` 2909 → 2940 B, recorded under `raised` in frozen.json with its reason.
  - **Not rewritten:** the rest of the router (navigation, the commit's focus and scroll, the keep
    cache, link handling) is as it was. Its four defects were fixed in D325 and are held by tests
    and by two apps (tasks-app, market); rewriting 300 working lines for their style alone would
    risk more than it gives. The rule from here: a line that needs a comment to say what it does is
    written out when it is next touched.
- **D332 (2026-11-13) — What throws does not break what follows: the failure paths of each package, probed.**
  - **Method.** For the core, load, form, store and the router: what happens when something throws,
    is removed, is cancelled or comes back — a cleanup, a branch, a dynamic value, a list's source
    and key, an effect, a mount hook, a boundary's retry, a kept branch, a computed, a batch; a
    load that throws, is disposed or reloaded while pending, a key that changes back and forth; a
    form's handler, a field mounted again, a reset while submitting; a storage that refuses a
    write, an action that throws; a page module that does not import, a guard, a load or a setup
    that throws, a router disposed mid-navigation. Thirty cases; twenty-eight held.
  - **Fixed in the core (each with its test):**
    - **A cleanup that throws** skipped every cleanup registered before it and reached the write
      that disposed it — `n.set(1)` threw because a branch's `onCleanup` did. Each cleanup runs
      on its own; one that throws is reported (`onError`, the nearest `{try}`).
    - **A derived that threw was never computed again for its readers.** `derived(JSON.parse(text))`
      with text that does not parse, then text that does: what showed it stayed as it was. A
      reader is linked to a computed also when reading it throws, and a computed that threw (it
      holds itself as its value) passes a change of what it read on to its readers.
  - **Size:** the core 4129 → 4163 B, the qat package 6482 → 6514 B, raised for the two fixes and
    listed under `raised`; `@qatjs/core/events` over the core 400 → 401 B (its file unchanged).
  - **Seen, left:** a page whose setup throws leaves the old page under the new URL (the error is
    reported; `{try}` in a layout is the remedy); `mutate`'s rollback after a later `mutate` puts
    back the older value (`@qatjs/load/optimistic` is the tool for concurrent drafts).
- **D333 (2026-11-13) — Resume is tested in a real browser over generated shapes; a build that resumes makes its content in document order.**
  - **The test** (`packages/toolchain/test/resume-shapes.test.ts`). Eight parts a template is made
    of — an element, a text, a space, a dynamic value, a component, a branch, a branch with an
    else, a list — in every pair and triple, in four places (an element's children, a branch, a
    component's children, a list's row): 2,064 shapes, written into an app whose pages are rendered
    on the server, built by `qatjs compress`, served by its own entry and resumed in Chrome. Each
    shape's text and elements are checked after resume and after a state changes, and nothing may
    be logged as an error. happy-dom, where the resume tests ran, does not throw where Chrome
    does: D328's `NotFoundError` could not be reproduced there.
  - **What it found.** As first run, every shape in a branch or among a component's children that
    held a text or a value beside an element, a component or a block was wrong after resume:
    pieces out of order, an element lost (`{if (n)}txt<b>e</b><b>e</b>{/if}` showed one `<b>`).
    One cause: of several pieces of content, a string and a value were made when the array was
    flattened — after the elements, components and blocks around them — and the browser claims
    the server's nodes in the order it makes its own.
  - **The fix is the compiler's.** In a build that resumes, each string and value among several
    pieces of content is written `toNodes(…)` (exported from `@qatjs/core/dynamic`): made in its
    place. The server's build is compiled the same way, so both sides agree. Other builds are as
    they were.
  - **D328's patch in `@qatjs/resume` is removed** (claiming an element across a text that
    waits): it handled one of these shapes, and with the order right it is not needed. The resume
    package is back at 2,488 B and its raise is taken out of frozen.json. The qat package is
    6,514 → 6,517 B for the export.
- **D334 (2026-11-16) — The small defects left, and the resume test over a boundary, a Portal, a slot, a `<Head>` and islands.**
  - **Fixed, each with its test:**
    - `load.mutate`: a commit that fails put back what was there before it, erasing a later update;
      it puts back only what it showed.
    - A path that is no route's answered 200 when its `*` route is rendered in the browser: 404,
      with the page (`missing()` in `@qatjs/router/server`).
    - `{if (routes.pending)}` — a signal not called, always true — was TS2774 at a place the type
      shadow had no mapping for (the typed unwrap after the block's own `if (`), so it was reported
      nowhere. The unwrap's place is marked; any diagnostic that begins there is reported.
    - A page whose setup throws: the page before it stayed on the screen, dead, under the new
      URL. The navigation goes to the nearest catch page, as for a load that fails; with none,
      nothing is shown and the error is reported (router 2940 → 2996 B).
    - **A Portal in a page that resumes** (found by the test below): the server renders nothing
      for it, and in the browser its markers and elements were claimed from the next server nodes
      there were — its neighbours' — so its content stayed among them and the blocks beside it
      lost theirs. A build that resumes imports `<Portal>` from `@qatjs/resume`, which makes its
      content without claiming (resume 2488 → 2535 B).
  - **The resume test** now has 2,700 shapes on server-rendered pages and 400 more on pages
    rendered as islands: an error boundary and a Portal among the parts, a component's named slot
    among the places, a `<Head>` on every page (the title follows the state).
  - **Kept as it is, with its reason:**
    - Code that a component's setup runs directly reads an import as written
      (`session.user()`): there a value would be a snapshot, taken once — QX-SNAPSHOT is the
      warning for exactly that — and a call says it is read now. The type checker names a field
      used without its call.
    - A build that resumes ships nearly the whole core to each route (the shop: +4.2 kB a page):
      `@qatjs/resume` stands in for the DOM renderer and so keeps every unit of it. Trimming it
      needs the server's markup known at build time; not attempted.
- **D335 (2026-11-16) — Failure paths of the server, the relay, federation and qat/ui; the router written out; what was read.**
  - **Probed and held:** the server's render — a component or a child that throws (500; inside
    `{try}`, its catch), a load that rejects, throws at once or never settles (the page, with its
    error; the timeout), a value that cannot be serialized (500), `</script>` in data and markup
    in text (escaped), an effect, a mount hook and a derived that throw.
  - **Fixed, each with its test:**
    - `@qatjs/sync-server`: one peer whose socket could not be written to left the peers after
      it without the operation. It is closed; the others get what was said.
    - `@qatjs/federate`: a remote that did not answer kept the shell from starting, and one that
      answered with what is not a manifest ended its boot. Unavailable after 5 s (`timeout`), and
      for no `exposes` (1939 → 1988 B).
    - `@qatjs/server/federate`: a remote's server entry was fetched without a limit and imported
      whatever came back, an error page too. Ten seconds, and only an `ok` answer.
    - `qatjs compress --pwa`: the worker kept a load's response the server marked `no-store`.
      It does not; docs/compress.md says to delete `qat-data` on sign-out (the cache is the
      profile's, not a user's).
    - qat/ui `toast()`: a toast pushed out of the three that show stayed in the list and came
      back once the newer ones had gone, with its whole time again. It is dropped, unless it
      still waits for its update.
  - **The router**, the owner's decision: its history, the focus after a page and its link
    handlers are written out — `FIRST`, `PUSH`, `REPLACE` for the modes, a click and a hover each
    its own handler, `shown()` for what follows a page (2996 → 3023 B).
  - **Read in this pass:** `@qatjs/server/federate`, the worker `qatjs compress --pwa` writes,
    `secure.js` (SRI, CSP), qat/ui's toast. **Not read:** `migrate*.js` (3,300 lines), the rest of
    `compress.js` and the bundle plan, the devtools and its panel, the language tools, the
    compiler's passes line by line, the other qat/ui components, the vault's cryptography.
  - **The packages (a proposal, nothing moved).** Thirty-six in one repository, one version:
    - *the framework* — core, compiler, router, load, store, form, head, toolchain, create-qatjs:
      what 1.0 promises;
    - *rendering on a server* — server, resume: with the framework, experimental until an app
      of the owner's runs on it;
    - *its own repository each, released on its own* — vault with sync-server and sync-yjs
      (cryptography and a relay: their audit and their pace); the bridges and federate (they
      follow React's, Vue's and Angular's releases); ui (a design system: copied in, versioned by
      its components); devtools with its panel, the editor, lint and format plugins;
    - *adapters, kept small or dropped* — tanstack-query, report-sentry, report-otel, vitals,
      policy, stack.
    Splitting costs the one-version rule (`fixed` in .changeset) and the layer lint across
    repositories; it buys a 1.0 that nine packages can keep. The owner decides.
