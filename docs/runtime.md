# Runtime API

The `qat` package is what compiled `.qx` code calls. You can also use it directly from plain
JavaScript. Every example below is executed by `scripts/test/docs.test.ts`; `check(a, b)` there
throws if `a !== b`.

Entry points: `qat` (core, ≤ 4 kB gzip), `qat/deep`, `qat/boundary`, `qat/transition`, `qat/element`.

## Reactivity

### `signal(initial)`

A value you can read (`s()`), replace (`s.set(v)`) or update (`s.update(fn)`). `set`/`update` can
be passed around on their own.

```js
import { signal } from 'qat'
const count = signal(0)
count.set(1)
count.update((n) => n + 1)
check(count(), 2)
```

### `computed(fn)`

Derived value: lazy (computed on first read), cached, recomputed at most once per change.

```js
import { computed, signal } from 'qat'
const price = signal(10)
const withTax = computed(() => price() * 1.2)
price.set(20)
check(withTax(), 24)
```

### `effect(fn)`

Runs `fn` now (or after mount, inside a component) and whenever what it read changes. A returned
function is the cleanup, run before each re-run and on dispose. Returns a disposer.

```js
import { effect, signal } from 'qat'
const title = signal('Home')
const seen = []
const stop = effect(() => {
  seen.push(title())
  return () => seen.push('cleanup')
})
title.set('About')
stop()
check(seen.join(), 'Home,cleanup,About,cleanup')
```

### `watch(src, fn)`

Calls `fn(now, before)` when `src()` changes to a different value. Never runs initially.

```js
import { signal, watch } from 'qat'
const page = signal(1)
let log = ''
watch(page, (now, before) => (log += `${before}→${now} `))
page.set(2)
page.set(2)
page.set(3)
check(log, '1→2 2→3 ')
```

### `batch(fn)`

Group writes; effects run once at the end.

```js
import { batch, effect, signal } from 'qat'
const first = signal('Ada')
const last = signal('Lovelace')
let runs = 0
effect(() => (first(), last(), runs++))
batch(() => {
  first.set('Grace')
  last.set('Hopper')
})
check(runs, 2)
```

### `u(value)` · `SIG`

Read a value that may or may not be reactive: signals and computeds (which carry the `SIG` tag) are
called and tracked, anything else is returned unchanged. Compiled `.qx` code wraps identifiers it
did not declare itself (imports, parameters) in `u()`, so no type information is needed.

```js
import { SIG, computed, signal, u } from 'qat'
const theme = signal('dark')
check(u(theme), 'dark')
check(u('light'), 'light')
check(typeof computed(() => 1)[SIG], 'object')
```

### `untrack(fn)`

Read without subscribing.

```js
import { effect, signal, untrack } from 'qat'
const a = signal(1)
const b = signal(1)
let runs = 0
effect(() => (a(), untrack(b), runs++))
b.set(2)
check(runs, 1)
```

### `root(fn)`

An ownership scope: everything created inside is disposed by the `dispose` it receives. A root
outlives the scope it was created in, but sees that scope's context.

```js
import { effect, root, signal } from 'qat'
const s = signal(0)
let runs = 0
const dispose = root((d) => {
  effect(() => (s(), runs++))
  return d
})
dispose()
s.set(1)
check(runs, 1)
```

### `onMount(fn)` / `onCleanup(fn)`

Compiled from `mount(…)` / `unmount(…)`. `onMount` runs after the component's DOM is in the
document; a returned function becomes a cleanup. `onCleanup` runs when the owner is disposed.

```js
import { component, onCleanup, onMount, render, template } from 'qat'
const tpl = template('<input>')
const log = []
function Search() {
  const input = tpl()
  onMount(() => log.push('focused:' + input.isConnected))
  onCleanup(() => log.push('gone'))
  return input
}
const unmount = render(() => component(Search, {}), document.body)
unmount()
check(log.join(), 'focused:true,gone')
```

### `provide(token, value)` / `inject(token, fallback?)`

Context through the owner tree. Tokens are any value; symbols are typical.

```js
import { component, inject, provide, render } from 'qat'
const Theme = Symbol('theme')
let seen
const Button = () => ((seen = inject(Theme, 'light')), document.createElement('button'))
const App = () => (provide(Theme, 'dark'), component(Button, {}))
render(() => component(App, {}), document.body)
check(seen, 'dark')
```

### `getOwner()` / `runWithOwner(owner, fn)`

Resume ownership after an `await`, so effects and cleanups created later still belong to the
component.

```js
import { getOwner, onCleanup, root, runWithOwner } from 'qat'
let cleaned = false
const dispose = root((d) => {
  const owner = getOwner()
  queueMicrotask(() => runWithOwner(owner, () => onCleanup(() => (cleaned = true))))
  return d
})
await Promise.resolve()
dispose()
check(cleaned, true)
```

### `selector(src)`

`is(key)` is true for the one key equal to `src()`. Changing `src` re-runs only the observers of
the old and the new key — O(1) "select one of N".

**When you need it:** many rows (or cells, tabs, options) each compare themselves against one shared
value — `row.id === selectedId`. Written as a plain comparison, every change of `selectedId` re-runs
the comparison in every row; with `selector`, only two rows update. With a few dozen rows the plain
comparison is fine; reach for `selector` in lists of hundreds or more.

```js
import { effect, selector, signal } from 'qat'
const selected = signal(1)
const isSelected = selector(selected)
let runs = 0
for (const id of [1, 2, 3]) effect(() => (isSelected(id), runs++))
selected.set(2)
check(runs, 5) // 3 initial runs + ids 1 and 2
```

## Components

### `component(Comp, props)`

Compiled from `<Comp … />`. Runs setup once, untracked, in its own owner. Reactive props are
getters.

```js
import { component, render, signal, template, text } from 'qat'
const tpl = template('<h1> </h1>')
function Hello(props) {
  const h1 = tpl()
  text(h1.firstChild, () => 'Hello ' + props.name)
  return h1
}
const name = signal('Ada')
render(() => component(Hello, { get name() { return name() } }), document.body)
name.set('Grace')
check(document.body.textContent, 'Hello Grace')
```

### `render(fn, container)`

Mounts content into a container; returns `unmount`.

```js
import { render } from 'qat'
const unmount = render(() => 'hi', document.body)
check(document.body.textContent, 'hi')
unmount()
check(document.body.textContent, '')
```

## Templates and bindings

### `template(html, svg?)`

Parse once, clone many times. Compiled from the static parts of JSX and hoisted to module scope.

```js
import { template } from 'qat'
const card = template('<div class="card"><b></b></div>')
check(card().outerHTML, '<div class="card"><b></b></div>')
```

### `text(node, fn)` · `attr(el, name, fn)` · `prop(el, name, fn)` · `toggleClass(el, name, fn)` · `style(el, name, fn)`

One reactive binding per node; the DOM is written only when the value changes. For `attr`,
`null`/`false` remove the attribute and `true` sets it empty.

```js
import { attr, prop, signal, style, template, text, toggleClass } from 'qat'
const el = template('<a> </a>')()
const done = signal(false)
text(el.firstChild, () => (done() ? 'Done' : 'Todo'))
attr(el, 'aria-pressed', done)
prop(el, 'title', () => 'state: ' + done())
toggleClass(el, 'done', done)
style(el, 'color', () => (done() ? 'green' : null))
done.set(true)
check(el.textContent, 'Done')
check(el.getAttribute('aria-pressed'), '')
check(el.title, 'state: true')
check(el.className, 'done')
check(el.style.color, 'green')
```

### `on(el, event, fn, options?)`

Delegated for bubbling UI events (one document listener per type); attached directly for others
and whenever `options` (`capture`, `passive`) are given. Modifiers like `|prevent` are compiled into
`fn`.

```js
import { on, template } from 'qat'
const button = template('<button></button>')()
document.body.append(button)
let clicks = 0
on(button, 'click', () => clicks++)
button.click()
check(clicks, 1)
```

### `insert(anchor, fn)` · `dynamic(fn)`

Reactive content: text updates in place; nodes and arrays replace the previous content. `insert`
places it before a template placeholder; `dynamic` returns it as a fragment for positions without a
parent element (component roots).

```js
import { dynamic, render, signal } from 'qat'
const who = signal('world')
render(() => ['Hello, ', dynamic(who), '!'], document.body)
who.set('Qat')
check(document.body.textContent, 'Hello, Qat!')
```

## Blocks

### `branch(select, branches, { keep? })`

Compiled from `{if}`/`{else if}`/`{else}` and `{switch}`. `select()` returns the branch index (or
-1). A branch is rebuilt only when the index changes; with `keep: true` switched-away branches stay
alive and come back with their state, form values and scroll.

```js
import { branch, render, signal } from 'qat'
const user = signal(null)
render(() => branch(() => (user() ? 0 : 1), [() => 'Hi ' + user(), () => 'Sign in']), document.body)
user.set('Ada')
check(document.body.textContent, 'Hi Ada')
```

### `list(each, map, key?)`

Compiled from `{for}`. Keyed reconciliation with minimal moves (prefix/suffix, end swaps, longest
increasing subsequence). Without `key`, `map` gets the item; with `key`, an accessor that updates
when a new item arrives under the same key. Declare a second parameter to get a reactive index.

```js
import { list, render, signal } from 'qat'
const todos = signal([{ id: 1, text: 'milk' }, { id: 2, text: 'eggs' }])
render(() => list(todos, (todo, i) => () => `${i() + 1}. ${todo().text} `, (t) => t.id), document.body)
todos.set([{ id: 2, text: 'eggs' }, { id: 1, text: 'oat milk' }])
check(document.body.textContent, '1. eggs 2. oat milk ')
```

### `tryCatch(tryFn, catchFn)` — `qat/boundary`

Compiled from `{try}…{catch (err)}…{/try}`. Errors thrown while building `tryFn`, or later by its
effects, replace it with `catchFn(err)`; `err` is an accessor.

```js
import { render } from 'qat'
import { tryCatch } from 'qat/boundary'
render(
  () => tryCatch(() => JSON.parse('{oops'), (err) => 'Could not load: ' + err().name),
  document.body,
)
check(document.body.textContent, 'Could not load: SyntaxError')
```

## Deep state — `qat/deep`

### `deep(value)` / `raw(value)`

`deep` is compiled from `state(init)`: plain objects and arrays become deep-reactive proxies
(cached per object); anything else is returned as is. Maps and Sets are deep once
`qat/deep/collections` is loaded — the compiler imports it when a `state` initializer is a Map/Set,
plain JS imports it explicitly. `raw` returns the object behind a
proxy — pass it to `structuredClone`, `postMessage` and libraries that mutate. See
[reactivity.md](./reactivity.md#deep-state) for the rules.

```js
import { effect } from 'qat'
import { deep, raw } from 'qat/deep'
import 'qat/deep/collections' // Map/Set support; .qx files get it automatically
const cart = deep({ items: [], tags: new Set() })
let count = 0
effect(() => (count = cart.items.length + cart.tags.size))
cart.items.push({ sku: 'A1' })
cart.tags.add('gift')
check(count, 2)
check(structuredClone(raw(cart)).items[0].sku, 'A1')
```

## Transitions — `qat/transition`

### `transition(el, fn, params?)` · `fade` · `slide`

Compiled from `transition:fade` / `transition:slide={{ … }}`. Animates in after insertion; a block
removing the element waits for the reverse animation. Uses the Web Animations API (immediate
without it).

```js
import { branch, render, signal, template } from 'qat'
import { fade, transition } from 'qat/transition'
const tpl = template('<p>saved</p>')
const show = signal(true)
render(() => branch(() => (show() ? 0 : -1), [() => {
  const p = tpl()
  transition(p, fade, { duration: 150 })
  return p
}]), document.body)
check(document.body.textContent, 'saved')
```

## Custom elements — `qat/element`

### `define(tag, Comp, { shadow?, props? })`

Registers a component as a Custom Element. Props ↔ properties and kebab-case attributes; calling
an `onX` prop dispatches `CustomEvent('x')`. Light DOM unless `shadow: true`.

```js
import { on, template, text } from 'qat'
import { define } from 'qat/element'
const tpl = template('<button> </button>')
function LikeButton(props) {
  const b = tpl()
  text(b.firstChild, () => '♥ ' + props.label)
  on(b, 'click', () => props.onLike({ label: props.label }))
  return b
}
define('like-button', LikeButton, { props: ['label'] })
document.body.innerHTML = '<like-button label="Qat"></like-button>'
let liked
document.body.addEventListener('like', (e) => (liked = e.detail.label))
document.querySelector('like-button button').click()
check(liked, 'Qat')
```

## Renderer

### `setRenderer(renderer)` · `dom`

Every DOM mutation goes through the active renderer, so a string or server renderer can be swapped
in without changing compiled output. `dom` is the default.

```js
import { dom, setRenderer, signal, template, text } from 'qat'
const writes = []
setRenderer({ ...dom, setText: (node, value) => (writes.push(value), dom.setText(node, value)) })
const label = signal('draft')
text(template('<i> </i>')().firstChild, label)
label.set('sent')
setRenderer(dom)
check(writes.join(), 'draft,sent')
```
