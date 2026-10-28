# Testing

`qat test` runs your tests in [Vitest](https://vitest.dev) with no config file: `.qx` and `.tsx`
components compile as they do in `qat dev`, the document is happy-dom, and `qat/test` holds the
test helpers.

```sh
npm i -D vitest happy-dom @qat/test
qat test            # once
qat test --watch    # on every save
```

## Reactive-graph tests: what one action updates

In Qat a component runs once. After that, an action updates only the nodes that show what it
changed. `qat/test` turns that into an assertion. `render()` mounts a component, and each action
returns what it did: the elements whose text, attributes or children changed, and how many effects
ran.

```jsx
// cart.test.ts
import { expect, it } from 'vitest'
import { render } from 'qat/test'
import Cart from './cart.qx'

it('adding one updates the count and the total, nothing else', () => {
  const r = render(Cart, { price: 10 })
  expect(r.click('button.add')).toUpdate(['#count', '.total'])
  expect(r.click('button.add')).toRunEffects(0)
})
```

`toUpdate` holds the action to **exactly** those nodes: no more, no fewer. A target is a selector
(`#count`, `.total`, `li:last-child`), the name of a bound node in the program graph (`total`), or
an element. If a change makes one click re-render a whole list, the test fails. The failure lists
each node that was updated and not expected, and each node expected and not updated, with its graph
id:

```text
expected the action to update exactly #count, .total
updated, not expected:
  + <ul.lines> "Kettle × 2 Remove" (src/pages/cart.tsx#Cart.<ul>)
```

This catches the "one click updates 500 nodes" regression in a unit test, long before a profiler
would. The control the user acted on is not counted as updated by its own value: typing in an input
is the user's change, not a re-render.

### Actions

| Action | Does |
|---|---|
| `r.click(t)`, `r.input(t, value)`, `r.change(t, value)`, `r.keydown(t, key)`, `r.focus(t)`, `r.submit(t)` | A user event on the target |
| `r.act(() => …)` | A change the test makes itself (`cart.add(item)`) |
| `await r.settle()` | What async work (a handler's `await`, a timer) changed since the last action |
| `await r.resolve('api.pay', value)`, `await r.reject('api.pay', error)` | Answer a mocked call |
| `await r.navigate('/orders')` | Go to a route with the app's router |
| `r.unmount()` | Dispose the component: what its cleanups changed |

`r.mounted.effects` counts the effects that ran while it mounted.

### Loads and API calls

Pass the objects your component calls as `mock`. Each of their functions then returns a promise
that waits for the test to settle it:

```jsx
import { api } from './api.js'

it('the receipt shows when the payment answers', async () => {
  const r = render(Checkout, {}, { mock: { api } })
  r.click('button.pay')
  expect(r.pending()).toEqual(['api.pay'])
  expect(await r.resolve('api.pay', { id: 'A1' })).toUpdate(['.receipt'])
})
```

The mock is undone with the unmount.

### Replay a failure

Every action is recorded. `r.sequence()` returns the actions as a sequence (v1), the format that
`qat replay` opens in a browser and `qat repro` runs again in happy-dom
([debug](debug.md#3-replay-back-into-a-running-app)):

```js
writeFileSync('bug.json', JSON.stringify(r.sequence()))
```

## Golden state tests: every state, rendered

A component can be in many states: open or closed, each `tone`, `size` and `variant`, a request
pending, answered or failed. `golden()` finds them for you, from the program graph's value domains:

- each `state` whose value is a boolean, a union's member or `null`;
- each prop you did not pass whose declared type is finite (`tone?: 'info' | 'danger'`,
  `disabled?: boolean`);
- each mocked call (`mock`) as pending, answered and failed.

It renders every combination, up to `limit` (64, with a warning above it). It holds each one's DOM
to a snapshot named by the state that produced it:

```jsx
import { it } from 'vitest'
import { golden } from 'qat/test'
import Dialog from './dialog.qx'

it('every state of the dialog', async () => {
  await golden(Dialog, { props: { title: 'Edit', children: 'Body' } })
})
```

A change shows as a diff for each combination that changed, named by its state:
`Dialog {"shown":true,"prop:variant":"side"}`. When the change is the one you meant,
`qat test --update` accepts it. `states: [{ open: true }]` replaces the automatic set with the ones
you name; `extra: [...]` adds to it; `answers: { 'api.stats': data }` is what an answered call
returns.

This is how qat/ui covers its visual states: 955 states over 67 components, with no stories to
write. In the editor, a component that has golden states shows `golden states (n)` above it, and the
lens opens their snapshots.

## Impact in pull requests

`qat check --impact <ref>` builds the app at `<ref>` and as it is now. It prints what the change
reaches. That is reach, not breakage, which `qat check` reports.

- **For each changed file:** the components that render it, the parents that listen to its events,
  the readers of its signals and store fields, and the modules and federation exposes that import
  it. All of this comes from the program graph.
- **The routes whose chunk set or size changed**, with the size before and after.
- **For a static site, the pages whose links changed.** A change outside the app (its toolchain, a
  package) shows here too, in what each page is built to.

```sh
qat check --impact main            # Markdown
qat check --impact main --json     # { schema: 1, files, routes, pages }
```

`.github/actions/impact` posts it as one comment on a pull request, edited on each push. Check out
with `fetch-depth: 0`, so that the base is in the history.

## Messages

When the app has `locales/`, `qat test` serves its catalogs to `qat/i18n`, so `t()` reads the
messages it would read in `qat dev`. Outside `qat test`, call
`messages({ en: compiledCatalog })` before importing a component that reads `t()`.
