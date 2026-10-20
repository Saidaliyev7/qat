# Migrate a paginated table

Category: migration

The widget below is written in plain DOM JavaScript (its HTML, CSS and script). Rebuild it in this
app's framework, as an idiomatic component, and make it the home page (`/`). It must behave exactly
as the vanilla version does and keep its element contract: the same `data-testid`s, ARIA attributes,
classes and texts. The vanilla code is not in the app; it is only here.

```html
<section class="orders">
  <table data-testid="orders">
    <thead><tr><th>Order</th><th>Customer</th><th>Total</th></tr></thead>
    <tbody></tbody>
  </table>
  <nav class="pager" aria-label="Pages">
    <button data-testid="prev">Previous</button>
    <span class="pages"></span>
    <button data-testid="next">Next</button>
  </nav>
  <p data-testid="page-info"></p>
  <label>Rows per page
    <select data-testid="page-size">
      <option>5</option>
      <option selected>10</option>
      <option>20</option>
    </select>
  </label>
</section>
```

```css
.orders { max-width: 32rem; margin: 2rem auto; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 0.25rem 0.5rem; border-bottom: 1px solid #eee; }
td.total { text-align: right; font-variant-numeric: tabular-nums; }
.pager { display: flex; gap: 0.25rem; align-items: center; margin-top: 1rem; }
.pages { display: flex; gap: 0.25rem; }
.page { min-width: 2rem; }
.page[aria-current="page"] { font-weight: bold; background: #333; color: white; }
```

```js
const CUSTOMERS = ['Ada', 'Grace', 'Alan', 'Linus', 'Barbara', 'Ken']
const ORDERS = Array.from({ length: 47 }, (_, i) => ({
  id: 1001 + i,
  customer: CUSTOMERS[i % CUSTOMERS.length],
  total: ((i * 37) % 200) + 10,
}))

const tbody = document.querySelector('[data-testid="orders"] tbody')
const pages = document.querySelector('.pager .pages')
const prev = document.querySelector('[data-testid="prev"]')
const next = document.querySelector('[data-testid="next"]')
const info = document.querySelector('[data-testid="page-info"]')
const size = document.querySelector('[data-testid="page-size"]')
let page = 1
let perPage = 10

const pageCount = () => Math.ceil(ORDERS.length / perPage)
function go(n) {
  page = Math.min(Math.max(1, n), pageCount())
  render()
}
prev.addEventListener('click', () => go(page - 1))
next.addEventListener('click', () => go(page + 1))
// a new page size starts again from page 1
size.addEventListener('change', () => {
  perPage = Number(size.value)
  go(1)
})

function render() {
  const start = (page - 1) * perPage
  const rows = ORDERS.slice(start, start + perPage)
  tbody.innerHTML = ''
  for (const o of rows) {
    const tr = document.createElement('tr')
    tr.dataset.testid = `order-${o.id}`
    tr.innerHTML = `<td>#${o.id}</td><td></td><td class="total">$${o.total.toFixed(2)}</td>`
    tr.children[1].textContent = o.customer
    tbody.appendChild(tr)
  }
  pages.innerHTML = ''
  for (let n = 1; n <= pageCount(); n++) {
    const b = document.createElement('button')
    b.className = 'page'
    b.dataset.testid = `page-${n}`
    b.textContent = n
    b.setAttribute('aria-label', `Page ${n}`)
    if (n === page) b.setAttribute('aria-current', 'page')
    b.addEventListener('click', () => go(n))
    pages.appendChild(b)
  }
  prev.disabled = page === 1
  next.disabled = page === pageCount()
  info.textContent = `Showing ${start + 1}–${start + rows.length} of ${ORDERS.length}`
}
render()
```

In short: 47 generated orders, 10 rows per page at first; each row `order-<id>` shows "#1001", the
customer and the total ("$10.00"). `prev` / `next` (disabled on the first / last page), one button
`page-<n>` per page (the current one with `aria-current="page"`), `page-info` reads
"Showing 11–20 of 47", and `page-size` (5, 10, 20) changes the rows per page and goes back to page 1.
