# Qat

**React, finished.** The JSX you know, without hooks, re-renders, dependency arrays or memo.
A component function runs once; updates go straight to the DOM nodes that depend on them.

## React → Qat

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
| `className`, `htmlFor`, `onClick` | `class`, `for`, `on:click` (`onClick` is accepted on elements too) |
| `value` + `onChange` | `bind:value` |

**Reserved in `.qx` files** (compiler globals — they cannot be imported, declared or shadowed):
`state derived load effect watch mount unmount idle visible resize lazy emits emit expose provide
inject raw shallow ref untrack batch defer transition static`. (`lazy` is reserved, not an API: a component that renders only in a closed
`{if}` is loaded on first render, automatically — [compress](compress.md#on-first-render).)

## A component

```jsx
// counter.qx
export default function Counter({ start = 0 }) {
  let count = state(start)
  let double = derived(count * 2)
  mount(() => console.log('in the document'))

  return (
    <button on:click={() => count++}>
      {count} × 2 = {double}
    </button>
  )
}
```

`Counter` runs once. Clicking updates one text node.

## The one rule to remember

Inside a closure, a `state` variable is read **live**. Passed to a function, it passes its current
**value**; to pass the signal itself, write `ref(x)`. Details: [reactivity.md](./reactivity.md).

## Status

| Piece | State |
|---|---|
| Runtime core (`qat`) — signals, templates, blocks, keyed lists, events, custom elements | Phase 1 ✓ |
| `.qx` compiler (`@qat/compiler`) and `qat check` | Phase 2 ✓ |
| Router, store, load, form, head | Phase 3 ✓ |
| Toolchain (`qat init`, `qat dev` with HMR, `qat compress`, `qat preview`), federation, React bridge, migrate | Phase 4 ✓ |
| Scale, browser playground compiler, Angular bridge, env across deployments | Phase 5 ✓ |
| Security, accessibility, agents (`qat mcp`, `qat explain`), editor and lint plugins, `npm create qat` | Phase 6a ✓ |
| First prerelease, `0.9.0-next.0` (packed, not published) | [CHANGELOG.md](../CHANGELOG.md) |

The language: [`packages/compiler/SPEC.md`](../packages/compiler/SPEC.md). The runtime is also
usable directly from JavaScript: [runtime.md](./runtime.md).

## Packages and entry points

- **`qat`** is the runtime, and **`qat/*`** are its entry points: `@qat/core/deep`, `@qat/core/deep/collections`,
  `@qat/core/boundary`, `@qat/core/transition`, `@qat/core/element`, `@qat/core/props`, `@qat/core/portal`, `@qat/core/dynamic`,
  `@qat/core/style`, `@qat/core/keep`, `@qat/core/schedule`, `@qat/core/events` ([the event layer](events.md)),
  `@qat/core/collections/delta`, `@qat/core/cold`. In `.qx` and `.tsx` you never import them: the compiler does, from the
  syntax you use. Plain `.ts`/`.js` files import them explicitly. `@qat/core/collections` (`sum`, `count`,
  `avg`, `sortBy`, `groupBy`) you import yourself
  ([large collections](reactivity.md#large-collections)).
- **`@qat/*`** are separate packages you import yourself: `@qat/router`, `@qat/store`,
  `@qat/load`, `@qat/form`, `@qat/head`, `@qat/federate`, `@qat/bridge-react`, `@qat/ui`
  (copy-in components such as `<VirtualList>`), and the tooling (`@qat/compiler`,
  `@qat/toolchain`, `@qat/language`).

## More

- [why.md](./why.md) — the measured numbers: size, speed against Solid, dev, migrate, federation, scale
- [reactivity.md](./reactivity.md) — signals, deep state, the closure rule, lifecycle guarantees
- [runtime.md](./runtime.md) — every runtime function with an example
- [dev.md](./dev.md) — `qat init`, `qat dev`, HMR, env, plugins, stylesheets
- [debug.md](./debug.md) — a bug end to end: explain, snapshot, replay, test
- [compress.md](./compress.md) — `qat compress`, `qat preview`
- [virtual.md](./virtual.md) — 100,000 rows with nodes only for those in view; against TanStack Virtual
- [datagrid.md](./datagrid.md) — DataGrid's options (reorder, pin, group, facets, CSV…); against TanStack Table
- [load.md](./load.md) — `load`, paged lists, optimistic stores, retries, a TanStack QueryClient; against TanStack Query
- [optimization.md](./optimization.md) — what the build does on its own, from a profile, and what you ask for
- [federation.md](./federation.md) — shells, remotes, React remotes, developing a remote
- [migrate.md](./migrate.md) — `qat migrate` and `--audit`
- [`packages/qat/DESIGN.md`](../packages/qat/DESIGN.md) — how the reactive graph works
- [`DECISIONS.md`](../DECISIONS.md) — every open spec point and how it was resolved
- [`ROADMAP.md`](../ROADMAP.md), [`CONTRIBUTING.md`](../CONTRIBUTING.md), [`SECURITY.md`](../SECURITY.md)
