# Components: children, slots, compound components

## Children and slots: placement

A component receives what is written between its tags as `children`, a function it renders where
it wants. Elements with `slot="name"` go to the prop of that name instead:

```jsx
// card.qx
export default function Card({ header, children, footer }) {
  return (
    <article class="card">
      <header>{header}</header>
      {children}
      <footer>{footer}</footer>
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
