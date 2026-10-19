# Qat — Additions Prompt: Entry Points, HMR Mechanism, Standard `.tsx`

This document adds to `qat-main-prompt.md` and `qat-fix-prompt.md`. It was written after the Phase 1 report and records three decisions that arose from it. Read it with the other two; **where it conflicts with either, this document wins.** Each section states the phase it lands in. Nothing here is optional.

---

## 1. Entry points and budgets — decided after Phase 1; applies from Phase 2

### 1.1 Decision

The 4 kB core cannot hold everything the fix prompt placed in it (measured ≈ 5.3 kB). The decision is **separate entry points inside the `qat` package**, with one rule that keeps the "one way to do each thing" principle intact: **the user never imports a secondary entry point.** The compiler imports it for them, based on the syntax used in the file.

### 1.2 Entry points, named by function

| Entry point | Contents | Auto-imported when the `.qx`/`.tsx` file uses |
|---|---|---|
| `qat` | reactivity (`signal`, `computed`, `effect`, `watch`, `batch`, `untrack`, `root`, `selector`), templates and binders, event delegation, keyed lists, `{if}`/`{switch}`, context, `u`, `onError` | always |
| `qat/deep` | deep state (Proxy over plain objects, arrays, Map, Set), `raw` | `state({...})`, `state([...])`, `state(new Map()/Set())`, `raw()` |
| `qat/boundary` | `{try}{catch}` runtime | `{try}` / `<Try>` |
| `qat/transition` | `transition:` directives | `transition:` |
| `qat/element` | `define()` custom-element wrapper | `define()` |
| `qat/props` | `mergeProps`, `splitProps` | `{...spread}` on a component, `splitProps()` |
| `qat/portal` | `<Portal>` | `<Portal>` |
| `qat/dynamic` | `<Dynamic>` | `<Dynamic>` |

If `qat/deep` measures more than ~250 B for Map/Set support alone, split that part into `qat/deep/collections`, auto-imported only when the initializer is a Map/Set literal or constructor. Report the measured split either way.

### 1.3 Rules

- Plain `.ts`/`.js` files import explicitly (`import { signal } from 'qat'`, `import { raw } from 'qat/deep'`); they have no compiler.
- `compress` folds every entry point used by a chunk into that chunk. Nothing is ever fetched as a separate request because of this split.
- `shallow` is a compile-time macro to `signal(v)` and has no runtime module. In plain `.ts` docs it is written as `signal()`.
- `selector()` (added in Phase 1 to match Solid on "select row") stays in core; it is runtime API, not a macro; document when it is needed.
- A Phase 2 compiler test proves that each secondary entry point is reachable only through syntax: compiling a corpus that uses none of them emits imports from `qat` only; each syntax form adds exactly its own entry point.
- DECISIONS.md records this decision with the Phase 1 size table that motivated it.

### 1.4 Budgets (CI-enforced; these are the numbers in main §10)

| Metric | Target |
|---|---|
| `qat` core gzip | ≤ 4.1 kB — no headroom: any addition must be paid for by an equal removal, shown in the PR |
| whole `qat` package, all entry points | ≤ 6 kB |
| typical app footprint: core + deep + router + store + load | ≤ 11 kB |
| all first-party packages: the above + form + federate + head | ≤ 15 kB |

(The original "11 kB for everything" line contradicted the per-package budgets, which sum to 14 kB; 15 kB is the corrected ceiling.)

### 1.5 Housekeeping from the Phase 1 report

- Commit the Phase 1 state with a Conventional Commits message and tag it `phase-1`; commit at least at the end of every phase and after every `DECISIONS.md` change.
- Put the benchmark harness under `benchmarks/` with its method written down (what is timed, throttling, run count, Chrome version). It is the CI gate; the official js-framework-benchmark runner (Phase 6) is the published number.
- Before Phase 2, spend at most one day profiling the three thin benchmark rows (partial update, create 10k, append); record findings and any fix in `DECISIONS.md`, then stop regardless.
- Rust is an environment prerequisite for Phase 5 only; note it in `DECISIONS.md`, install `rustup` when Phase 5 starts.

---

## 2. HMR mechanism — PHASE 4

HMR is part of `qat dev`, not a plugin. The compiler emits the hot metadata; the runtime owns the swap. There is no user-facing `import.meta.hot` API in v1 — components, styles, stores and routes are handled by convention. State preservation follows fix prompt B10 (name-based identity, best-effort, reset toast).

### 2.1 Transport

`qat dev` keeps a WebSocket to the page. On a file change it re-transforms that file (per-file transform, no bundling) and sends `{ kind, file, affected[] }`. Update latency target: < 50 ms end to end on `examples/shop`, measured from file write to DOM mutation.

### 2.2 Update kinds, decided by the compiler from the diff of the previous and new transform

| Change | Action | State |
|---|---|---|
| Only `<style>` of a `.qx` changed | replace that component's stylesheet in `adoptedStyleSheets` | nothing re-renders |
| JSX/template or macro body of a component changed | **in-place re-render**: each live instance's DOM is disposed and re-created under the same owner, signals re-attached by B10 keys; props come from the parent untouched; `mount` runs again | preserved per B10 |
| Component signature changed (props, `emits`, `expose`) or component added/removed/renamed | re-render the nearest parent instance that references it | child state reset, parent preserved |
| `.qx.ts`/`.js` module with module-scope `signal`/`store` changed | re-execute the module; module-scope signals re-bound by B10 keys (`file + export name`); `store()` keeps its state and swaps `actions`/`derived` | preserved; `persist` is not re-hydrated |
| `routes.js` changed | re-build the route table, re-match the current URL; pages whose definition is unchanged keep their instance (including `keep` instances) | preserved where matched |
| `qat.federate.js` or a remote manifest changed | full reload (an import map cannot be edited in place) | reset |
| `index.html`, `.env`, `package.json#imports` changed | full reload | reset |
| Transform error | error overlay with the `.qx` location; the previous version keeps running; the next successful transform applies normally | preserved |
| Runtime error during a swap | overlay, then automatic full reload after the user dismisses it | reset |

### 2.3 Rules

- Module re-execution follows the import graph upward only as far as the first boundary that can absorb the change (component instance, store, route table); never reload the whole app for a leaf component change.
- Effects, `watch`, `load` and event listeners of a replaced instance are disposed before the new ones are created (normal unmount path), so no duplicate subscription survives a swap — test this explicitly.
- Focus and scroll position are restored after an in-place re-render when the focused element can be matched by `ref` name or `id`.
- `lazy()` targets (lazy prompt) swap the same way; a lazy whose module changed before it was fetched simply fetches the new version.
- `qat dev --no-hmr` falls back to full reload on every change (for debugging HMR itself).

### 2.4 Tests (Playwright on `examples/shop`)

Edit a component's JSX → DOM updates, a counter in that component keeps its value, parent untouched. Edit only `<style>` → no re-render (assert `mount` call count). Edit a store action → cart items preserved, new action behavior live. Rename a `state` variable → that variable resets with a toast, others preserved. Introduce a syntax error → overlay, app still interactive; fix it → applies without reload. Change `routes.js` → current page instance preserved. Every test asserts the update applied in < 50 ms (WebSocket message timestamp to DOM mutation), and a duplicate-subscription test asserts effect/listener counts are unchanged after ten consecutive swaps.

---

## 3. Standard `.tsx` as a second authoring surface — PHASE 2

`.qx` is the recommended way to write components. Standard `.tsx` is the compatibility way: for teams that will not adopt a new file type, for codebases that want unmodified `tsc`/Prettier/ESLint, and as the first step of `qat migrate`. Both compile to the **same** output — same runtime calls, same chunking, same size and speed. The `.tsx` path has no macros, no block grammar and no `<style>`.

### 3.1 Rules for `.tsx` (and `.jsx`) files that import from `qat`

- **Reactivity is the explicit runtime API.** `const x = state(0)` returns a `Signal<T>` (read `x()`, write `x.set(v)` / `x.set(fn)`); `derived(() => …)`, `load(…)`, `effect`, `watch`, `mount`, `unmount`, `provide`/`inject`, `emits`, `expose` are ordinary imported functions with the same semantics as the macros. No `u()` helper is emitted: in `.tsx` a reactive read is always a call, exactly as in plain `.ts`.
- **Control flow is components from `qat`:** `<If when={…} fallback={…}>`, `<For each={…} key={…}>{(item, i) => …}</For>`, `<Switch on={…}><Case value={…}>…</Case><Default>…</Default></Switch>`, `<Try fallback={(err, retry) => …}>…</Try>`. Each compiles to the identical node the corresponding `.qx` block produces. The components exist only as compile targets; calling one at runtime outside compiled code throws in dev.
- **Attribute syntax is shared with `.qx`:** `class`, `class:x`, `style:x`, `on:click|prevent`, `bind:value`, `ref`, `{...spread}`, `slot="…"`. Standard JSX tooling accepts these as namespaced attributes; the compiler types them through the same `JSX` namespace declarations `.qx` uses, so `tsc` on a `.tsx` file reports wrong handler/prop types without the shadow-TSX machinery of fix prompt B2.
- **Styles:** a sibling `.css` file imported with `import './user-card.css' with { scope: 'component' }` is scoped with the attribute strategy of fix prompt B6; a plain import is global.
- **The compiler decides by extension.** A `.tsx` file never gets macro treatment; a `.qx` file never needs the control-flow components (using them there is a warning suggesting the block form). Mixing both in one project is supported and tested; `examples/shop` keeps one page in `.tsx` permanently.
- **`qat migrate` targets `.tsx` first** (React `.tsx` → Qat `.tsx` is a smaller diff), with `--to qx` to go all the way.
- **Docs:** one page, "Qat without `.qx`", with the side-by-side of each macro/block and its `.tsx` form. Everywhere else the docs show `.qx` only.

### 3.2 Example

```tsx
// user-card.tsx — standard TSX, no macros, tsc reads it directly
import { state, derived, mount, If, For } from 'qat';

export default function UserCard({ user }: { user: User }) {
  const likes = state(0);
  const label = derived(() => `${likes()} likes`);
  mount(() => console.log('mounted'));
  return (
    <article class="card">
      <h2>{user.name}</h2>
      <If when={!user.hidden}><p>{user.bio}</p></If>
      <For each={user.tags} key={t => t}>{t => <li>{t}</li>}</For>
      <button on:click={() => likes.set(n => n + 1)}>{label()}</button>
    </article>
  );
}
```

### 3.3 Tests

- A parity corpus of ≥ 40 pairs (`.qx` file, equivalent `.tsx` file) whose compiled output is byte-identical after formatting.
- `tsc --noEmit` passes on the `.tsx` half with no Qat tooling involved.
- The benchmark app compiled from `.tsx` matches the `.qx` build within noise.
- The entry-point test of §1.3 runs over the `.tsx` corpus too (`<Try>` → `qat/boundary`, `<Portal>` → `qat/portal`, and so on).

---

## 4. State management clarifications — PHASE 3

These resolve three design questions in main §6 before `packages/store` is written.

### 4.1 `store()` is a convention over signals, not a second system

- Implementation: every `state` field is a `signal`, every `derived` entry a `computed`, every action a function run inside `batch`. The store object exposes them with the same read/write semantics as plain signals (`cart.total` auto-unwraps in `.qx`; `cart.total()` in `.ts`). No store-specific reactivity code; `packages/store` ≤ 1.5 kB.
- Docs rule, stated on the store page's first line: use `store()` when you need `persist`, `devtools`, or named actions; otherwise a module-scope `signal`/`computed` is the same thing with less ceremony. A `store` can be taken apart: `const { items } = cart` yields the underlying signal.
- `derived` inside `store({ derived: { total: s => … } })` keeps the function form (it receives the state). Record in DECISIONS.md that this is the one place `derived` is written as a function of an argument; no macro form inside `store`.

### 4.2 Per-root stores — design now, server use in Phase 7

Module-scope state is a global singleton. In the browser that is correct; on a server one module serves every request, so module-scope signals would leak between users. The API must not assume "store = global" today:

- `store(def)` at module scope creates the global instance (browser default, unchanged).
- `store.scoped(def)` returns a factory; `provide(CartStore, store.scoped(def))` creates one instance per owner tree, `inject(CartStore)` reads it. Implement in Phase 3 (≤ 100 B over the global form); `examples/shop` uses it for one store to keep it tested.
- `load` cache has the same shape: global by default, per-root under `provide(LoadCache, …)`. Design the cache so the root lookup is one indirection; implement the per-root path in Phase 7.
- Phase 7 rule, recorded now: in server/static render mode, creating a global `store()` or a module-scope `signal` that a route reads is a `qat check` error pointing at `store.scoped` / `provide`.

### 4.3 What is deliberately absent

No middleware, no undo/redo, no transactions beyond `load.mutate`. Record these as non-goals so they are not added as "small features" later.

---

## 5. Styling additions — PHASE 3 (compiler) and PHASE 4 (toolchain)

### 5.1 Compile-time class and token checking — PHASE 3

- Static class tokens in JSX (`class="a b"`, `class:name`) are checked against: the file's own `<style>` selectors, the project's global stylesheets (every `.css` imported from an entry or `index.html`, parsed by the toolchain), and, when Tailwind is detected in the project, Tailwind's utility class set (resolved from Tailwind's own exports or from its generated CSS). Unknown class → `QX-CLASS-UNKNOWN` (error, with nearest-name fix-it). Dynamic `class={expr}` strings are not checked.
- `<style>` rules that no JSX in the file can match → `QX-CSS-UNUSED` (warning); `compress` drops them unless the rule is `:global(...)` or carries `/* keep */`.
- `var(--token)` is checked against custom properties declared in project CSS → `QX-TOKEN-UNKNOWN` (warning). LSP: completion for class names and tokens, hover shows the matching rules.

### 5.2 Enum variants — PHASE 3

`class:size={value}`: when `value` is a string (or string-union type), the compiler emits class `size-${value}`; `null`/`undefined`/`false` emit nothing; a boolean toggles the bare class `size`. When the type is a union, each member must have a matching `.size-<member>` rule in the file's `<style>` or a global stylesheet, else `QX-VARIANT-UNSTYLED` (warning). Corpus cases for string, union, boolean, nullable.

### 5.3 Preprocessing and Tailwind inside `<style>` — PHASE 4

- `<style lang="scss">` → `sass-embedded` as an optional dependency (clear error naming the package if absent); `<style lang="postcss">` → the project's `postcss.config`; `compress` always runs Lightning CSS (minify, autoprefix from `browserslist`). Scoping (fix prompt B6) runs after preprocessing, so mixins and nesting scope correctly.
- `@apply` inside `<style>` works when Tailwind v4 is present: the block is passed through Tailwind's CSS pipeline before scoping; no `@reference` is required (the compiler injects it).
- `qat migrate`: `styled.x\`…\`` and `css\`…\`` blocks are converted to a `<style>` rule plus `class`/`style:--var` bindings for interpolations; unconvertible interpolations are left as `// TODO:qat` with the original template kept in a comment.

### 5.4 Deferred

Atomic compilation of scoped CSS (StyleX-style dedupe across the app) is a separate prompt after Phase 6; nothing in §5.1–5.3 may preclude it (keep the per-file CSS AST available to `compress`).

---

## Phase placement

| Phase | Items |
|---|---|
| Before 2 | §1 decision in `DESIGN.md`/`DECISIONS.md`, §1.5 housekeeping |
| 2 / 2b | §1.3 entry-point test, §3 `.tsx` surface |
| 3 | §4 state management, §5.1 class/token checks, §5.2 variants |
| 4 | §2 HMR mechanism, §5.3 preprocessing, Tailwind `@apply`, styled-components migrate |

`DECISIONS.md` records each section with its date and this prompt as the source.
