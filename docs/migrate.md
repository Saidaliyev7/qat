# Migrating from React: `qat migrate`

```sh
qat migrate react-checkout --audit
qat migrate react-checkout --dry
qat migrate react-checkout
qat migrate react-checkout --to qx
```

`qat migrate <dir>` rewrites a React app in place, with the [React → Qat dictionary](README.md#react--qat).
The default target is standard `.tsx` — the smaller diff, and your `tsc`, Prettier and ESLint keep
working ([tsx.md](tsx.md)); `--to qx` goes all the way. `--dry` reports without writing; `--json`
prints the report as data.

What it cannot convert stays visible: a `// TODO:qat` line saying what to do, with the original
code in the comment. Every React construct it meets is counted, so you know how much was automatic.

## On an app we did not write

`qat migrate` was run on [ts-redux-react-realworld-example-app](https://github.com/angelguzmaning/ts-redux-react-realworld-example-app)
(the RealWorld "Conduit" app in React 17 + Redux Toolkit + react-router 5; MIT; commit `cb39756`):
44 source files, 2,423 lines, plus 18 test files (2,352 lines) that migrate leaves as they are.
Coverage counts every React construct, including what migrate does not know: a scan of its output
counts any React left (imports, `React.*` types, unconverted hooks, `className`/`onX` on elements,
undefined React components) and every compile error as left by hand.

| | to `.tsx` | to `.qx` |
|---|---|---|
| first run | 245 of 281 converted (87%), **36** left | — |
| after the fixes below | 291 of 303 (**96%**), **12** left | 291 of 304 (96%), 13 left |
| with guard wrappers and `HashRouter` (Phase 6) | 293 of 299 (**98%**), **6** left | 293 of 300 (97.7%), 7 left |

(The totals grew because the fixed version recognizes constructs the first one did not count; the
number left by hand is the comparable figure.)

The ten construct types left after the first run, and what changed:

| Left after the first run | Count | Now |
|---|---|---|
| `React.FormEvent` type | 7 | DOM `Event` |
| `<Route>` (react-router 5) | 6 | `routes.js`, pages by their named exports; `exact`-less paths get `/**` |
| `React.ChangeEvent` type | 5 | `InputEvent & { target: T; currentTarget: T }` (accepted by `on:input` and `on:change`) |
| `<Redirect>` | 3 | a `redirect()` route |
| compile error: `<If>` as a component's result | 3 | allowed — a block can be the result (the compiler, D100) |
| `.map(…)` that is not one element | 3 | statements before the return, conditional rows, nested maps, destructured items |
| compile error: `{...{ a, b }}` on an element | 3 | expanded into attributes |
| `.map()` inside `&&` | 2 | `<If>` around `<For>` |
| `React.KeyboardEvent` type | 1 | DOM `KeyboardEvent` |
| `NavLink` | 1 | still by hand (the active class) |

Also fixed on the way: a custom hook's parameters are accessors only where they are values (one
typed or called as a function is passed as is); destructuring a hook's result reads its signal
(`const { user } = useStore(…)` → `storeState().user`); a render that returns a computed
expression (`return article.match({ some: (a) => <X /> })`) or returns early becomes a function
result that re-runs with what it reads; `useLocation()`; names that collide with Qat's (`load`).
The owner's three required gaps: **render props** and **children as a function** are recognized
and counted, and a component that returns `children(value)` re-renders when the value changes
(tested in `examples/migrate/react-checkout`, `Orders.jsx`); **`--write-package`** rewrites
package.json from the audit.

Since Phase 6 two more dictionary entries are mechanical:

- **Route guard wrappers** (react-router 5): a component that renders `<Route {...rest}>{children}</Route>`
  with `{cond && <Redirect to="/x" />}` becomes, at each use inside `<Switch>`,
  `guard(() => !cond, page(…), { redirect: '/x' })` in routes.js, the use's props substituted
  (`<UserOnly logged={isLoggedIn()}>` → `guard(() => isLoggedIn(), …)`, with the import); the
  wrapper's definition goes. When the condition is the layout's own value (Conduit:
  `userIsLogged`, computed in `App`), the guard is written with it and a `// TODO:qat` says to
  read the same value there — a guard runs before any component.
- **`HashRouter`**: the wrapper goes, `/#/x` links become `/x`, and the entry sends old `/#/…` URLs
  and bookmarks to their path (`history.replaceState`) before the first render.

All the way, on the same app (Phase 6):

| Step | Result |
|---|---|
| `qat migrate --keep-unconverted` | 296 of 302 constructs converted (98%), **1 file bridged** (the header, a React 17 island), `tsconfig.json` set for Qat: the app runs at once (checked in Chrome with its API stubbed) |
| `qat migrate --ai`, through `qat mcp` | the 6 TODOs left (5 guard values, 1 `NavLink`) put to the agent: **2 proposals** (one answer wrote all five guards from the Redux store), both applied; no TODO and no island left; the guards redirect as before |
| `qat check` afterwards | 0 type errors in the migrated source (with `useUnknownInCatchVariables: false`, which migrate sets for a project written for TypeScript 4.3); the 18 test files are still React's and report theirs |

Left on this app after the first step: those five guards' value (one TODO each) and one `NavLink`; in `.qx` also one
component whose several roots have text between them (`.qx` roots are elements; `.tsx` handles it).

```sh
qat migrate react-checkout --write-package --dry
```

On the RealWorld app, `--write-package` removes `react`, `react-dom`, `react-redux`,
`react-router-dom`, `react-scripts`, `@types/react*` and `@testing-library/react`, adds `qat`,
`@qat/router`, `@qat/store`, `@qat/toolchain` and `@testing-library/dom`, keeps Redux Toolkit,
axios, ramda, date-fns and the rest, and moves `start`/`build` to `qat dev`/`qat compress`
(`react-scripts test` has no qat equivalent: it says so).

## What is left

```sh
qat migrate react-checkout --keep-unconverted
```

- **`--keep-unconverted`** makes the app run on day one.
  - A component file that still holds React, or a `// TODO:qat`, stays React. Its original is kept
    as `<name>.react.tsx` and its migrated name mounts it as an island: `island()` from
    `@qat/bridge-react/island`, with the app's own React (18+ with `createRoot`, 17 with `render`).
  - What the island imports that migrate changed (a hook, a component) comes along as React too,
    as `.react` copies of the originals. What migrate left alone (a store, types, services) is
    shared, so an island and the Qat pages read the same store.
  - Props and callbacks pass as they are; Qat children are not passed.
  - A guard whose value is still to write lets everyone in, with one console warning, instead of
    failing.
  - `--write-package` keeps React and the packages the islands import.
  - On the RealWorld app, the header (one `NavLink`) runs as React and everything else is Qat.
- **`--ai`** puts each remaining `// TODO:qat` to the agent connected to `qat mcp`, through MCP
  sampling.
  - What goes with it: the file, the React original, the React → Qat dictionary and the project's
    `AGENTS.md`.
  - The proposal is shown as a diff and applied only when you answer yes (`--yes` applies without
    asking); `qat check` runs at the end.
  - `qat mcp` must be running for the project: open your agent there, connected as in
    [dev.md](dev.md#for-agents-qat-mcp-qat-explain).

## The state flow first: `--map`

```sh
qat migrate react-checkout --map
qat migrate react-checkout --map --json
qat migrate react-checkout --apply-map
```

The first prints Markdown with a Mermaid graph. `--json` prints `{ schema: 1, components, contexts,
slices, proposals }`. `--apply-map` performs the safe proposals, then the conversion.

A React app's state is spread over Contexts, hook state, store slices and props passed down.
Converted one file at a time, it keeps that shape. `--map` reads the app first, without running
it. It draws the flow as a graph: each Context with its providers and its consumers (a consumer
through a custom hook counts), each Redux slice with the components that select from it, each
`useReducer`, and each prop as it is passed from component to component. Then it proposes the Qat
shape:

| it finds | it proposes | safe |
|---|---|---|
| Contexts provided by one component, or sharing most of their consumers | one `store()` | no: review how they are written |
| a prop passed down 3 or more levels by components that only pass it on | `provide` at the origin, `inject` where it is read | when the name is the same all the way, each component passes it on as `x={x}` with destructured props, and each one in between has a single parent |
| a `useReducer` whose state and dispatch stay in its component | component `state`; the reducer stays a plain function | yes |
| a slice read by one component | component `state` | no: its actions may be dispatched elsewhere |

Each proposal links its files. `--apply-map` performs only the safe ones, on the React source, so
that the conversion that follows sees them. A prop passed down becomes a Context in
`src/qat-map/`, provided where the prop starts and read where it is used. The components in
between stop receiving it. migrate then turns the Context into `provide`/`inject`. Run `--map`
again: an applied proposal is no longer listed.

On three apps we did not write (pinned commits; read, never installed or run):

| app | components | Contexts | slices | proposals | safe | time |
|---|---|---|---|---|---|---|
| Conduit (Redux Toolkit) | 42 | 0 | 8 | 3 slices read by one page | 0 | 25 ms |
| HospitalRun frontend (Redux + Contexts) | 99 | 4 | 6 | 2 Context pairs provided together, 2 slices | 0 | 104 ms |
| Taskcafe frontend (Apollo + Contexts) | 187 | 2 | 0 | 5 props passed 3–4 levels | 2 | 120 ms |

## The build config: `--config`

```sh
qat migrate webpack-dashboard --config webpack.config.js --dry
qat migrate webpack-dashboard --config webpack.config.js
```

Qat has no config file, so a webpack or Vite config (`--config vite.config.ts`) becomes the
conventions that replace it. Create React App keeps its config inside react-scripts: `--config
react-scripts` reads its conventions instead (public/index.html, `REACT_APP_*`, `proxy` and
`homepage` in package.json, a `baseUrl`). The config is read, never run: its syntax is evaluated
as far as it is literal (strings, objects, `path.resolve(__dirname, …)`, `JSON.stringify(…)`,
plugin constructors and their options).

| section | becomes |
|---|---|
| entry (and HtmlWebpackPlugin's template and title) | `index.html` with the entry's module script |
| alias | `package.json#imports` (`@` → `#src/*`), and the imports in `src/` rewritten, with their files' extensions |
| define, EnvironmentPlugin, `REACT_APP_*` | `.env` (`PUBLIC_` names), and the reads rewritten to `import.meta.env.PUBLIC_…` |
| devServer / server: proxy, port, https | `--proxy /api=…`, `--port`, `--https` in the package's dev script |
| devtool, output.path, build.outDir, build.sourcemap | `--sourcemap`, `--out` in the compress script |
| Module Federation (webpack's plugin, Vite's) | `qat.federate.js` |
| splitChunks, optimization, manualChunks | convention, delete: `page()` boundaries are the chunks |
| loaders: babel/ts/swc, css/style, postcss, sass, assets | nothing (Qat does it), `postcss.config.*`, `.scss` with sass-embedded |
| plugins: MiniCssExtract, Copy (public/), ForkTsChecker, BundleAnalyzer, Workbox | nothing, `public/`, `qat check`, `--analyze`, `--pwa` |
| other Vite plugins | `package.json#qat.plugins` (qat runs Vite plugins) |
| anything else (svgr, CSS Modules, a rewrite in a proxy, `performance`, unknown plugins) | manual, with what to do |

Each section is reported as `mapped`, `convention` (nothing to write: delete it) or `MANUAL`. The
old config is removed only when nothing is manual; otherwise it stays, for the rows you finish by
hand. Run it after the code step (`qat migrate <dir>`): the alias rewrites name the files as they
are then. `--json` prints the report (schema `migrate-config`).

| config | sections mapped | manual | the file |
|---|---|---|---|
| Conduit (CRA, `--config react-scripts`) | 14 of 14 (100%) | — | inside react-scripts (`--write-package` removes the package) |
| examples/migrate/webpack-dashboard (webpack 5, written for this test) | 26 of 29 (90%) | the SVG rule (`@svgr/webpack`), SentryWebpackPlugin, `performance` | kept |

## The audit

`--audit` classifies every dependency before you start. On `examples/migrate/react-checkout`:

```
react                  replaced by            qat
react-dom              replaced by            qat (render)
react-router-dom       replaced by            @qat/router
@tanstack/react-query  replaced by            @qat/load
zustand                replaced by            @qat/store
styled-components      replaced by            <style> in .qx (class and style:--var bindings)
react-hook-form        replaced by            @qat/form
react-helmet-async     replaced by            @qat/head
@mui/material          keep via bridge-react  React components: mount them in a bridge-react island (its own React copy)
recharts               keep via bridge-react  React components: mount them in a bridge-react island (its own React copy)
clsx                   replaced by            class:name={…} bindings (or keep: it works as is)
date-fns               works as is            framework-independent
zod                    works as is            framework-independent
next                   no equivalent          a React framework (routing, SSR, server components): the app moves, not the package
@vitejs/plugin-react   replaced by            nothing (qat compiles JSX)
vite                   replaced by            qat dev / qat compress
typescript             works as is            framework-independent
```

(`@reduxjs/toolkit` and `redux` are framework-independent: works as is, with `@qat/store` as the
Qat-native alternative; `@testing-library/react` is replaced by `@testing-library/dom`; `@types/x`
follows `x`.)

**Works as is**: no React in it. **Replaced by**: the dictionary's answer. **Keep via
bridge-react**: React components you keep for now, each in an island with its own React
([federation](federation.md#react-remotes)). **No equivalent**: the app moves off it.

The same tables classify import specifiers: `auditImports(['react-dom/client', '@mui/material/Button'])`
from `@qat/toolchain/src/migrate.js` is a pure function (no `node_modules` lookup unless you pass
`metadata`). The migrate playground on the docs site runs it, with `convert()`, in the browser
(`packages/toolchain/dist/browser/qat-migrate.js`, built by `build-browser.mjs`).

## The migration

```
src/App.jsx → src/App.tsx: 13/15 automatic, 2 TODO:qat
src/components/Countdown.jsx → src/components/Countdown.tsx: 5/5 automatic
src/components/Input.jsx → src/components/Input.tsx: 3/4 automatic, 1 TODO:qat
src/components/OrderList.jsx → src/components/OrderList.tsx: 5/5 automatic
src/components/Summary.jsx → src/components/Summary.tsx: 10/10 automatic
src/hooks/useDebounce.js → src/hooks/useDebounce.js: 5/5 automatic
src/main.jsx → src/main.js: 3/3 automatic
src/pages/Cart.jsx → src/pages/Cart.tsx: 10/10 automatic
src/pages/Checkout.jsx → src/pages/Checkout.tsx: 47/48 automatic, 1 TODO:qat
src/pages/Orders.jsx → src/pages/Orders.tsx: 8/8 automatic
src/store/cart.js → src/store/cart.js: 7/7 automatic
src/theme.js → src/theme.js: 2/2 automatic
118 of 122 React constructs converted automatically (97%), target tsx
```

(`--to qx`: 118 of 122, 97%.) Every converted file compiles with no diagnostics. What it does:

| React | becomes |
|---|---|
| `useState`, `setX(v)`, `setX(n => n + 1)` | `state`; `x.set(v)` (`.tsx`) or `x = v` (`.qx`) |
| `useMemo`, `useCallback`, `memo` | `derived`; the plain function; the component |
| `useEffect(fn, [])` / `useEffect(fn, [a])` | `mount(fn)` / `effect(fn)` (dependencies are tracked) |
| `useRef` | `let x` + `ref={x}`; `x.current` → `x` |
| `useContext`, `createContext(d)`, `<Ctx.Provider value>` | `inject(Ctx) ?? Ctx.default`; `{ default: d }`; `provide(Ctx, …)` with live getters |
| `useReducer(r, init)` | `state(init)` and `dispatch = (a) => s.set(r(s(), a))` |
| a custom hook `useX(a)` | plain reactive JS (`signal`, `effect`); its arguments become accessors, called as `useX(() => a)` |
| `<Routes><Route path element>` | a generated `routes.js` (that component is the layout, with `<qat-outlet />`) |
| `useParams`, `useSearchParams().get`, `useNavigate`, `<Link to>` | `params()`, `query(name, '')`, `navigate()`, `<a href>` |
| `useQuery({ queryKey, queryFn })`, `useMutation` | `load(queryFn, { key: () => queryKey })`; an object with `mutate()` and a pending state |
| zustand `create((set, get) => …)`, `useStore(s => s.x)` | `store({ state, derived, actions })`; the store's signal |
| styled-components / emotion | a class rule (`<style>`, or a `.css` imported `with { scope: 'component' }`) and a CSS custom property per interpolation |
| `className`, `htmlFor`, `onClick`, `value` + `onChange` | `class`, `for`, `onClick` (kept: Qat accepts it on elements; `onChange` on a text field becomes `on:input`), `bind:value` |
| `{a && <B/>}`, `? :`, `.map(x => <li key>)`, `<>…</>` | `{if}` / `<If>`, `{for}` / `<For key>`, several roots |
| `ReactDOM.createRoot(el).render(<App />)` | `render(routes, el)` |

Left for you on the sample: `NavLink`'s active class (twice), `forwardRef` (a Qat parent's `ref`
gets what the child `expose()`s, not its element), and a styled interpolation that reads the
theme. The custom-hook rule is the important one: in Qat a component runs once, so a hook that
received `query` would see its first value forever; `migrate` passes `() => query` instead.
