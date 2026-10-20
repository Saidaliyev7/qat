# Migrate an accordion

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<div class="accordion" data-testid="accordion"></div>
```

```css
.accordion { max-width: 30rem; margin: 2rem auto; border: 1px solid #ddd; border-radius: 0.5rem; }
.acc-item + .acc-item { border-top: 1px solid #ddd; }
.acc-item h3 { margin: 0; }
.acc-header { width: 100%; text-align: left; font: inherit; padding: 0.75rem 1rem; background: none; border: 0; cursor: pointer; }
.acc-item.open .acc-header { font-weight: bold; }
.acc-panel { padding: 0 1rem 1rem; }
```

```js
const SECTIONS = [
  { id: 'shipping', title: 'Shipping', body: 'Orders ship within 2 business days.' },
  { id: 'returns', title: 'Returns', body: 'Return anything within 30 days for a full refund.' },
  { id: 'warranty', title: 'Warranty', body: 'Every product has a two-year warranty.' },
]

const root = document.querySelector('[data-testid="accordion"]')
let open = 'shipping' // the open section's id; at most one is open, null = none

const items = SECTIONS.map((s) => {
  const item = document.createElement('div')
  item.className = 'acc-item'
  item.dataset.testid = `item-${s.id}`
  item.innerHTML = `
    <h3>
      <button class="acc-header" id="header-${s.id}" data-testid="header-${s.id}" aria-controls="panel-${s.id}"></button>
    </h3>
    <div class="acc-panel" id="panel-${s.id}" data-testid="panel-${s.id}" role="region" aria-labelledby="header-${s.id}"></div>`
  item.querySelector('.acc-header').textContent = s.title
  item.querySelector('.acc-panel').textContent = s.body
  // opening a section closes the others; clicking the open one closes it
  item.querySelector('.acc-header').addEventListener('click', () => {
    open = open === s.id ? null : s.id
    render()
  })
  root.appendChild(item)
  return { id: s.id, item }
})

function render() {
  for (const { id, item } of items) {
    item.classList.toggle('open', id === open)
    item.querySelector('.acc-header').setAttribute('aria-expanded', String(id === open))
    item.querySelector('.acc-panel').hidden = id !== open
  }
}
render()
```

In short: three sections; each header button `header-<id>` has `aria-expanded`; its panel
`panel-<id>` is shown only while the section is open (its item `item-<id>` then has the class
`open`). At most one section is open: "Shipping" at first; opening another closes it, and clicking
the open one closes it.
