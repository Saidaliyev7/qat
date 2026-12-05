# Qat

A frontend framework in which a component function runs once. What changes afterwards goes
straight to the DOM nodes that depend on it: there is no render pass to repeat and nothing to
memoize. You write JSX; state, derived values, data loading, routing, forms and stores are words
of the language and packages of the framework, typed together.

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

## Getting started

```sh
npm create qatjs my-app     # a new app: package.json, index.html, routes, two pages
cd my-app && npm install
npm run dev                 # the dev server; npm run build builds, npm run check checks
```

A whole app to start from: `npm create qatjs my-app -- --template shop` (`admin`, `shop` or
`docs`). The packages are on npm as `@qatjs/*`, a release candidate of 0.9.

## Documentation

The docs are in [`docs/`](docs/README.md), and at <https://saidaliyev7.github.io/>.

| To read about | Start at |
|---|---|
| The language: the words, the one rule to remember, what is in the framework | [docs/README.md](docs/README.md) |
| Why it is built this way | [docs/why.md](docs/why.md) |
| Components, events, reactivity | [components](docs/components.md), [events](docs/events.md), [reactivity](docs/reactivity.md) |
| Routes, data, stores, forms | [router](docs/router.md), [load](docs/load.md), [state](docs/state.md), [form](docs/form.md) |
| The commands: `dev`, `compress`, `check`, `test` | [dev](docs/dev.md), [compress](docs/compress.md), [testing](docs/testing.md) |
| Rendering on a server | [server](docs/server.md) |
| Federation and components of React, Vue and Angular | [federation](docs/federation.md) |
| Moving a React app | [migrate](docs/migrate.md) |
| Writing components in `.tsx` | [tsx](docs/tsx.md) |

## This repository

A pnpm workspace: the packages are in [`packages/`](packages), apps that use them in
[`examples/`](examples).

```sh
pnpm install
pnpm build        # every package
pnpm test         # the tests (from the root)
pnpm check        # build, types, lint, tests and the size budgets
```

How to take part: [CONTRIBUTING.md](CONTRIBUTING.md). What was decided and why:
[DECISIONS.md](DECISIONS.md). Reporting a vulnerability: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
