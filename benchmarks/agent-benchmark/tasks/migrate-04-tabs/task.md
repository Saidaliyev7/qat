# Migrate a tabbed panel

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<div class="tabs" data-testid="tabs">
  <div class="tab-list" role="tablist" aria-label="Product"></div>
  <div class="tab-panels"></div>
</div>
```

```css
.tabs { max-width: 32rem; margin: 2rem auto; }
.tab-list { display: flex; border-bottom: 1px solid #ccc; }
.tab { font: inherit; padding: 0.5rem 1rem; border: 0; background: none; cursor: pointer; border-bottom: 2px solid transparent; }
.tab.selected { border-bottom-color: #333; font-weight: bold; }
.tab-panels { padding: 1rem 0; }
.tab-panel:focus-visible { outline: 2px solid #333; }
```

```js
const TABS = [
  { id: 'description', label: 'Description', content: 'A sturdy oak desk, 140 × 70 cm.' },
  { id: 'specs', label: 'Specifications', content: 'Oak, steel legs, 32 kg.' },
  { id: 'reviews', label: 'Reviews (2)', content: '“Solid and beautiful.” — “Easy to assemble.”' },
  { id: 'shipping', label: 'Shipping', content: 'Free delivery in 5–7 days.' },
]

const list = document.querySelector('[data-testid="tabs"] .tab-list')
const panels = document.querySelector('[data-testid="tabs"] .tab-panels')
let selected = 0

const tabs = TABS.map((t, i) => {
  const tab = document.createElement('button')
  tab.type = 'button'
  tab.className = 'tab'
  tab.id = `tab-${t.id}`
  tab.dataset.testid = `tab-${t.id}`
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-controls', `panel-${t.id}`)
  tab.textContent = t.label
  tab.addEventListener('click', () => select(i))
  // arrow keys move between tabs (wrapping), Home / End go to the first / last; the
  // selection follows the focus
  tab.addEventListener('keydown', (e) => {
    const last = TABS.length - 1
    const to = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[e.key]
    if (to === undefined) return
    e.preventDefault()
    select(to)
    tabs[to].focus()
  })
  list.appendChild(tab)

  const panel = document.createElement('div')
  panel.className = 'tab-panel'
  panel.id = `panel-${t.id}`
  panel.dataset.testid = `panel-${t.id}`
  panel.setAttribute('role', 'tabpanel')
  panel.setAttribute('aria-labelledby', `tab-${t.id}`)
  panel.tabIndex = 0
  panel.textContent = t.content
  panels.appendChild(panel)
  return tab
})

function select(i) {
  selected = i
  render()
}
function render() {
  tabs.forEach((tab, i) => {
    tab.classList.toggle('selected', i === selected)
    tab.setAttribute('aria-selected', String(i === selected))
    tab.tabIndex = i === selected ? 0 : -1 // only the selected tab is in the Tab order
    document.getElementById(`panel-${TABS[i].id}`).hidden = i !== selected
  })
}
render()
```

In short: four tabs `tab-<id>` and their panels `panel-<id>`; the selected tab has the class
`selected`, `aria-selected="true"` and `tabindex="0"` (the others `-1`), and only its panel is shown.
Clicking a tab selects it; on a focused tab, ArrowRight / ArrowLeft select and focus the next /
previous tab (wrapping around), Home / End the first / last.
