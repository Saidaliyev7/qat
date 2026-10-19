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

**Works as is**: no React in it. **Replaced by**: the dictionary's answer. **Keep via
bridge-react**: React components you keep for now, each in an island with its own React
([federation](federation.md#react-remotes)). **No equivalent**: the app moves off it.

## The migration

```
src/App.jsx → src/App.tsx: 13/15 automatic, 2 TODO:qat
src/components/Input.jsx → src/components/Input.tsx: 3/4 automatic, 1 TODO:qat
src/components/Summary.jsx → src/components/Summary.tsx: 10/10 automatic
src/hooks/useDebounce.js → src/hooks/useDebounce.js: 5/5 automatic
src/main.jsx → src/main.js: 3/3 automatic
src/pages/Cart.jsx → src/pages/Cart.tsx: 10/10 automatic
src/pages/Checkout.jsx → src/pages/Checkout.tsx: 64/65 automatic, 1 TODO:qat
src/store/cart.js → src/store/cart.js: 7/7 automatic
src/theme.js → src/theme.js: 2/2 automatic
117 of 121 React constructs converted automatically (97%), target tsx
```

(`--to qx`: 100 of 104, 96%.) Every converted file compiles with no diagnostics. What it does:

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
| `className`, `htmlFor`, `onClick`, `value` + `onChange` | `class`, `for`, `on:click`, `bind:value` |
| `{a && <B/>}`, `? :`, `.map(x => <li key>)`, `<>…</>` | `{if}` / `<If>`, `{for}` / `<For key>`, several roots |
| `ReactDOM.createRoot(el).render(<App />)` | `render(routes, el)` |

Left for you on the sample: `NavLink`'s active class (twice), `forwardRef` (a Qat parent's `ref`
gets what the child `expose()`s, not its element), and a styled interpolation that reads the
theme. The custom-hook rule is the important one: in Qat a component runs once, so a hook that
received `query` would see its first value forever; `migrate` passes `() => query` instead.
