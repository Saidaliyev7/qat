# Qat — Fix Prompt: Component Protocol, Type System, and Design Fixes

This document fixes and extends `qat-main-prompt.md`. Read both before starting any phase. **Where the two conflict, this fix prompt wins.** Each section states the phase it lands in. Sections marked **BEFORE PHASE 1** are design decisions that must be applied to `DESIGN.md`/`DECISIONS.md` before the first line of runtime code; changing them later is a breaking change.

> Repo note: the main prompt is `CLAUDE.md`. Budgets and entry points in this file are superseded by owner decisions D1–D8 in `DECISIONS.md`.

---

## Part B — Design fixes (apply first)

### B1. Reactive unwrapping is static for locals, runtime-tagged for imports — BEFORE PHASE 1

Delete the sentence in §6 that says imported signals are unwrapped "type-driven". The compiler never requires type information to transform a file.

- Identifiers declared with `state`/`derived`/`load` in the current `.qx` file are known statically; reads compile to `x()`.
- Any other identifier used in a reactive position (JSX expression, `derived`, `effect`, `watch` source) compiles to `u(x)`, a runtime helper: `typeof x === 'function' && x[SIG] ? x() : x`. One property check; no type dependency. Macro-created signals and `signal()` from the runtime carry the `SIG` symbol.
- Macros are also allowed in `.qx.ts` / `.qx.js` modules (module-scope reactive state without JSX). Plain `.ts`/`.js` use the explicit `signal()` API.

### B2. Shadow TypeScript: `.qx` is type-checked through a generated `.tsx` — PHASE 2 (new sub-phase 2b)

Add package `packages/compiler/qx2tsx`. For every `.qx` it emits an in-memory `.tsx` with a source map, used by `qat check`, `qat lsp`, and `.d.ts` generation. Nothing from it ships to the browser.

Rules for the shadow file:
- `let x = state(v)` → `let x = __state<typeof v>(v)` where `__state<T>(v: T): T`, so `x = 'a'` is a normal TS assignment error. `derived(expr)` → `__derived(() => expr)` typed `T`. `load(fn, o)` → `__load(fn, o)` typed `Load<T>`.
- Blocks are emitted as **real statements** inside the component body, not callbacks, so narrowing survives: `{if (user.data)} {user.data.name} {/if}` → `if (user.data) { __jsx(<>{user.data.name}</>); }`. `{for}` → `for (const item of list) { __key(item.id); __jsx(...) }`. `{switch}`, `{try}` likewise.
- `on:` / `bind:` / `class:` / `style:` / `ref` / `{...spread}` are emitted through typed helper calls (`__on(el, 'click', handler)`, `__bind(comp, 'value', signalRef)`) so wrong handler or prop types are TS errors with mapped locations.
- Component props are typed from the function parameter; `emits<...>()` and `expose({...})` (Part A) produce the component's event and handle types.
- `qat check` runs the TS compiler API over shadow files; `qat lsp` uses the TS language service with position mapping (follow the Volar architecture; evaluate `@volar/language-core` before writing a custom mapper). Emit `<name>.qx.d.ts` for every exported component.
- Definition of done for 2b: a 60-case corpus where each case is a `.qx` with an intentional type error at a known location, and `check` reports exactly that location; plus 40 cases that must report nothing (narrowing inside blocks, destructured props with defaults, spread, `bind:` on components).

### B3. Narrowing — PHASE 2b

Covered by B2 (blocks as statements). Add tests: `{if (x)}` narrows `x` from `T | null`; `{switch}` on a discriminated union narrows per `{case}`; `{for}` over `T[]` gives `T`.

### B4. Deep reactivity rules — BEFORE PHASE 1

`state(v)` is deep when `v` is a plain object, array, `Map` or `Set`; otherwise (class instances, `Date`, DOM nodes, functions) it is a shallow signal.

- Proxies are cached: the same raw object always yields the same proxy; `raw(p)` returns the underlying object; `raw(p) === raw(p2)` when they wrap the same object; nested access returns proxies lazily.
- `shallow(v)` → reactive only on identity replacement; elements are never proxied. Document: use `shallow` for large lists (> 1k items) and for anything passed to third-party libraries.
- `structuredClone`, `postMessage`, and third-party mutation: users must pass `raw(x)`. `JSON.stringify(proxy)` works.
- Tracking is path-level: an `effect` reading `list[3].name` re-runs only when that path (or the array length/identity) changes; `list.push` notifies `length` and the new index only.
- Equality: writes with `Object.is`-equal values do not notify. Deep writes through a proxy obtained from `raw()` are not tracked — document it.
- Lint `QX-PROXY-ESCAPE` (warning): a deep `state` value passed directly to a call whose callee is imported from `node_modules`; fix-it suggests `raw(x)` or `shallow`.

### B5. Reserved identifiers — BEFORE PHASE 2

In `.qx` and `.qx.ts` files these names are compiler globals and cannot be imported, declared, or shadowed at any scope: `state derived load effect watch mount unmount idle visible resize lazy emits emit expose provide inject raw shallow ref untrack batch defer transition`. Violations are compile errors with a fix-it (`import { load as loadYaml }`, rename). No namespace alternative. The list is exported from the compiler for lint/LSP and printed on `README` page 1.

### B6. CSS scoping strategy — BEFORE PHASE 2

Default scoping is attribute-selector based (Vue strategy): every compound selector in `<style>` gets `[q-xxxx]` appended; every element emitted by the component gets the attribute; child component roots do not inherit it. `@scope` is opt-in via `<style scope="native">`. Support `:global(...)`, `:deep(...)` (reach into child components), and renamed `@keyframes`. Pseudo-elements keep the attribute on the originating element.

### B7. Federation: the core is a singleton — BEFORE PHASE 4 (design now)

`shared` entries may declare `singleton: true`; it is the default and non-overridable for `qat` and every `qat/*` package. Rules in `federate()`:
- All remotes' `qat` versions are compared at boot. Same major → the highest is loaded once for everyone. Different majors → `federate()` throws `QatFederationError` listing each remote and its required version; the shell does not boot into an inconsistent state.
- `scopes` in the generated import map are only used for non-singleton packages.
- A remote with `framework: 'react' | 'angular' | 'vue'` shares nothing with the shell except the bridge contract; it ships its own framework copy.
- Test: two remotes with `qat@1.2` and `qat@1.5` → one runtime instance, shell signal reactive inside both; `qat@1.x` vs `qat@2.x` → boot error with both names in the message.

### B8. Scheduling — PHASE 3

- `batch(fn)` stays synchronous.
- `defer(fn)`: signal writes made inside `fn` are queued and flushed in a background task (`scheduler.postTask({ priority: 'background' })`, fallback `requestIdleCallback`, then `setTimeout(0)`), in chunks of ≤ 8 ms with yields between chunks. Readers see old values until flush. Returns a promise resolved after flush.
- `transition(fn)`: like `defer`, but DOM produced by the update is built detached and swapped in one commit when complete; `transition.pending` is a `Signal<boolean>`. Used by the router for navigations by default.
- `{for}` over `chunked(list, 200)`: a runtime helper that renders the first 200 items synchronously and the rest in deferred chunks; the block's `key` behavior is unchanged. `qat/ui` ships `<VirtualList>` (windowed) for very large lists.
- Benchmark: 10k-row creation in `{for (const r of chunked(rows, 500))}` must keep each frame < 16 ms (Playwright trace assertion), while plain `{for}` stays within 5% of Solid.

### B9. Closure rule enforcement — PHASE 2

Keep the rule (passing a reactive variable to a function passes its current value; `ref(x)` passes the signal). Add lint `QX-REACTIVE-ARG` (warning): a `state`/`derived`/`load` identifier passed as a call argument to anything other than a macro or a known DOM API; message explains both intents and offers fix-its `ref(x)` and `() => x`. Suppressible with `// qat-ignore reactive-arg` per line or per project in `package.json#qat.lint`.

### B10. HMR state preservation is best-effort — PHASE 4

Signal identity across hot reloads is name-based: key = `file + component name + declaration name`. Declarations whose name or initializer type changed are reset; all others keep their value. When any state is reset, `qat dev` shows a one-line overlay toast naming the reset variables. Never promise full preservation in docs.

### B11. HMR mechanism — PHASE 4

HMR is part of `qat dev`, not a plugin. The compiler emits the hot metadata; the runtime owns the swap. There is no user-facing `import.meta.hot` API in v1 — components, styles, stores and routes are handled by convention.

**Transport.** `qat dev` keeps a WebSocket to the page; on a file change it sends `{ kind, file, affected[] }` after re-transforming the file (per-file transform, no bundling). Update latency target stays < 50 ms end to end on `examples/shop`.

**Update kinds, decided by the compiler from the diff of the previous and new transform:**

| Change | Action | State |
|---|---|---|
| Only `<style>` of a `.qx` changed | replace that component's stylesheet in `adoptedStyleSheets` | nothing re-renders |
| JSX/template or macro body of a component changed | **in-place re-render**: each live instance's DOM is disposed and re-created under the same owner, with signals re-attached by B10 keys; props come from the parent untouched; `mount` runs again | preserved per B10 |
| Component signature changed (props, `emits`, `expose`) or component added/removed/renamed | re-render the nearest parent instance that references it | child state reset, parent preserved |
| `.qx.ts`/`.js` module with module-scope `signal`/`store` changed | re-execute the module; module-scope signals re-bound by B10 keys (`file + export name`); `store()` keeps its state and swaps `actions`/`derived` | preserved; `persist` is not re-hydrated |
| `routes.js` changed | re-build the route table, re-match the current URL; pages whose definition is unchanged keep their instance (including `keep` instances) | preserved where matched |
| `qat.federate.js` or remote manifest changed | full reload (import map cannot be edited in place) | reset |
| `index.html`, `.env`, `package.json#imports` changed | full reload | reset |
| Transform error | error overlay with `.qx` location; the previous version stays running; next successful transform applies normally | preserved |
| Runtime error during swap | overlay + automatic full reload fallback after the user dismisses | reset |

**Rules.**
- Module re-execution order follows the import graph upward only as far as the first boundary that can absorb the change (component instance, store, route table); never reload the whole app for a leaf component change.
- Effects, `watch`, `load` and event listeners of a replaced instance are disposed before the new ones are created (normal unmount path), so no duplicate subscriptions survive a swap — test this explicitly.
- Focus and scroll position are restored after an in-place re-render when the focused element can be matched by `ref` name or `id`.
- `lazy()` targets (follow-up prompt) swap the same way; a lazy whose module changed before it was fetched simply fetches the new version.
- `qat dev --no-hmr` falls back to full reload on every change (for debugging HMR itself).

**Tests (Playwright on `examples/shop`):** edit a component's JSX → DOM updates, a counter in that component keeps its value, parent untouched; edit only `<style>` → no re-render (assert `mount` call count); edit a store action → cart items preserved, new action behavior live; rename a `state` variable → that variable resets with a toast, others preserved; introduce a syntax error → overlay, app still interactive; fix it → applies without reload; change `routes.js` → current page instance preserved. Each test asserts the update applied in < 50 ms from file write (measured by the WebSocket message timestamp to DOM mutation).

---

## Part A — Component protocol and missing primitives

### A1. Children and slots — PHASE 2

- JSX children of a component compile to a lazy getter: `props.children` is `() => Node[]`, evaluated once at the position where `{children}` is inserted; evaluating twice is a runtime error in dev (`children` can be inserted exactly once; use a render prop for repetition).
- Named slots: any direct child with a `slot="name"` attribute (element or component) is collected into `props.slots.name` (same lazy-getter shape); the attribute is stripped. `{slots.header ?? <DefaultHeader />}` is the fallback idiom.
- Render props: a single arrow-function child is `props.children` with its parameter types: `<Table rows={rows}>{(row) => <td>{row.name}</td>}</Table>` → `children: (row: Row) => JSX`. The compiler decides by syntax (arrow function child) — no runtime check.
- Custom Element output (`define`): light DOM — at upgrade, existing light-DOM children are moved into `children`/`slots` by their `slot` attribute (one-time projection, documented as non-reactive); `shadow: true` — native `<slot name>`.

### A2. Component events — PHASE 2

```jsx
let emit = emits<{ remove: Item; select: [id: string, multi: boolean] }>();
<button on:click={() => emit('remove', item)}>×</button>
```

- `on:name={handler}` on a component binds `handler` as the listener; `emit` calls it synchronously with the declared payload. Typed through B2; emitting an undeclared event is a compile error.
- `on:` on a component with no `emits` declaration is a compile error pointing at the child file.
- On Custom Elements, `emit` dispatches `CustomEvent(name, { detail: payload, bubbles: false, composed: true })`; `emit(name, payload, { bubbles: true })` opts into bubbling.

### A3. `bind:` on components — PHASE 2

Protocol: `bind:value={x}` on a component expands to `value={x} on:update:value={(v) => x = v}`. The child declares `emits<{ 'update:value': T }>()` and calls `emit('update:value', v)`. Any prop name works (`bind:open`, `bind:selected`). Compile error if the child does not declare the matching `update:` event.

### A4. `<Portal>` — PHASE 2 (`qat` core, ≤ 150 B)

`<Portal to="body">` or `to={element}`; default `document.body`. Children render into the target but keep the parent's owner: `inject`, `{try}`, disposal, and `keep` all follow the component tree, not the DOM. DOM events bubble through the DOM tree only (document this). Supports `transition:` on its children.

### A5. `<Dynamic>` — PHASE 2 (`qat` core, ≤ 100 B)

`<Dynamic component={X} {...props} />` renders `X` (component or tag-name string). When `X` is reactive and changes, the previous instance is disposed and the new one created; props are forwarded lazily. `<Dynamic tag="h2">` is the tag-only form.

### A6. Spread and prop utilities — PHASE 2

- `<Child {...rest} a={1} />` compiles to `mergeProps(rest, { get a() { return 1 } })`: getters are forwarded unevaluated, later sources win, reactivity preserved when `rest` is a proxy or a props object.
- `splitProps(props, ['class', 'style', 'ref'])` returns lazy partial props objects for wrapper components; both utilities are in `qat` core (≤ 200 B combined).
- `class` and `style` on a component are plain props (`props.class`); the compiler does not merge them automatically. `qat/ui` components forward them explicitly.

### A7. `expose` and component refs — PHASE 2

```jsx
// editor.qx
let el;
expose({ focus: () => el.focus(), getValue: () => value });
// parent.qx
let editor;
<Editor ref={editor} />   // editor.focus()
```

`ref` on a component receives the exposed object (typed `Expose<typeof Editor>` via B2); without `expose`, `ref` on a component is a compile error. On Custom Elements, exposed members become element methods/getters.

### A8. `<Head>` — PHASE 3 (`qat/head`, ≤ 400 B)

`<Head><title>…</title><meta name="description" content={…} /><link rel="canonical" href={…} /></Head>` from `qat/head`. Reactive; deduped (`title` single, `meta` by `name`/`property`, `link` by `rel`+`href`); restored on unmount; nested usage — the deepest mounted wins. Collects into a store so a future string renderer can serialize it; no SSR implementation now.

### A9. Error handling semantics — PHASE 2

- `{try}` catches: errors thrown synchronously while creating the inner tree, and errors thrown inside `effect`, `watch`, `mount`, `derived` of components inside the block. It does **not** catch errors thrown in event handlers or in `load` functions — `load` errors are values (`x.error`); event-handler errors go to `onError`.
- `{catch (err, retry)}`: `retry()` disposes the inner tree and re-creates it. Nested boundaries: the nearest catches; re-throw with `throw err` inside `{catch}` to propagate.
- Root: `onError(handler)` from `qat` (also an option of `mount(App, root, { onError })`). Uncaught errors reach `onError`, then `console.error`. `window.onunhandledrejection` is not touched.
- Dev overlay in `qat dev` shows the error with the `.qx` location and the boundary that caught it.

### A10. Router additions — PHASE 3

- `page(path, { load, catch, keep, prefetch, defer })`: `catch: './pages/error.qx'` renders on `load` failure with `{ error, retry }` props; without it, the error propagates to the nearest layout `catch`, then to a root `router({ ... }, { catch })`.
- `load({ params, query, signal })`: receives an `AbortSignal` that is aborted when the navigation is superseded; the superseded page is never rendered. Layout and page loads along the matched chain run in parallel (`Promise.all`); a page's `load` may `await parent()` to opt into sequential dependence.
- `throw redirect('/login')`, `throw notFound()` from `load` and guards; both are handled by the router, not by boundaries.
- `router.pending: Signal<boolean>` and `router.pending.to: Signal<Route | null>` for progress UI; navigation runs inside `transition()` (B8) by default; `defer: true` renders the page immediately with `data.loading` instead of waiting.
- `router.onNavigate((from, to) => void | false)` — sync hook, returning `false` cancels (unsaved-changes prompts, analytics).
- Native `<a href>` interception stays the only link API; `<a data-no-router>` opts out.

### A11. `keep` limits — PHASE 3

`keep: true` ≡ `keep: { max: 5 }`. LRU per route; `key: (params) => string` chooses the instance identity (default: full path). Evicted instances are disposed normally (effects, `load` subscriptions, portals). `keep` instances count toward the `load` cache subscriber count only while mounted.

---

## Phase placement summary

| Phase | Items |
|---|---|
| Before 1 | B1, B4 (write into `DESIGN.md` before coding) |
| 1 | B1 runtime helper `u()`, B4 proxy semantics and tests |
| 2 | B5, B6, B9, A1–A7, A9 |
| 2b (new) | B2, B3 — shadow TSX, `check`, `.d.ts`, LSP on TS language service |
| 3 | B8, A8, A10, A11 |
| 4 | B7, B10, B11 |

Update `size-limit` budgets: `qat` core stays ≤ 4 kB including `u`, `raw`, `shallow`, `mergeProps`, `splitProps`, `Portal`, `Dynamic`, `onError`; `qat/router` stays ≤ 2 kB including A10/A11; `qat/head` ≤ 0.4 kB. If a budget cannot be met, report which item costs what and stop for a decision — this is the one case where stopping is correct.

## Tests added by this fix prompt

- Compiler corpus +120 cases: children/slots/render-prop forms, `emits`/`emit` typing, `bind:` protocol on components, spread merge order, `expose`/`ref` typing, reserved-identifier errors with fix-its, CSS attribute scoping (`:global`, `:deep`, keyframes), closure-arg lint, proxy-escape lint.
- Runtime: proxy cache identity, `raw`/`shallow`, path-level tracking, `Portal` ownership (inject through portal, dispose with parent), `Dynamic` swap disposal, `{try}` catch matrix (sync render / effect / mount / derived / event handler / load) with exact expected outcomes, `retry`, `onError` ordering.
- Router: parallel chain loads with timing assertion, abort on superseded navigation, `redirect`/`notFound`, `catch` escalation order, `pending` lifecycle, `keep` LRU eviction and disposal.
- Federation: singleton merge (same major), hard error (different major), react remote isolation.
- Scheduling: `defer` flush timing with fake `postTask`, `transition.pending`, `chunked` frame budget.
- HMR: the B11 Playwright matrix (style-only, template, store, rename, error overlay, routes) with the < 50 ms assertion.
- Shadow TS: 60 error-location cases + 40 must-pass cases (B2).

`DECISIONS.md` must record each Part B decision with its date and this fix prompt as the source.
