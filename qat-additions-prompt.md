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

### 2.5 HMR across federation — PHASE 4

Federation and HMR are both Phase 4; they must work together, because a remote's developer edits their remote inside a running shell. The singleton runtime (fix prompt B7) is what makes this possible: one owner tree, one swap mechanism.

- **Dev manifest.** A remote's `qat dev` serves `qat.json` in dev form: `exposes` point at its per-file transform URLs (no bundle), plus `hmr: "ws://host:port/__qat/hmr"` and `dev: true`. CORS headers are set so another origin's shell can import the files.
- **Multi-socket HMR client.** The shell's HMR client connects to its own socket and to the socket of every remote whose manifest is in dev form. Messages carry `{ remote, kind, file, affected[] }`; the §2.2 table applies unchanged — a remote component re-renders in place with state preserved (B10 keys are prefixed with the remote name so two remotes' `Button.qx` never collide), a remote `routes.js` change rebuilds the shell's route table. A remote manifest change (new expose, changed shared versions) is still a full reload.
- **Remote URL overrides without code changes.** `qat dev --remote payments=http://localhost:5174` and `PUBLIC_QAT_REMOTE_PAYMENTS=…` in `.env.development` override the URL a `federate()` call uses, in dev only.
- **Local remote inside a production shell.** `qat dev --shell https://portal.example` opens the real shell with an import-map override that points this remote at the local dev server. The shell accepts overrides only when `federate({ overrides: { token: import.meta.env.PUBLIC_QAT_OVERRIDE_TOKEN } })` is set and the token matches a `?__qat_override=` query parameter or `localStorage` entry; the override UI (a small floating panel listing remotes and their current source) ships in dev builds only. Production shells with no `overrides` option ignore override attempts entirely.
- **Other-framework remotes** (bridge-react etc.) keep their own tooling's HMR; the shell only re-passes props at the bridge boundary when the remote re-registers its element.
- **Tests (`examples/federation`, Playwright):** edit a component in the Qat remote → updated in the shell in < 100 ms (two hops), its state preserved, the shell's own state untouched; edit the remote's `routes.js` → shell route table updated, current page kept; add an expose to the remote → full reload with the overlay explaining why; `--shell` override against a built shell served by `qat preview` with a token → remote served from the dev server; without the token → ignored.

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

## 6. Later additions — placed in Phases 6, 7, 9, 11 (do not start before the phase)

### 6.1 Phase 6 — launch readiness

- **`qat mcp`**: an MCP server exposing `check` (with `--json` diagnostics), `compile` (one file → output + source map), `explain` (§6.1 below), `migrate --audit`, and docs search over `docs/`. Stateless, ≤ 300 LOC over existing commands; documented for Claude Code and Cursor with a one-line config each.
- **`qat init` writes `AGENTS.md`** (and a `CLAUDE.md` that includes it): the React→Qat dictionary, the reserved identifiers, the one-way-per-concept rules, the `.qx`/`.tsx` surface rule, and how to run `qat check --json`. Regenerated by `qat upgrade`.
- **`qat explain <file> [component]`**: prints the reactive graph of a component as text — each signal/derived/load, the DOM positions and effects that read it, and which props it flows into. Same data the devtools (Phase 8) will show.
- **Accessibility as compile diagnostics** (compiler, both surfaces): `<img>` without `alt` (exists, error); `<button>`/`<a>` with no accessible name (warning); `on:click` on a non-interactive element without `role` and a keyboard handler (warning); form controls without a label or `aria-label` (warning); `tabindex` > 0 (warning). Codes `QX-A11Y-*`, each with a fix-it; suppressible per line. Must not fire on `qat/ui` components.
- **Security in `compress`**: `integrity` (SRI) attributes on every emitted `<script>`/`<link>`; a `csp.json` listing hashes/nonce placeholders for inline bootstrap and critical CSS; a `dist/audit.json` with every bundled package and version.
- **Route budgets**: `page(path, { budget: '30kb' })` — `compress` fails when the route's initial chunk set exceeds it; `--analyze` shows budget vs actual per route.
- **Agent Benchmark leaderboard page** on the docs site: per model, per framework, per month; the benchmark harness publishes JSON the page reads.
- **Runtime explain for agents**: in dev builds (0 B in `dist/`), `window.__qat.explain(element)` returns `{ component, file, line, signals: [{ name, value, lastUpdates: 5 }], props, owner chain }` as JSON; `__qat.explain()` with no argument returns the route and the live store/load summary. Documented for Claude in Chrome and similar agents; the same data the devtools (Phase 8) renders.
- **Reactive impact inlay hints** (LSP): next to every `state`/`derived`/`load`/`store` declaration, an inlay hint from static analysis — "3 derived · 47 nodes · 2 components" — computed from the compiler's reactive graph without running the app; hover lists the readers with file:line. Off by default in `.tsx` (opt-in), on in `.qx`. Rebuilt incrementally on edit; must not add more than 50 ms to completion latency on the scale corpus.
- **Dead code at the app level**: `qat check --unused` reports components no route can reach, stores and signals nothing reads, `emits` events no parent listens to, exposed federation modules no shell in the workspace imports, and CSS rules no JSX matches (the latter already exists per-file; this is cross-file). Output is JSON-capable and grouped by package; each entry has a confidence (`certain` for static reachability, `likely` for dynamic `<Dynamic>`/`lazy` targets). Never auto-deletes.

### 6.2 Phase 7 — with render modes

- **`qat compress --pwa`**: route-aware service worker (precache the entry route and its chunks, runtime cache for other routes and `load` GET responses with the cache's `stale` policy), offline fallback page, manifest generation from `index.html` metadata.
- **`@qat/vitals`** (≤ 300 B): INP/LCP/CLS/TTFB per route, batched to a configured endpoint with `sendBeacon`; no third-party endpoint by default; documented as the data source for the flagship case study.
- **Offline forms**: `form(schema, { offline: true })` — when a submit fails for lack of network, the submission is queued in IndexedDB (via the store adapter from the lazy prompt), the form shows a "queued" state with the queued count, and the service worker replays the queue in order when the network returns (Background Sync where available, `online` event otherwise). Replay results are routed to the form's `onSubmitted`/`onFailed` callbacks; conflicts (409) surface as a form error with the server message. Tested with Playwright network emulation.
- **Prioritized resume**: `page(path, { resume: ['#search', '#cart'] })` — in server/static render mode, the listed subtrees' signals are deserialized and their effects attached first, synchronously on the first script task; the rest of the page resumes in `idle` chunks (B8 scheduler). Unlisted interactive elements show `aria-busy` until resumed; events on them are queued and replayed (same mechanism as `lazy`'s `interaction` trigger). Without the option, resume order is document order. Measured in Playwright: time-to-interactive of a listed element on a throttled CPU must not depend on page size.
- **Core trimmed to the app** (`compress`): the compiler already knows every runtime capability an app uses — which binders, which blocks (`{for}` keyed diff, `{try}`, `{switch}`), which delegated event types, whether `transition:`, `Portal`, `Dynamic`, deep state or `selector` appear anywhere. `compress` emits the core with the unused *algorithms* removed, not just unused exports: no keyed list → no LIS reconciler; no `{try}` → no boundary machinery; only `click`/`input` events → a two-entry delegation table; no deep state → no proxy. Each removable unit is a separately testable module behind a stable internal interface, so the full core is the union of units and the trimmed core is a subset — one codebase, no second runtime. Targets on the benchmark apps: a static landing page ≤ 2 kB core, the shop ≤ 3.5 kB; the full core unchanged at 4.15 kB. `--analyze` reports which units were kept and why (the syntax that required each). Federation: a shell and its remotes share one core, so trimming uses the union of all manifests' declared capabilities (`qat.json` gains `uses: [...]`); a remote using a unit the shell trimmed is a `QatFederationError` at boot with the unit named. Dev mode always loads the full core.
- **Speculative navigation** (`@qat/router`): on link hover or viewport entry, after the existing prefetch of module and `load` data completes and only when the main thread is idle, render the target route into a detached tree using the `transition()` detached-build path, hold it with its disposed-on-abandon owner; on click, swap in the prebuilt tree (navigation becomes a commit, ~0 ms) and run `mount`. Rules: only routes whose `load` is marked idempotent (`page(p, { load, speculate: true })` — opt-in per route, default off; `--profile` from §10b can turn it on by evidence), at most 2 held trees (LRU), discarded on `saveData`/`effectiveType` 2g, on low-memory signal, or after 30 s; a held tree never receives events and never runs `effect` side effects beyond DOM construction (effects start at commit). Playwright: measure click-to-paint for a speculated route vs normal navigation; assert no `load` call duplicates and no effect runs before commit.

#### 6.2.0 Render modes — Phase 7 design rules (read before implementing main §12 Phase 7)

Next-style SSR complexity (Suspense boundaries, RSC/client split, "use client", hydration mismatches, loading.tsx, PPR + ISR as separate systems) exists to work around VDOM hydration. Qat resumes instead of hydrating and every dynamic position is a signal, so most of those concepts must not be reintroduced. Rules:

- **Per-signal cache, not per-route.** `load(fn, { cache: 'static' | '<duration>' | 'user' })`: the server caches the HTML fragment bound to that `load` by its policy — `static` once at build, a duration with stale-while-revalidate at the edge/node adapter, `user` never. A route therefore splits into cached and dynamic parts automatically from the compiler's binding map; no shell/holes annotation, no route-level `revalidate`. Several policies may coexist on one page. `qat check` reports a `user`-cached `load` whose output reaches a `static` fragment.
- **Resume with different data.** Server HTML may be the shared, cacheable version (all `cache: 'static'`/duration loads rendered, `cache: 'user'` loads rendered as their automatic skeleton); on resume the client runs the `user` loads and updates only those positions. `load(fn, { cache: 'static', then: 'user' })` renders a public value server-side and replaces it client-side. Hydration mismatch cannot occur because the DOM is never rebuilt; a test asserts that a deliberately different client value only touches its own nodes.
- **Streaming without Suspense.** The string renderer emits HTML immediately; each pending `load` emits its marker and skeleton, and completed loads are appended as `<script type="qat/data" for="…">` chunks in completion order; the resume runtime fills signals as chunks arrive. `load(fn, { stream: 'critical' })` blocks the initial HTML (for SEO content); default is deferred. No boundary components exist; nesting is free because each signal is independent.
- **Server/client boundary is a compile error.** In `mode: 'server'`/`'static'` routes: `window`/`document`/DOM APIs inside `load`, `static()`, or server-run code → error; a component with `on:`/`bind:`/`mount` reachable from a non-island server route → error naming the component and suggesting `island`; private env in client code → error (exists). There is no `"use client"`/`"use server"` directive; the route mode and the compiler decide.
- **Progressive forms.** A `form(schema)` on a server-rendered route works without JS: native submit posts to a generated endpoint that validates with the same schema and re-renders with errors; when JS resumes, the same form becomes the reactive `form()` with no markup change. One schema, both sides; documented as the default for public-sector forms.
- **Federation in SSR.** A remote's `qat.json` may expose server entries (`exposes: { './routes': { client, server } }`); the shell's server imports the remote's server module (same process) or fetches an HTML fragment from the remote's own server/edge (`<!--qat:remote:payments-->` marker, ESI-style, with a timeout and fallback to the client path); remote signals resume with the same mechanism, prefixed by remote name (as in HMR). Tested in `examples/federation` with one remote rendered server-side and one client-only.
- **Existing primitives carry over, no new rituals:** `<Head>` store → `<head>` in the string renderer; `throw redirect()` / `notFound()` → HTTP 3xx/404 from the server adapter; `{try}{catch}` renders the catch branch server-side and offers `retry` on the client; layout chains run their parallel `load`s on the server exactly as on the client; the image pipeline (lazy prompt) serves `<picture>` in SSR output. Each gets one test.
- **Not built:** server components as a distinct component kind; edge/node abstraction beyond the adapter interface; any config file for render modes (`page(p, { mode })` and `package.json#qat.adapter` only).

Definition of done for 6.2.0: the shop runs in `server`, `static` and `island` modes with the full Playwright suite; a page mixing `static`, `5m` and `user` loads shows three cache behaviors under a mocked clock; streaming order and `stream: 'critical'` verified; the compile-error matrix for the boundary rules; a JS-disabled Playwright run submits a form successfully; the federation SSR example passes; Lighthouse on the shop's server-rendered home ≥ 98 on throttled mobile.

#### 6.2.1 Bundler — Phase 7 (the `compress` layer over Rolldown; Rolldown itself is not modified)

Principle: the compiler knows exactly what every route needs; `compress` turns that knowledge into the smallest correct output. Nothing here adds configuration. Items marked *mechanism now, binding later* build the compile-time machinery in Phase 7 and connect it to a Phase 9 package when that package exists.

- **Exact per-route sets, not heuristics.** For every route the compiler emits the full requirement set: runtime units (from core trimming), components, CSS, `load` endpoints, i18n keys (when `t()` is present). `compress` derives from it the `modulepreload` list, the Early Hints list (Phase 7 render modes), the service-worker precache list (`--pwa`), and the chunk membership. The "shared chunk" is no longer a global heuristic: modules are grouped per route-set intersection, and modules smaller than 3 kB (minified) are merged into their most common requester; `lazy()` targets stay separate. `--analyze` shows, per route, the set and which rule placed each module.
- **Module-level content addressing.** Chunks are addressed by the content hashes of the modules they contain; the import map maps module ids to hashed URLs, so a change to one module invalidates only chunks containing it. Target measured on the scale app: changing one leaf component re-downloads ≤ 2 % of total JS on the next visit (today's chunk-level hashing re-downloads the whole route chunk plus any shared chunk it touches). Report before/after bytes for three edit scenarios (leaf component, shared component, store).
- **Incremental `compress`.** A persistent cache in `node_modules/.qat/` keyed by module content hash and the compiler version: a second `compress` re-transforms only changed modules and rewrites only chunks whose membership or content changed; unchanged chunks keep their hashes. Target: scale app 2.8 s → < 0.5 s for a one-file change; a clean build is unchanged. `--no-cache` forces a full build; the cache is safe to delete at any time.
- **Semantic shaking beyond exports.** The compiler passes `compress` facts it already has: which runtime units are used (core trimming), which third-party functions are called and with which constant arguments. `compress` applies them where a library declares support via a small `qat.shake.json` in its package (first-party: `qat/ui`, `qat/i18n`; documented for others) — e.g. a date formatter called only with constant patterns drops unused locale tables. No guessing on libraries without the manifest.
- **Audience builds** (*mechanism now, binding later*). `qat compress --audience <name>` builds a `dist/<name>/` that excludes every route, component, store and runtime unit reachable only under that audience's exclusion set. In Phase 7 the exclusion set comes from `page(p, { audience: ['officer', 'admin'] })` on routes; in Phase 9 `@qat/policy` supplies it from `can()` usage so no route annotations are needed. Excluded code is absent from the output, not hidden; a link to an excluded route in the included set is a compile error. Each audience has its own SRI/CSP/audit files.
- **Locale-split chunks** (*mechanism now, binding later*). When a `t()`-shaped call is statically analyzable (literal key), `compress` emits per-route, per-locale message chunks loaded by `Accept-Language`/the active locale signal, instead of one dictionary. Phase 7 provides the mechanism against a plain JSON dictionary; `qat/i18n` (Phase 9) is its first-party consumer.
- **Build regression gate.** `compress` writes `dist/report.json` (per route: chunk set, sizes, runtime units, dependencies, i18n keys, env names) and, when a previous report is given (`--compare prev/report.json`, default: the last build's), prints the diff: size deltas per route, new dependencies, runtime units added ("this change brings `Portal` into 12 routes, +80 B each"), budgets crossed, i18n keys lost. A GitHub Action posts it as a PR comment. Exit code reflects `--fail-on size|deps|budget`.
- **Deterministic, provable output.** Same source + same toolchain version = byte-identical `dist/` on any machine: no timestamps, fixed file ordering, hash salts derived from content only; a CI job builds twice on two OSes and diffs. `dist/proof.json` records the source commit, toolchain version, lockfile hash and every output file's hash, signed with a project key when `--sign <key>` is given. This is the input for the audit story (SRI/CSP/audit from Phase 6).
- **Prod chunk view in dev.** `qat dev` computes the production chunk set and size for the current route from the compiler graph (no bundling) and shows it in the dev overlay and `__qat.explain()`: "this route: 14.2 kB in production, budget 15 kB, 6 chunks". Updates on HMR. Lets developers see budget impact while writing code instead of at `--analyze` time.
- **Streaming output** (optional, small). `compress --stream` writes each route's chunks as soon as they are final so a deploy adapter can upload route by route; useful only for very large apps — implement only if the Phase 7 deploy adapters can consume it without complexity, otherwise record as deferred.

Definition of done for 6.2.1: scale-app numbers for module-level invalidation (three scenarios), incremental build time, and deterministic double-build diff = empty; `report.json` diff shown on a sample PR; audience and locale mechanisms tested against route annotations and a JSON dictionary; dev overlay shows prod size; all route sets verified against actual network requests in Playwright (no module loaded that is not in the route's set, every module in the set preloaded).

### 6.3 Phase 8 — devtools

- **App-level snapshot and replay**: `snapshot()` from `@qat/devtools` serializes the whole reactive state — every global and scoped `store`, the `load` cache (keys, data, timestamps), the router state (URL, params, keep instances by key), form values, and `<Head>` — to one JSON object with a schema version; `restore(json)` rebuilds it. `qat replay snapshot.json` starts `qat dev` with the app restored to that state. A "report a problem" helper (`report()` → snapshot + last 50 `onError` entries + user agent) is documented as the production bug-report path, with a redaction hook for sensitive fields (`store({ … , redact: ['token'] })`). Devtools panel gets a "load snapshot" button.
- **Action log, replay to test**: in dev builds and in production when `report()` is enabled, the runtime keeps a ring buffer (default 200 entries, ≤ 64 kB) of user-originated signal writes — each entry `{ t, signal, from: 'click'|'input'|'navigate'|'submit'|…, target selector, value summary }` — alongside the snapshot. `qat replay bug.json` restores the snapshot *and* replays the actions with timing, pausing on the first `onError`. `qat replay bug.json --to-test` writes a Playwright test that performs the same actions and asserts the final DOM of the touched nodes; the generated test is a starting point, marked for human review. Redaction from `report()` applies to action values too.
- **`qat budget`**: one table per route joining build-time numbers (initial chunk set size, `page(p, { budget })` limit) with field numbers from `@qat/vitals` (p75 LCP/INP/CLS over a configurable window, fetched from the configured endpoint): `route · build kB · limit · p75 LCP · p75 INP · target · status`. Runs in CI with `--fail-on build|field|both`; the devtools Routes panel shows the same table live.

### 6.4 Phase 9 — ecosystem

- **`qat api <openapi.json>`**: generates a typed client (`api.users.get({ id })` → typed response and error, `AbortSignal` threaded through) that `load` consumes directly; regenerates on spec change; no runtime dependency beyond `fetch`.
- **Forms from the backend contract**: `form(api.users.create)` — field types, required/optional, string/number constraints, enums and formats come from the operation's request schema; validation messages map to native Constraint Validation; the submit calls the operation with the typed body. When the OpenAPI spec changes a field (adds `required`, changes a type), the next `qat check` reports every form bound to that operation. Server-side validation errors (422 with a problem-details body) are mapped back to fields by path.
- **Standard Schema in `form()`**: any Standard-Schema-compatible validator (zod, valibot, arktype) accepted as the schema; messages mapped to the native Constraint Validation UI.
- **Reactive-graph tests** in `qat/test`: `const r = render(<Cart />)`; `expect(r.click('#add')).toUpdate(['#total', '#count'])` asserts exactly which bound nodes re-rendered (by `ref` name, `id` or selector) and `toRunEffects(n)` asserts the effect count; failures print the diff of expected vs actual updated nodes. Documented as the way to catch "one click updates 500 nodes" regressions in unit tests.
- **Compile-time permissions** (`@qat/policy`): a `policy.json` (or the OpenAPI security schemes via `qat api`) declares permissions; `can('orders.cancel')` is typed against it, an unknown permission is a compile error, `{if (can(…))}` blocks are ordinary blocks; `qat check --policy` emits per-route and per-component permission usage for audits; the runtime `can()` reads a `provide`d policy resolver so the same code works with any auth backend.
- **i18n completeness** in `qat/i18n`: `t('checkout.title')` typed from the message catalogs; a key missing in any configured locale is a compile error; with i18n enabled, bare text nodes in `.qx`/`.tsx` JSX are `QX-I18N-BARE-TEXT` warnings (suppressible per element with `i18n-ignore`); `qat i18n extract` writes new keys into every locale file with `TODO` values.
- **Error reporting adapters**: `onError` → Sentry and OpenTelemetry adapters with `.qx` source-map-aware stacks (`@qat/report-sentry`, `@qat/report-otel`), each ≤ 200 LOC.
- **`custom-elements.json`**: `qat federate` and `define()` emit the standard Custom Elements Manifest for every exposed component, so design systems get docs, Storybook and editor support for free.
- **`migrate --map`**: before converting, builds the React app's state-flow graph (which components read which Context, hook state, store slice, and how many levels props travel) and emits a report with Qat-shaped proposals: "these 5 Contexts share consumers → one `store()`", "this prop crosses 6 levels → `provide`/`inject`", "this `useReducer` is only read here → component `state`". Each proposal links the files; `migrate --apply-map` performs the ones marked `safe`. The report is also a Mermaid graph for docs/PRs.
- **Change impact for review**: `qat check --impact <base-ref>` compares the compiler's graph between a git base and the working tree and prints, per changed `.qx`/`.tsx`/store/route file, what is affected: components that render it, parents listening to changed `emits`, readers of changed store fields, routes whose chunk set changed (with size delta), federation shells in the workspace importing a changed expose. Output as Markdown (for a PR comment via a provided GitHub Action) and JSON. Type errors are already caught by `check`; this reports *reach*, not breakage.
- **Golden state tests** in `qat/test`: `golden(Component, { props: {...}, states: 'auto' })` enumerates the component's reachable state space from the compiler's graph — every boolean signal, every union-typed signal member, `load` in loading/data/error, every `{if}`/`{switch}` branch — caps the product at a configurable limit (default 64 combinations, warning above), renders each in happy-dom, and snapshots the DOM. Changes show as a per-combination diff; `--update` accepts. Combinations the user names explicitly (`states: [{ open: true, items: [] }]`) are added to the auto set. Replaces hand-written stories for coverage of visual states.

### 6.5 Phase 10b — optimization layer (new phase, after 10, before 11)

Everything here uses information Qat already has — the compiler's view of the code and the runtime's view of its own process — and sends nothing anywhere. Each item is opt-in or automatic without data collection; none requires user tracking.

- **`static()`** — build-time evaluation. `let menu = static(() => buildMenu(routes))` runs the function at compile time (in the toolchain's Node process, with `import`s resolved, no DOM, a 5 s cap per call) and replaces the call with the serialized result as a literal; the function and its imports are then unreachable and tree-shaken. Allowed inputs: anything serializable (JSON, Map/Set, Date, typed arrays); a non-serializable result or a runtime-only import (`window`, `fetch`) is a compile error naming the offending value. Results are cached by content hash of the function and its imports, so unchanged inputs do not re-run. When a `static()` result feeds an `{if}`/`{switch}` with a literal condition, the compiler folds the branch. `static` joins the reserved identifiers (fix prompt B5). Corpus: menu-from-routes, i18n table, config object, a non-serializable error, a branch fold.
- **Cold signals** — memory for `keep` instances and large stores. The runtime tracks, per signal, last read time and subscriber count; a signal with no subscribers and no read for `cold.after` (default 60 s) in a `keep` instance or a store marked `store({ ..., cold: true })` is serialized with the snapshot mechanism (Phase 8) into IndexedDB and its in-memory value released; the next read restores it synchronously from an in-memory index if still cached by the browser, otherwise asynchronously with the signal reporting `pending` until restored. Deep proxies serialize via `raw()`; non-serializable values are never made cold (documented). Devtools shows cold signals greyed with their size. Measured on the scale app with 50 kept pages on a throttled device: heap after 5 minutes idle must drop by ≥ 60 % versus without cold storage, and restore latency ≤ 20 ms for an in-index signal.
- **Profile-guided build, local profiles only** — `qat compress --profile <file>`: the profile is an aggregate-counter JSON (`route visits`, `route transitions`, `component visible ratio`, `signal write counts`) produced by `@qat/vitals` from the team's own UAT/staging sessions or by `qat dev --count` from developer sessions; never from production by default. `compress` uses it to merge routes that are usually visited together into one chunk, to set `prefetch`/`speculate` per route by observed transition probability, to switch rarely-visible components to `lazy(..., { on: 'visible' })`, and to order `derived` evaluation by frequency. Without a profile, the compiler falls back to static estimates from the route graph (links, menus, guards). `qat check --suggest` reads the same profile and reports signals never written and loads always served from cache, with fix-its (`const`, `stale: Infinity`). Documented rule, repeated on the vitals page: Qat never sends data to Qat; any endpoint is the project's own; production collection is opt-in, identifier-free, counters only.
- **Phase 7 items in the same spirit** (core trimming, speculative navigation) are specified in §6.2 and land in Phase 7; 10b extends them with the profile input.

### 6.6 Phase 11 — governance

- **`qat upgrade`**: version-to-version codemods shipped with every minor/major that changes an API; `DECISIONS.md` gains a rule that no breaking change ships without its codemod and a `migrate`-style report. Promised in docs from v1.

---

## Phase placement

| Phase | Items |
|---|---|
| Before 2 | §1 decision in `DESIGN.md`/`DECISIONS.md`, §1.5 housekeeping |
| 2 / 2b | §1.3 entry-point test, §3 `.tsx` surface |
| 3 | §4 state management, §5.1 class/token checks, §5.2 variants |
| 4 | §2 HMR mechanism, §5.3 preprocessing, Tailwind `@apply`, styled-components migrate |
| 6 | §6.1 — `qat mcp`, `AGENTS.md`, `qat explain`, runtime `__qat.explain`, reactive inlay hints, `check --unused`, a11y diagnostics, SRI/CSP/audit, route budgets, leaderboard |
| Lazy prompt | automatic skeletons (`fallback: 'auto'`, `<Skeleton of>`) — see `qat-lazy-prompt.md` §1.5 |
| 7 | §6.2.0 render-mode rules (per-signal cache, resume with different data, streaming without Suspense, boundary compile errors, progressive forms, federation in SSR); §6.2 — `--pwa`, `@qat/vitals`, offline forms, prioritized resume, core trimmed to the app, speculative navigation; §6.2.1 bundler: exact route sets, module-level hashing, incremental compress, semantic shaking, audience + locale mechanisms, regression gate, deterministic/proof output, prod view in dev |
| 8 | §6.3 — app snapshot / `qat replay` / `report()`, action log → replay → test, `qat budget` |
| 9 | §6.4 — `qat api`, forms from the contract, Standard Schema, reactive-graph tests, `@qat/policy`, i18n completeness, error adapters, `custom-elements.json`, `migrate --map`, `check --impact`, golden state tests |
| 10b | §6.5 — `static()`, cold signals, profile-guided build (local profiles), `check --suggest` |
| 11 | §6.6 — `qat upgrade` |

`DECISIONS.md` records each section with its date and this prompt as the source.