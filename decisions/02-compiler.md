# Decisions · Phase 2 — the `.qx` compiler, types and the `.tsx` surface

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: the language, macros, the type shadow, editor support. Oldest first; every
entry is as it was written.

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
