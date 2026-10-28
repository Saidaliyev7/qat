# Components: children, slots, compound components

## Children and slots: placement

A component receives what is written between its tags as `children`, a function it renders where
it wants. Elements with `slot="name"` go to `slots.name` instead (`slots` is one prop, an object
of them; one that was not given is `undefined`, so `slots?.footer ?? …` is its fallback):

```jsx
// card.qx
export default function Card({ children, slots }) {
  return (
    <article class="card">
      <header>{slots?.header}</header>
      {children}
      <footer>{slots?.footer}</footer>
    </article>
  )
}
```

```jsx
// usage.qx
import Card from './card.qx'

export default function Usage() {
  return (
    <Card>
      <h2 slot="header">Title</h2>
      <p>Body</p>
      <small slot="footer">Footer</small>
    </Card>
  )
}
```

Slots are about **placement**: the parent decides where each piece of content goes, and the pieces
know nothing about each other.

## Compound components: shared behavior

When the parts must **behave together** — a selection, keyboard navigation between them, ARIA
relationships (`aria-controls`, `aria-labelledby`, roving `tabindex`) — make them parts of one
component. The parent provides a context; each part injects it; parts that need to be known
(for keyboard order) register while they are mounted:

```jsx
// tabs.qx (shortened: examples/shop/src/components/tabs.qx is the full one)
const TabsContext = Symbol('tabs')

export default function Tabs({ value, children }) {
  let emit = emits<{ 'update:value': string }>()
  let own = state<string | undefined>(undefined)
  let tabs = shallow<string[]>([])
  let selected = derived(value ?? own ?? tabs[0])
  provide(TabsContext, {
    selected: () => selected,
    select: (id: string) => ((own = id), emit('update:value', id)),
    // mount's cleanup unregisters: the order is the tabs actually on the page
    register: (id: string) => ((tabs = [...tabs, id]), () => (tabs = tabs.filter((t) => t !== id))),
  })
  return <div class="tabs">{children}</div>
}

function Tab({ id, children }) {
  const ctx = inject(TabsContext)
  mount(() => ctx.register(id))
  return <button role="tab" aria-selected={String(ctx.selected() === id)} on:click={() => ctx.select(id)}>{children}</button>
}

function Panel({ id, children }) {
  const ctx = inject(TabsContext)
  return <div role="tabpanel" hidden={ctx.selected() !== id}>{children}</div>
}

Tabs.Tab = Tab
Tabs.Panel = Panel
```

```jsx
// product.qx
import Tabs from './tabs.qx'

export default function Product() {
  let tab = state('about')
  return (
    <Tabs bind:value={tab}>
      <Tabs.Tab id="about">About</Tabs.Tab>
      <Tabs.Tab id="reviews">Reviews</Tabs.Tab>
      <Tabs.Panel id="about">…</Tabs.Panel>
      <Tabs.Panel id="reviews">…</Tabs.Panel>
    </Tabs>
  )
}
```

- `<Tabs.Tab>` is an ordinary component reference (a member expression), in `.qx` and `.tsx`.
- `Tabs.Tab = Tab` types the part: `qat check` checks `<Tabs.Tab>`'s props and the editor goes to
  its definition.
- **Controlled or uncontrolled**: with `bind:value` the parent owns the selection (`value` is set,
  `update:value` reports changes); without it the component keeps its own.

Rule of thumb: **slots when the parent arranges independent content; compound components when the
parts share state and behavior.**

## Accessibility: checked at compile time

The compiler checks the accessibility of what it can see in the markup, in `.qx` and in `.tsx`/
`.jsx` alike. The checks are conservative: anything it cannot see (a dynamic child `{label}`, a
component, a custom element, a spread) counts as possibly accessible, so a check fires only on a
certain problem. Each diagnostic comes with a fix-it (`qat check --json`, the editor's quick fix,
`eslint --fix`).

| diagnostic | when | fix-it |
|---|---|---|
| `QX-A11Y-ALT` (error) | an `<img>` without `alt` | `alt=""` (then describe the image, or keep it empty if it is decorative) |
| `QX-A11Y-NAME` (warning) | a `<button>` or `<a href>` with no accessible name: no text, no dynamic child, no `aria-label`/`aria-labelledby`/`title`, no `<img alt="…">` inside | `aria-label=""` |
| `QX-A11Y-CLICK` (warning) | `on:click` on a non-interactive element (`div`, `span`, `li`, `p`, `section`, `img`, …) without a `role` and without `on:keydown`/`on:keyup`/`on:keypress` | `role="button" tabindex="0"` (then handle Enter and Space) — or use a `<button>` |
| `QX-A11Y-LABEL` (warning) | an `<input>` (other than `hidden`, `submit`, `button`, `reset`, `image`), `<select>` or `<textarea>` with no `aria-label`/`aria-labelledby`/`title`, not inside a `<label>` and not named by a `<label for="id">` of the same file | `aria-label=""` |
| `QX-A11Y-TABINDEX` (warning) | a static `tabindex` greater than 0 | `tabindex="0"` |

```jsx
export default function Search({ results }) {
  let q = state('')
  return (
    <form role="search">
      <label for="q">Search</label>
      <input id="q" type="search" bind:value={q} />
      <button aria-label="Clear" on:click={() => (q = '')}>×</button>
      <ul>
        {for (const r of results)}
          <li key={r.id}><a href={r.url}>{r.title}</a></li>
        {/for}
      </ul>
    </form>
  )
}
```

**Suppress one** with a `qat-ignore` comment naming the code (or its lint name), on the line or the
line above — in JSX, inside braces:

```jsx
export default function Card({ open }) {
  return (
    <section>
      {/* qat-ignore QX-A11Y-CLICK — the whole card is a big target; its heading link is the keyboard path */}
      <div class="card" on:click={open}>
        <h2><a href="/item">Item</a></h2>
      </div>
    </section>
  )
}
```

`// qat-ignore a11y-click` works the same in script code; several codes may follow one
`qat-ignore`. **Configure them for the project** in `package.json`, like every lint (`off`, `warn`
or `error`):

```json
{ "qat": { "lint": { "a11y-name": "off", "a11y-tabindex": "error" } } }
```

The components of `qat/ui` compile with none of these diagnostics, and render with zero axe
violations (WCAG 2.1 AA) in every state of `examples/ui-gallery`.
