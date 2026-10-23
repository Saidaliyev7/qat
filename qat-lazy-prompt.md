# Qat — Lazy Loading Prompt (run after `qat-main-prompt.md` and `qat-fix-prompt.md`, once Phase 6 is complete)

You are continuing work on the **Qat** framework repository. Phases 1–6 of `qat-main-prompt.md` (with `qat-fix-prompt.md` applied) are done: the runtime core, the `.qx` compiler, router/store/load/form, the toolchain (`dev`, `compress`, `check`, `migrate`), federation, and the launch assets exist and pass CI. Before writing code, read `DECISIONS.md`, `packages/qat/DESIGN.md`, `packages/compiler/README.md`, and the chunk-graph code in `packages/toolchain`. Everything below must respect the five principles and the layer discipline from the original prompt. Where a detail is open, pick the option that keeps the runtime smaller, record it in `DECISIONS.md`, and continue — do not stop to ask.

## 0. Goal

Make Qat lazy at every level below the route, with no new concepts for the user beyond one macro (`lazy`) and one attribute (`eager`). Route-level lazy loading already exists; this prompt adds five things:

1. Component-level `lazy()` with trigger strategies, and automatic skeletons derived at compile time
2. Asset and image pipeline defaults
3. Deferred store hydration and `load` cache GC
4. Per-chunk CSS delivery
5. A centralized prefetch policy and the tests that prove all of it

Runtime budget for everything in this prompt combined: **≤ 0.7 kB gzip** added to `qat` + `router`. `size-limit` must be updated and must fail CI if exceeded.

---

## 1. `lazy()` — component-level lazy loading

### 1.1 User-facing API (compile-time macro in `.qx`)

```jsx
let Chart = lazy(() => import('./chart.qx'));                       // default: on: 'load'
let Editor = lazy(() => import('./editor.qx'), { on: 'visible', fallback: <Skeleton rows={6} /> });
let Map = lazy(() => import('./map.qx'), { on: 'interaction', margin: '200px' });
let Stats = lazy(() => import('./stats.qx'), { on: 'idle', timeout: 2000 });

<Chart data={series} />     // used exactly like a normal component; props are typed from the target module's default export
```

Options:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `on` | `'load' \| 'idle' \| 'visible' \| 'interaction' \| Signal<boolean>` | `'load'` | when to fetch the module |
| `fallback` | JSX | nothing | rendered in place until the module resolves |
| `margin` | string | `'0px'` | `rootMargin` for `'visible'` |
| `timeout` | number (ms) | `3000` | for `'idle'`: fetch anyway after this long if no idle period comes |
| `prefetch` | `'hover' \| 'none'` | `'none'` | for `'interaction'`: also start fetching on pointer hover over the placeholder |

A `Signal<boolean>` for `on` means: fetch when the signal first becomes `true` (`on: showDetails`).

### 1.2 Compiler

- `lazy` is a reserved macro (already rejected as a user identifier). Compile `let X = lazy(loader, opts)` to `const X = createLazy(loader, opts)` from the runtime.
- The resulting `X` is usable in JSX exactly like a component. Props type: the compiler resolves the dynamic import target statically (string literal path only — a non-literal path is a compile error with a fix-it) and types `X`'s props from that module's default export.
- A `lazy` component may appear inside `{if}`, `{for}`, `{try}` blocks. Inside `{try}`, a failed module fetch is caught by the enclosing `{catch}` with the fetch error.
- `lazy` outside a component or at `.qx` module scope is allowed (module-scope lazies are shared across instances). `lazy` inside loops or conditionals in the component body is a compile error (same rule as `state`).

### 1.3 Runtime (`createLazy`)

- Renders a placeholder: the `fallback` nodes if given, else a single comment node (never an element — do not disturb layout or CSS selectors).
- Trigger implementation:
  - `'load'`: start the import immediately on first render of the placeholder.
  - `'idle'`: `requestIdleCallback` with `timeout`; fallback to `setTimeout(timeout)` where unavailable.
  - `'visible'`: one shared `IntersectionObserver` per `margin` value (do not create one per component). For a comment-node placeholder, observe the nearest element sibling/parent chosen by the compiler as the anchor. Disconnect after trigger.
  - `'interaction'`: attach `pointerdown`, `keydown`, `focusin`, `touchstart` on the anchor; on first event, start the import, then **replay** the event on the mounted component's root after resolution (dispatch a cloned event; document that `preventDefault` from the original is not preserved). With `prefetch: 'hover'`, `pointerenter` starts the import without replay.
  - `Signal<boolean>`: `watch` the signal; trigger once.
- The import promise is cached per `createLazy` instance (one fetch no matter how many placeholders) and per module URL globally (two different `lazy()` of the same path share the fetch).
- Abort: if the placeholder is unmounted before the module resolves, the pending result is discarded (the module itself cannot be aborted once requested; ensure no DOM is created and no effects are registered after unmount).
- Resolution: swap placeholder → component in one batch; preserve focus if the placeholder had it; run the component's normal lifecycle (its `mount` runs after insertion).
- Errors: rejected import → throw inside the owner scope so `{try}{catch}` catches it; without a boundary, log and leave the fallback in place.
- SSR readiness: the placeholder must be representable as a serializable marker (`<!--qat:lazy:<id>-->`) so a future string renderer can emit it. Do not implement SSR; keep the marker format in `DESIGN.md`.

### 1.4 `compress` integration

- Each `lazy()` target is a chunk boundary (same as `page()`); the chunk graph records `{ id, url, size, trigger, cssUrl? }`.
- For `on: 'load'` lazies that are reachable on a route's initial render, `compress` adds them to that route's `modulepreload` list (they are fetched in parallel, not sequentially after the parent chunk).
- `qat check` reports lazies with `on: 'load'` whose chunk exceeds 30 kB gzip as a warning suggesting `idle`/`visible`.

### 1.5 Automatic skeletons

The compiler already holds every component's static template. From it, it derives a skeleton version at compile time — no runtime generation:

- `lazy(() => import('./chart.qx'), { fallback: 'auto' })` renders the target component's skeleton until the module resolves. Because the target is a different file, the compiler emits the skeleton template into the *importing* file's chunk (it is static HTML, typically < 300 B), so it is available before the lazy module arrives.
- `<Skeleton of={ProductCard} />` (from `qat`, ≤ 120 B runtime) renders a component's skeleton anywhere — the `{if x.loading}` idiom becomes `{if (x.loading)} <Skeleton of={ProductCard} /> {/if}`. `<Skeleton of={ProductCard} count={3} />` repeats it.
- Derivation rules: text nodes → a `span` with `aria-hidden` sized by the text's average length (static text) or a default of 8 ch (dynamic `{expr}`); `<img>`/`<picture>`/`<video>`/`<canvas>`/`<svg>` → a block with the same `width`/`height` or `aspect-ratio`; `<input>`/`<select>`/`<textarea>`/`<button>` → a block with their default box; `{for}` → three copies of the row; `{if}`/`{switch}` → the first branch; child components → their own skeleton (recursive, cycle-safe); event handlers, `bind:`, `ref` dropped; `class`/`style`/layout attributes kept so the skeleton occupies the same space (CLS 0). Skeleton elements carry `data-qat-skeleton` and a single shared stylesheet (gray blocks, a `prefers-reduced-motion`-aware shimmer) that the user can override with `[data-qat-skeleton]` rules.
- Accessibility: the skeleton root gets `aria-busy="true"` and `role="status"` with a visually hidden "Loading" label; interactive elements inside are inert.
- Opt-out and override: `skeleton="none"` on an element excludes it; `skeleton={<Custom/>}` on a component declares a hand-written skeleton the compiler uses instead; a `.qx` file may export `Skeleton` to replace the derived one.
- Tests: snapshot the derived skeleton for every component in `examples/shop`; Playwright asserts CLS = 0 when a `fallback: 'auto'` lazy resolves; corpus cases for each derivation rule and the overrides.

---

## 2. Assets and images

### 2.1 Imports

`import hero from './hero.png'` resolves to an object in both `dev` and `compress`:

```ts
{ src: string, srcset: string, sizes?: string, width: number, height: number, placeholder?: string /* tiny data: URI */ , type: 'image/avif' | 'image/webp' | ... }
```

- `compress` generates AVIF + WebP + original format at widths `[320, 640, 960, 1280, 1920]` capped at source width, writes hashed files, and fills `srcset`/`type`. `dev` serves the original with real `width`/`height` read from the file (no conversion in dev — keep dev start fast).
- Query modifiers: `./hero.png?w=400,800` restricts widths; `?placeholder` adds a 16-px blurred data URI; `?raw` returns the URL string only (no object).
- Non-image assets (`.svg`, `.pdf`, fonts, video) resolve to a hashed URL string. SVG with `?inline` resolves to the markup string for use with `raw()`.

### 2.2 Compiler rewrite of `<img>`

When `src={x}` and `x` is statically an image asset import (or any object typed `QatImage`), the compiler expands:

```jsx
<img src={hero} alt="Hero" />
```
to
```jsx
<picture>
  <source type="image/avif" srcset={...} sizes={...} />
  <source type="image/webp" srcset={...} sizes={...} />
  <img src={hero.src} width={hero.width} height={hero.height} alt="Hero" loading="lazy" decoding="async" />
</picture>
```

Rules:
- `width`/`height` are always emitted (CLS). `sizes` defaults to `100vw` unless provided.
- `loading="lazy" decoding="async"` are defaults. The `eager` attribute on `<img>` removes `loading="lazy"` and adds `fetchpriority="high"`; the compiler strips `eager` from the output.
- An `<img>` without `alt` is a compile error (a11y).
- `placeholder` present → emitted as `style="background: url(data:...) center/cover"` on the `<img>` and cleared on `load`.
- If the user writes `<picture>` manually, the compiler does not rewrite.

### 2.3 Fonts

`import inter from './inter.woff2'` + usage in `<style>` `@font-face` → `compress` emits `<link rel="preload" as="font" crossorigin>` into the `index.html` head for fonts referenced by the entry route's CSS only.

---

## 3. Stores and `load` cache

- `store({ persist })`: hydration from storage is deferred to the **first read** of any state field (not at store creation). Until hydrated, reads return the initial state and `store.ready` (a `Signal<boolean>`) is `false`; writes before hydration are queued and applied after hydration merges (last write wins, document it).
- Add an async adapter interface `{ get(key): Promise<T>, set(key, v): Promise<void> }` and an `indexeddb` adapter; `'local'`/`'session'` remain synchronous. `ready` is meaningful for async adapters.
- `load` cache: add `gc` option (default 5 min). An entry with zero subscribers is removed after `gc`. Entries with `stale: Infinity` are never GC'd unless `gc` is set explicitly. Add `qat/load`'s `invalidate(keyPrefix)`.
- No changes to the public `state`/`derived` macros.

---

## 4. CSS per chunk

- `compress` collects the scoped CSS of every `.qx` in a chunk and emits it **inside the chunk** as a string registered via `adoptedStyleSheets` on first module evaluation (default: zero extra requests, no FOUC because the style is registered before the chunk's components render).
- `--css-extract` flag: emit `<chunk>.css` files instead; the runtime loads them with `<link rel="stylesheet">` **before** inserting the route's DOM (await `load` event; 1.5 s timeout then proceed). Chunk graph records `cssUrl`.
- CSS shared by ≥ 2 chunks is hoisted into the shared chunk once. Dedupe identical `@font-face` and `:global` rules.
- The entry route's CSS is inlined into `index.html` `<style>` by `compress` (critical CSS for the first paint); `--no-inline-css` disables.

---

## 5. Prefetch policy (router)

Centralize all prefetching in `packages/router`:

- Per-route option `prefetch: 'hover' | 'visible' | 'none'` (default `'hover'`; links in the viewport also prefetch when `'visible'`).
- Global override `router({ ... }, { prefetch: 'none' })`.
- Prefetch = `modulepreload` for the route chunk + its `on: 'load'` lazies + route `load` call (result stored in the `load` cache with the route's key).
- Respect `navigator.connection.saveData`, `prefers-reduced-data`, and `effectiveType` of `'slow-2g' | '2g'`: in these cases downgrade `'hover'` to `'none'` and skip image `srcset` candidates above 960 px (runtime picks `sizes` accordingly).
- Hover debounce 150 ms; cancel if the pointer leaves before it fires. Visible prefetch uses the shared `IntersectionObserver` from §1.3.

---

## 6. Tests and definition of done

Unit (Vitest, happy-dom):
- Compiler: `lazy` corpus — each trigger, `fallback`, inside `{if}/{for}/{try}`, non-literal path error, loop/conditional error, props typing from target module, `<img>` rewrite (every rule in §2.2), `eager`, missing `alt` error.
- Runtime: each trigger fires exactly once; shared fetch for the same path; unmount-before-resolve creates no DOM and registers no effects; interaction replay dispatches the cloned event; focus preserved on swap; `{catch}` receives the import error.
- Store: deferred hydration, queued writes, `ready` with the IndexedDB adapter (fake-indexeddb).
- `load`: GC timing with fake timers; `invalidate`.

E2E (Playwright on `examples/shop`, network assertions via request interception):
- Home route initial JS ≤ 15 kB gzip; zero image bytes above 320 px width on a 375-px viewport.
- A `lazy(..., { on: 'visible' })` chart is not requested until scrolled into view; a `lazy(..., { on: 'interaction' })` editor is requested on first click and the click is replayed (assert a side effect of the click).
- Navigating to `/users/:id` requests exactly one route chunk (+ one CSS file under `--css-extract`); hover on the link prefetches it before the click.
- With `saveData` emulated: no hover prefetch, no srcset candidate above 960 px.
- No layout shift from images (CLS = 0 on the product page, measured with the web-vitals library in the test harness).

Definition of done:
- All tests above pass in CI; `size-limit` passes with the new budget.
- `docs/lazy.md` (one page): the `lazy` macro table, trigger guidance (which trigger for which component type), automatic skeletons and their overrides, image import examples, store `ready`, prefetch options.
- `DECISIONS.md` updated with: interaction replay semantics, placeholder marker format, CSS delivery default, hydration merge rule.
- `examples/shop` updated to use `lazy` for the chart and editor, image imports for product photos, `persist: 'indexeddb'` for the cart.
- Final report: added bytes per package, benchmark delta (must be ≤ 1% on js-framework-benchmark), and the e2e network numbers before/after.
